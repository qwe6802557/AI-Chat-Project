import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SshConnectionManager } from '../ssh/ssh-connection.manager'
import { SshHostStore } from '../ssh/ssh-host.store'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-ssh-mgr-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

/**
 * 构造本地 Node 模拟 ssh 进程：支持未知指纹、指纹漂移、Node 缺失、首次上传自举、缓存命中与主动断开
 */
function buildMockSshScript(opts: {
  cacheFile: string
  modeFile: string
  expectedSha: string
  expectedLen: number
}): string {
  return `
const fs = require('fs');
const crypto = require('crypto');
const readline = require('readline');

const mode = fs.existsSync(${JSON.stringify(opts.modeFile)})
  ? fs.readFileSync(${JSON.stringify(opts.modeFile)}, 'utf8').trim()
  : 'ok';

if (mode === 'unknown_key') {
  process.stderr.write('No ED25519 host key is known for 10.0.0.5 and you have requested strict checking.\\nHost key verification failed.\\n');
  process.exit(255);
}
if (mode === 'changed_key') {
  process.stderr.write('@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\\nOffending ED25519 key in /home/u/.ssh/known_hosts:12\\nHost key verification failed.\\n');
  process.exit(255);
}
if (mode === 'node_missing') {
  process.stdout.write('ERJ_BOOT_ERR:NODE_MISSING:16.20.2|/usr/bin/node,/usr/local/bin/node\\n');
  process.exit(42);
}

process.stdout.write('Welcome to Mock Linux MOTD Banner!\\n');

const startRpc = (uploaded) => {
  process.stdout.write('ERJ_RPC:' + JSON.stringify({
    kind: 'event',
    type: 'ready',
    payload: {
      protocol: 1,
      pid: process.pid,
      nodeVersion: '22.12.0',
      platform: 'linux',
      arch: 'x64',
      homedir: '/home/mock',
      uploaded,
    },
  }) + '\\n');

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const req = JSON.parse(line);
    if (req.method === 'ping') {
      process.stdout.write('ERJ_RPC:' + JSON.stringify({
        kind: 'response', id: req.id, ok: true, data: { pong: true, uploaded },
      }) + '\\n');
    } else if (req.method === 'hang_and_drop') {
      setTimeout(() => process.exit(255), 50);
    } else if (req.method === 'echo') {
      process.stdout.write('ERJ_RPC:' + JSON.stringify({
        kind: 'response', id: req.id, ok: true, data: req.params,
      }) + '\\n');
    }
  });
};

if (!fs.existsSync(${JSON.stringify(opts.cacheFile)})) {
  const expectedLen = ${opts.expectedLen};
  const expectedSha = ${JSON.stringify(opts.expectedSha)};
  process.stdout.write('ERJ_NEED_AGENT:' + expectedSha.slice(0, 8) + '\\n');
  const buf = Buffer.allocUnsafe(expectedLen);
  let off = 0;
  while (off < expectedLen) {
    const n = fs.readSync(0, buf, off, expectedLen - off, null);
    if (n <= 0) process.exit(3);
    off += n;
  }
  const actual = crypto.createHash('sha256').update(buf).digest('hex');
  if (actual !== expectedSha) {
    process.stderr.write('SHA256 mismatch ' + actual + '\\n');
    process.exit(4);
  }
  fs.writeFileSync(${JSON.stringify(opts.cacheFile)}, buf);
  startRpc(true);
} else {
  startRpc(false);
}
`
}

