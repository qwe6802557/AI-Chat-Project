import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { SshAuthPromptKind, SshAuthPromptPayload } from '../../ipc/protocol'

const DEFAULT_PROMPT_TIMEOUT_MS = 120_000
const MAX_BODY_BYTES = 16 * 1024

interface PendingAuthPrompt {
  requestId: string
  resolve: (value: string | null) => void
  timer: ReturnType<typeof setTimeout>
}

export interface SshAskpassStartResult {
  env: Record<string, string>
  wrapperPath: string
  tmpDir: string
  port: number
}

/**
 * 根据 OpenSSH 原始提示语判断交互凭据类别（优先识别私钥口令与多因素动态验证码）
 */
export function classifyAskpassPrompt(prompt: string): SshAuthPromptKind {
  const lower = prompt.toLowerCase()
  if (lower.includes('passphrase')) return 'passphrase'
  if (
    lower.includes('verification code') ||
    lower.includes('one-time') ||
    lower.includes('authenticator') ||
    lower.includes('security code') ||
    lower.includes('passcode') ||
    lower.includes('challenge') ||
    lower.includes('验证码') ||
    /\b(otp|totp|2fa|mfa|duo|sms|pin|token)\b/i.test(lower)
  ) {
    return 'verification'
  }
  if (lower.includes('password') || lower.includes('密码')) return 'password'
  return 'other'
}

/**
 * 判断交互提示是否属于允许直接回车确认的推送类二次验证
 */
export function detectAllowEmptyPrompt(prompt: string): boolean {
  return /\b(press|hit)\s+enter\b|push\s+notification|按回车/i.test(prompt)
}

// 静态无密钥客户端脚本：仅通过 127.0.0.1 回环与随机 Bearer 令牌向本进程 Broker 请求用户输入
const ASKPASS_HELPER_CJS = `'use strict';
const http = require('node:http');
const port = Number(process.env.ERJ_ASKPASS_PORT || 0);
const token = String(process.env.ERJ_ASKPASS_TOKEN || '');
const prompt = process.argv.slice(2).join(' ').trim() || 'SSH Authentication';
if (!port || !token) process.exit(1);
const body = Buffer.from(JSON.stringify({ prompt }), 'utf8');
const req = http.request(
  {
    host: '127.0.0.1',
    port,
    path: '/prompt',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': body.byteLength,
      Authorization: 'Bearer ' + token,
    },
  },
  (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      if (res.statusCode !== 200) process.exit(1);
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed && parsed.cancelled) process.exit(1);
        if (parsed && typeof parsed.value === 'string') {
          process.stdout.write(parsed.value + '\\n', () => process.exit(0));
          return;
        }
      } catch {}
      process.exit(1);
    });
  },
);
req.on('error', () => process.exit(1));
req.write(body);
req.end();
`

function timingSafeBearerMatch(headerValue: string | undefined, expectedToken: string): boolean {
  if (!headerValue || !headerValue.startsWith('Bearer ')) return false
  const received = Buffer.from(headerValue.slice('Bearer '.length), 'utf8')
  const expected = Buffer.from(expectedToken, 'utf8')
  if (received.byteLength !== expected.byteLength) return false
  return crypto.timingSafeEqual(received, expected)
}

/**
 * 一次性纯内存 SSH_ASKPASS 回环中转器（零密码落盘、零 argv/env 泄露、随连接销毁临时目录）
 */
export class SshAskpassBroker {
  private readonly token = crypto.randomBytes(32).toString('hex')
  private readonly pending = new Map<string, PendingAuthPrompt>()
  private readonly promptTimeoutMs: number
  private readonly nodeExecutable: string
  private server: http.Server | null = null
  private tmpDir = ''
  private disposed = false
  private promptSeq = 0

  constructor(
    private readonly hostId: string,
    private readonly hostLabel: string,
    private readonly callbacks: {
      onPrompt: (payload: SshAuthPromptPayload) => void
      onPromptClosed: (requestId: string) => void
      onWaitingChanged?: (waiting: boolean) => void
      onUserCancel?: (requestId: string) => void
    },
    options?: {
      promptTimeoutMs?: number
      nodeExecutable?: string
    },
  ) {
    this.promptTimeoutMs = options?.promptTimeoutMs ?? DEFAULT_PROMPT_TIMEOUT_MS
    this.nodeExecutable = options?.nodeExecutable || process.execPath
  }

