import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import type { SshAuthPromptPayload } from '../../ipc/protocol'
import {
  classifyAskpassPrompt,
  detectAllowEmptyPrompt,
  SshAskpassBroker,
} from '../ssh/ssh-askpass.broker'

const activeBrokers: SshAskpassBroker[] = []

afterEach(() => {
  while (activeBrokers.length > 0) {
    activeBrokers.pop()!.dispose()
  }
})

function runWrapper(
  wrapperPath: string,
  promptArg: string,
  env: Record<string, string>,
): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child =
      process.platform === 'win32'
        ? spawn('cmd.exe', ['/d', '/s', '/c', wrapperPath, promptArg], {
            env: { ...process.env, ...env },
            windowsHide: true,
          })
        : spawn(wrapperPath, [promptArg], { env: { ...process.env, ...env } })
    let stdout = ''
    child.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout }))
  })
}

describe('SshAskpassBroker 纯内存交互认证中转器', () => {
  it('准确分类 password / passphrase / 多类 MFA 动态码提示与空回车推送提示', () => {
    expect(classifyAskpassPrompt("ubuntu@10.0.0.1's password:")).toBe('password')
    expect(classifyAskpassPrompt("Enter passphrase for key '/home/u/.ssh/id_ed25519':")).toBe('passphrase')
    expect(classifyAskpassPrompt('Verification code:')).toBe('verification')
    expect(classifyAskpassPrompt('One-time password (TOTP):')).toBe('verification')
    expect(classifyAskpassPrompt('Google Authenticator code:')).toBe('verification')
    expect(classifyAskpassPrompt('Duo passcode or option (1-3):')).toBe('verification')
    expect(classifyAskpassPrompt('Enter 2FA security code:')).toBe('verification')
    expect(classifyAskpassPrompt('请输入手机动态验证码：')).toBe('verification')
    expect(classifyAskpassPrompt('Custom question?')).toBe('other')

    expect(detectAllowEmptyPrompt('Duo Push - Press Enter to send push notification:')).toBe(true)
    expect(detectAllowEmptyPrompt('请按回车确认推送登录')).toBe(true)
    expect(detectAllowEmptyPrompt("ubuntu@10.0.0.1's password:")).toBe(false)
  })

  it('校验 Bearer 令牌（错误令牌返回 403），并通过包装脚本完成提交、取消与 dispose 清理', async () => {
    const prompts: SshAuthPromptPayload[] = []
    const closed: string[] = []
    const waitingStates: boolean[] = []
    const userCancelled: string[] = []
    let nextPromptResolver: ((p: SshAuthPromptPayload) => void) | null = null
    const waitForPrompt = (expectedCount: number): Promise<SshAuthPromptPayload> => {
      if (prompts.length >= expectedCount) return Promise.resolve(prompts[expectedCount - 1]!)
      return new Promise((resolve) => {
        nextPromptResolver = resolve
      })
    }

    const broker = new SshAskpassBroker('h1', 'Demo Host', {
      onPrompt: (p) => {
        prompts.push(p)
        const resolver = nextPromptResolver
        nextPromptResolver = null
        resolver?.(p)
      },
      onPromptClosed: (id) => closed.push(id),
      onWaitingChanged: (w) => waitingStates.push(w),
      onUserCancel: (id) => userCancelled.push(id),
    })
    activeBrokers.push(broker)

    const started = await broker.start()
    expect(fs.existsSync(started.tmpDir)).toBe(true)
    expect(started.env.SSH_ASKPASS_REQUIRE).toBe('force')

    const badStatus = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: started.port,
          path: '/prompt',
          method: 'POST',
          headers: { Authorization: 'Bearer wrong-token', 'Content-Type': 'application/json' },
        },
        (res) => {
          res.resume()
          resolve(res.statusCode || 0)
        },
      )
      req.on('error', reject)
      req.end('{}')
    })
    expect(badStatus).toBe(403)

    const firstPromptPromise = waitForPrompt(1)
    const submitPromise = runWrapper(
      started.wrapperPath,
      "Enter passphrase for key 'id_ed25519':",
      started.env,
    )
    const firstPrompt = await firstPromptPromise
    expect(firstPrompt.kind).toBe('passphrase')
    expect(firstPrompt.stepIndex).toBe(1)
    expect(waitingStates).toEqual([true])

    expect(broker.respond(firstPrompt.requestId, 'top-secret-pass')).toBe(true)
    const submitRes = await submitPromise
    expect(submitRes.code).toBe(0)
    expect(submitRes.stdout.trim()).toBe('top-secret-pass')
    expect(closed).toContain(firstPrompt.requestId)
    expect(waitingStates).toEqual([true, false])
    expect(userCancelled).toEqual([])

    const secondPromptPromise = waitForPrompt(2)
    const cancelPromise = runWrapper(started.wrapperPath, 'Verification code:', started.env)
    const secondPrompt = await secondPromptPromise
    expect(secondPrompt.kind).toBe('verification')
    expect(secondPrompt.stepIndex).toBe(2)
    expect(broker.respond(secondPrompt.requestId, null)).toBe(true)
    const cancelRes = await cancelPromise
    expect(cancelRes.code).toBe(1)
    expect(cancelRes.stdout).toBe('')
    expect(userCancelled).toEqual([secondPrompt.requestId])

    broker.dispose()
    expect(fs.existsSync(started.tmpDir)).toBe(false)
  }, 15_000)

  it('超时未响应时自动取消并关闭提示', async () => {
    const closed: string[] = []
    const broker = new SshAskpassBroker(
      'h2',
      'Timeout Host',
      {
        onPrompt: () => undefined,
        onPromptClosed: (id) => closed.push(id),
      },
      { promptTimeoutMs: 120 },
    )
    activeBrokers.push(broker)

    const started = await broker.start()
    const res = await runWrapper(started.wrapperPath, "u@h's password:", started.env)
    expect(res.code).toBe(1)
    expect(closed).toHaveLength(1)
  }, 10_000)
})