describe('SshConnectionManager 连接池与安全契约', () => {
  it('完成首次自举上传、SHA-256 校验、MOTD 免疫、RPC 调用与二次连接缓存命中', async () => {
    const root = await makeTempDir()
    const bundlePath = path.join(root, 'remote-runtime.mjs')
    const bundleContent = Buffer.from('// mock remote agent bundle\nexport const ok = true;\n', 'utf8')
    await fs.writeFile(bundlePath, bundleContent)
    const expectedSha = crypto.createHash('sha256').update(bundleContent).digest('hex')

    const cacheFile = path.join(root, 'remote-cache.mjs')
    const modeFile = path.join(root, 'mode.txt')
    const mockScript = path.join(root, 'mock-ssh.cjs')
    await fs.writeFile(
      mockScript,
      buildMockSshScript({
        cacheFile,
        modeFile,
        expectedSha,
        expectedLen: bundleContent.byteLength,
      }),
      'utf8',
    )

    const store = new SshHostStore(path.join(root, 'data'), {
      sshConfigPath: path.join(root, 'missing-config'),
    })
    const { savedHost } = await store.saveHost({
      label: 'Test Linux',
      hostName: '10.0.0.5',
      port: 2222,
      user: 'ubuntu',
    })

    const disconnectedSpy = vi.fn()
    const mgr = new SshConnectionManager(
      store,
      { onHostDisconnected: disconnectedSpy },
      {
        agentBundlePath: bundlePath,
        knownHostsPath: path.join(root, 'known_hosts'),
        sshBinary: process.execPath,
        spawnProcess: (_cmd, args, options) =>
          spawn(process.execPath, [mockScript, ...args], options),
      },
    )

    try {
      const first = await mgr.connect(savedHost.id)
      expect(first.ok).toBe(true)
      if (first.ok) {
        expect(first.host.status).toBe('connected')
        expect(first.host.nodeVersion).toBe('22.12.0')
        expect(first.host.remotePlatform).toBe('linux')
      }

      const pingRes = await mgr.call<{ pong: boolean; uploaded: boolean }>(savedHost.id, 'ping')
      expect(pingRes).toEqual({ pong: true, uploaded: true })

      const echoRes = await mgr.call(savedHost.id, 'echo', { hello: 'world' })
      expect(echoRes).toEqual({ hello: 'world' })

      await mgr.disconnect(savedHost.id)
      expect(mgr.isConnected(savedHost.id)).toBe(false)

      const second = await mgr.connect(savedHost.id)
      expect(second.ok).toBe(true)
      const pingSecond = await mgr.call<{ pong: boolean; uploaded: boolean }>(savedHost.id, 'ping')
      expect(pingSecond).toEqual({ pong: true, uploaded: false })

      await expect(mgr.call(savedHost.id, 'hang_and_drop')).rejects.toThrow(/断开/)
      expect(disconnectedSpy).toHaveBeenCalledWith(savedHost.id, expect.stringContaining('断开'))
      expect(mgr.isConnected(savedHost.id)).toBe(false)
    } finally {
      mgr.disposeAll()
    }
  })

  it('正确处理 TOFU 未知指纹确认写入 known_hosts、指纹漂移强阻断与 Node 缺失', async () => {
    const root = await makeTempDir()
    const bundlePath = path.join(root, 'remote-runtime.mjs')
    const bundleContent = Buffer.from('export const v = 1;\n', 'utf8')
    await fs.writeFile(bundlePath, bundleContent)
    const expectedSha = crypto.createHash('sha256').update(bundleContent).digest('hex')

    const cacheFile = path.join(root, 'remote-cache.mjs')
    const modeFile = path.join(root, 'mode.txt')
    const knownHostsPath = path.join(root, '.ssh', 'known_hosts')
    const mockScript = path.join(root, 'mock-ssh.cjs')
    await fs.writeFile(
      mockScript,
      buildMockSshScript({
        cacheFile,
        modeFile,
        expectedSha,
        expectedLen: bundleContent.byteLength,
      }),
      'utf8',
    )

    const store = new SshHostStore(path.join(root, 'data'), {
      sshConfigPath: path.join(root, 'missing-config'),
    })
    const { savedHost } = await store.saveHost({
      label: 'Gate Host',
      hostName: '10.0.0.5',
      port: 2222,
      user: 'ubuntu',
    })

    const mgr = new SshConnectionManager(
      store,
      {},
      {
        agentBundlePath: bundlePath,
        knownHostsPath,
        sshBinary: process.execPath,
        spawnProcess: (_cmd, args, options) => {
          const currentMode = fsSync.existsSync(knownHostsPath) ? 'ok' : undefined
          if (currentMode === 'ok') {
            const cur = fsSync.readFileSync(modeFile, 'utf8').trim()
            if (cur === 'unknown_key') {
              fsSync.writeFileSync(modeFile, 'ok', 'utf8')
            }
          }
          return spawn(process.execPath, [mockScript, ...args], options)
        },
        hostKeyScanner: async () => ({
          rawKeyLines: ['[10.0.0.5]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey'],
          fingerprints: [
            { bits: 256, keyType: 'ED25519', fingerprint: 'SHA256:mockFingerprint123' },
          ],
        }),
      },
    )

    try {
      await fs.writeFile(modeFile, 'node_missing', 'utf8')
      const missingRes = await mgr.connect(savedHost.id)
      expect(missingRes.ok).toBe(false)
      if (!missingRes.ok) {
        expect(missingRes.code).toBe('node_missing')
        expect(missingRes.details?.detectedNodeVersion).toBe('16.20.2')
        expect(missingRes.details?.probedPaths).toContain('/usr/bin/node')
      }

      await fs.writeFile(modeFile, 'changed_key', 'utf8')
      const changedRes = await mgr.connect(savedHost.id)
      expect(changedRes.ok).toBe(false)
      if (!changedRes.ok) {
        expect(changedRes.code).toBe('host_key_changed')
        expect(changedRes.details?.removeCommand).toBe('ssh-keygen -R [10.0.0.5]:2222')
        expect(changedRes.details?.token).toBeUndefined()
      }

      await fs.writeFile(modeFile, 'unknown_key', 'utf8')
      const unknownRes = await mgr.connect(savedHost.id)
      expect(unknownRes.ok).toBe(false)
      if (!unknownRes.ok) {
        expect(unknownRes.code).toBe('host_key_unknown')
        expect(unknownRes.details?.token).toBeTruthy()
        expect(unknownRes.details?.fingerprints?.[0]?.fingerprint).toBe('SHA256:mockFingerprint123')

        const trusted = await mgr.trustHostKey(savedHost.id, unknownRes.details!.token!)
        expect(trusted.ok).toBe(true)
        const written = await fs.readFile(knownHostsPath, 'utf8')
        expect(written).toContain('AAAAC3NzaC1lZDI1NTE5AAAAIMockKey')
      }
    } finally {
      mgr.disposeAll()
    }
  })

  it('交互模式下通过 SSH_ASKPASS 中转口令、暂停握手超时并保持 StrictHostKeyChecking=yes', async () => {
    const root = await makeTempDir()
    const bundlePath = path.join(root, 'remote-runtime.mjs')
    const bundleContent = Buffer.from('export const ok = true;\n', 'utf8')
    await fs.writeFile(bundlePath, bundleContent)

    const askScript = path.join(root, 'mock-askpass-ssh.cjs')
    await fs.writeFile(
      askScript,
      `
const { execFileSync } = require('child_process');
const askpass = process.env.SSH_ASKPASS;
if (!askpass || process.env.SSH_ASKPASS_REQUIRE !== 'force') {
  process.stderr.write('Permission denied (publickey).\\n');
  process.exit(255);
}
const out = process.platform === 'win32'
  ? execFileSync('cmd.exe', ['/d', '/s', '/c', askpass, "ubuntu@10.0.0.5's password:"], { encoding: 'utf8' })
  : execFileSync(askpass, ["ubuntu@10.0.0.5's password:"], { encoding: 'utf8' });
if (out.trim() !== 'open-sesame') {
  process.stderr.write('Permission denied, please try again.\\n');
  process.exit(255);
}
process.stdout.write('ERJ_RPC:' + JSON.stringify({
  kind: 'event',
  type: 'ready',
  payload: { protocol: 1, pid: process.pid, nodeVersion: '22.12.0', platform: 'linux', arch: 'x64', homedir: '/home/ubuntu' },
}) + '\\n');
setInterval(() => {}, 1000);
`,
      'utf8',
    )

    const store = new SshHostStore(path.join(root, 'data'), {
      sshConfigPath: path.join(root, 'missing-config'),
    })
    const { savedHost } = await store.saveHost({
      label: 'Interactive Host',
      hostName: '10.0.0.5',
      port: 22,
      user: 'ubuntu',
      authMode: 'interactive',
    })

    let capturedArgs: readonly string[] = []
    let capturedAskpassPath = ''
    const mgr = new SshConnectionManager(
      store,
      {
        onAuthPrompt: (prompt) => {
          // 故意延迟超过 handshakeTimeoutMs (2500ms)，验证等待用户输入期间握手超时已暂停
          setTimeout(() => {
            mgr.respondAuthPrompt(prompt.requestId, 'open-sesame')
          }, 2900)
        },
      },
      {
        agentBundlePath: bundlePath,
        sshBinary: process.execPath,
        handshakeTimeoutMs: 2500,
        spawnProcess: (_cmd, args, options) => {
          capturedArgs = args
          capturedAskpassPath = String(options.env?.SSH_ASKPASS || '')
          return spawn(process.execPath, [askScript, ...args], options)
        },
      },
    )

    try {
      const res = await mgr.connect(savedHost.id)
      expect(res, JSON.stringify(res)).toMatchObject({ ok: true })
      expect(capturedArgs).toContain('BatchMode=no')
      expect(capturedArgs).toContain('StrictHostKeyChecking=yes')
      expect(capturedAskpassPath).toBeTruthy()
      expect(fsSync.existsSync(path.dirname(capturedAskpassPath))).toBe(false)
    } finally {
      mgr.disposeAll()
    }
  }, 20_000)

  it('支持多步 MFA（口令 + 动态验证码）递增步序，并在用户取消时立即中止握手返回 auth_cancelled', async () => {
    const root = await makeTempDir()
    const bundlePath = path.join(root, 'remote-runtime.mjs')
    await fs.writeFile(bundlePath, Buffer.from('export const ok = true;\n', 'utf8'))

    const mfaScript = path.join(root, 'mock-mfa-ssh.cjs')
    await fs.writeFile(
      mfaScript,
      `
const { execFileSync } = require('child_process');
const askpass = process.env.SSH_ASKPASS;
const ask = (prompt) => process.platform === 'win32'
  ? execFileSync('cmd.exe', ['/d', '/s', '/c', askpass, prompt], { encoding: 'utf8' }).trim()
  : execFileSync(askpass, [prompt], { encoding: 'utf8' }).trim();
const p1 = ask("Enter passphrase for key '/home/u/.ssh/id_rsa':");
if (p1 !== 'pass-1') process.exit(255);
const p2 = ask('Google Authenticator Verification code:');
if (p2 !== '482910') {
  // 若未被中止则会继续弹出第 3 次提示
  ask('Retry Verification code:');
  process.exit(255);
}
process.stdout.write('ERJ_RPC:' + JSON.stringify({
  kind: 'event',
  type: 'ready',
  payload: { protocol: 1, pid: process.pid, nodeVersion: '22.12.0', platform: 'linux', arch: 'x64', homedir: '/home/ubuntu' },
}) + '\\n');
setInterval(() => {}, 1000);
`,
      'utf8',
    )

    const store = new SshHostStore(path.join(root, 'data'), {
      sshConfigPath: path.join(root, 'missing-config'),
    })
    const { savedHost } = await store.saveHost({
      label: 'MFA Host',
      hostName: '10.0.0.8',
      port: 22,
      user: 'ubuntu',
      authMode: 'interactive',
    })

    const receivedSteps: Array<{ stepIndex?: number; kind: string }> = []
    let shouldCancelSecond = false
    let capturedAskpassDir = ''
    const mgr = new SshConnectionManager(
      store,
      {
        onAuthPrompt: (prompt) => {
          receivedSteps.push({ stepIndex: prompt.stepIndex, kind: prompt.kind })
          const reply =
            prompt.kind === 'passphrase'
              ? 'pass-1'
              : shouldCancelSecond
                ? null
                : '482910'
          setTimeout(() => {
            mgr.respondAuthPrompt(prompt.requestId, reply)
          }, 20)
        },
      },
      {
        agentBundlePath: bundlePath,
        sshBinary: process.execPath,
        handshakeTimeoutMs: 8000,
        spawnProcess: (_cmd, args, options) => {
          capturedAskpassDir = path.dirname(String(options.env?.SSH_ASKPASS || ''))
          return spawn(process.execPath, [mfaScript, ...args], options)
        },
      },
    )

    try {
      const okRes = await mgr.connect(savedHost.id)
      expect(okRes.ok).toBe(true)
      expect(receivedSteps).toEqual([
        { stepIndex: 1, kind: 'passphrase' },
        { stepIndex: 2, kind: 'verification' },
      ])
      expect(fsSync.existsSync(capturedAskpassDir)).toBe(false)

      await mgr.disconnect(savedHost.id)
      receivedSteps.length = 0
      shouldCancelSecond = true

      const cancelRes = await mgr.connect(savedHost.id)
      expect(cancelRes.ok).toBe(false)
      if (!cancelRes.ok) {
        expect(cancelRes.code).toBe('auth_cancelled')
        expect(cancelRes.host.status).toBe('idle')
      }
      expect(receivedSteps).toEqual([
        { stepIndex: 1, kind: 'passphrase' },
        { stepIndex: 2, kind: 'verification' },
      ])
      expect(fsSync.existsSync(capturedAskpassDir)).toBe(false)
    } finally {
      mgr.disposeAll()
    }
  }, 20_000)
})