  async start(): Promise<SshAskpassStartResult> {
    if (this.disposed) {
      throw new Error('SSH_ASKPASS 中转器已销毁')
    }
    this.tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'erj-askpass-'))
    if (process.platform !== 'win32') {
      await fsp.chmod(this.tmpDir, 0o700).catch(() => undefined)
    }

    const helperPath = path.join(this.tmpDir, 'askpass.cjs')
    await fsp.writeFile(helperPath, ASKPASS_HELPER_CJS, { encoding: 'utf8', mode: 0o600 })

    let wrapperPath: string
    if (process.platform === 'win32') {
      wrapperPath = path.join(this.tmpDir, 'askpass.cmd')
      const cmdBody = '@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%ERJ_ASKPASS_NODE%" "%~dp0askpass.cjs" %*\r\n'
      await fsp.writeFile(wrapperPath, cmdBody, { encoding: 'ascii', mode: 0o700 })
    } else {
      wrapperPath = path.join(this.tmpDir, 'askpass.sh')
      const shBody = '#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec "$ERJ_ASKPASS_NODE" "$(dirname "$0")/askpass.cjs" "$@"\n'
      await fsp.writeFile(wrapperPath, shBody, { encoding: 'utf8', mode: 0o700 })
      await fsp.chmod(wrapperPath, 0o700).catch(() => undefined)
    }

    this.server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res)
    })

    const port = await new Promise<number>((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(0, '127.0.0.1', () => {
        const addr = this.server?.address()
        if (!addr || typeof addr === 'string') {
          reject(new Error('无法绑定本机 SSH_ASKPASS 回环端口'))
          return
        }
        resolve(addr.port)
      })
    })

    return {
      port,
      wrapperPath,
      tmpDir: this.tmpDir,
      env: {
        SSH_ASKPASS: wrapperPath,
        SSH_ASKPASS_REQUIRE: 'force',
        DISPLAY: 'none',
        ERJ_ASKPASS_PORT: String(port),
        ERJ_ASKPASS_TOKEN: this.token,
        ERJ_ASKPASS_NODE: this.nodeExecutable,
      },
    }
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    if (this.disposed || req.method !== 'POST' || req.url !== '/prompt') {
      res.writeHead(404)
      res.end()
      return
    }
    if (!timingSafeBearerMatch(req.headers.authorization, this.token)) {
      res.writeHead(403)
      res.end()
      return
    }

    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of req) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
      total += buf.byteLength
      if (total > MAX_BODY_BYTES) {
        res.writeHead(413)
        res.end()
        return
      }
      chunks.push(buf)
    }

    let promptText = 'SSH Authentication'
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { prompt?: unknown }
      if (typeof parsed.prompt === 'string' && parsed.prompt.trim()) {
        promptText = parsed.prompt.trim().slice(0, 500)
      }
    } catch {
      res.writeHead(400)
      res.end()
      return
    }

    const requestId = `ask_${crypto.randomUUID()}`
    const wasEmpty = this.pending.size === 0
    const value = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => {
        this.finishPrompt(requestId, null)
      }, this.promptTimeoutMs)

      this.pending.set(requestId, { requestId, resolve, timer })
      if (wasEmpty) {
        this.callbacks.onWaitingChanged?.(true)
      }

      const kind = classifyAskpassPrompt(promptText)
      const stepIndex = ++this.promptSeq
      const allowEmpty = detectAllowEmptyPrompt(promptText)
      this.callbacks.onPrompt({
        requestId,
        hostId: this.hostId,
        hostLabel: this.hostLabel,
        prompt: promptText,
        kind,
        echo: false,
        stepIndex,
        allowEmpty,
      })
    })

    if (!res.writableEnded && !res.destroyed) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      if (value === null) {
        res.end(JSON.stringify({ cancelled: true }))
      } else {
        res.end(JSON.stringify({ value }))
      }
    }
  }

  private finishPrompt(requestId: string, value: string | null): boolean {
    const entry = this.pending.get(requestId)
    if (!entry) return false
    this.pending.delete(requestId)
    clearTimeout(entry.timer)
    this.callbacks.onPromptClosed(requestId)
    if (this.pending.size === 0) {
      this.callbacks.onWaitingChanged?.(false)
    }
    entry.resolve(value)
    return true
  }

  respond(requestId: string, value: string | null): boolean {
    const accepted = this.finishPrompt(requestId, value)
    if (accepted && value === null) {
      this.callbacks.onUserCancel?.(requestId)
    }
    return accepted
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const id of Array.from(this.pending.keys())) {
      this.finishPrompt(id, null)
    }
    if (this.server) {
      try {
        this.server.close()
      } catch {
        // 忽略已关闭监听
      }
      this.server = null
    }
    if (this.tmpDir) {
      try {
        fs.rmSync(this.tmpDir, { recursive: true, force: true })
      } catch {
        // 忽略临时目录清理异常
      }
      this.tmpDir = ''
    }
  }
}
