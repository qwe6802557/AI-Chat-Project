import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseSshConfigFile } from '../ssh/ssh-config.parser'
import { SshHostStore } from '../ssh/ssh-host.store'
import { buildRemoteAgentLoaderJs } from '../ssh/ssh-utils'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-ssh-store-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('SshConfigParser 与 SshHostStore', () => {
  it('解析 ~/.ssh/config 的 Host、Include 与通配符默认值，且跳过通配符和非法别名', async () => {
    const root = await makeTempDir()
    const subDir = path.join(root, 'conf.d')
    await fs.mkdir(subDir)

    await fs.writeFile(
      path.join(subDir, 'extra.conf'),
      [
        'Host staging',
        '  HostName 10.0.0.22',
        '  Port 2222',
        '  User deploy',
      ].join('\n'),
      'utf8',
    )

    const cfgPath = path.join(root, 'config')
    await fs.writeFile(
      cfgPath,
      [
        'Include conf.d/*.conf',
        'Host prod-hk',
        '  HostName 1.2.3.4 # 生产节点',
        '  User ubuntu',
        '  IdentityFile "~/.ssh/id ed25519"',
        '  ProxyJump bastion',
        'Host *.internal -bad',
        '  User ignored',
        'Host *',
        '  IdentityFile ~/.ssh/id_default',
      ].join('\n'),
      'utf8',
    )

    const parsed = await parseSshConfigFile(cfgPath)
    expect(parsed.map((h) => h.alias)).toEqual(['staging', 'prod-hk'])
    expect(parsed[0]).toMatchObject({
      alias: 'staging',
      hostName: '10.0.0.22',
      port: 2222,
      user: 'deploy',
      identityFile: '~/.ssh/id_default',
    })
    expect(parsed[1]).toMatchObject({
      alias: 'prod-hk',
      hostName: '1.2.3.4',
      port: 22,
      user: 'ubuntu',
      identityFile: '~/.ssh/id ed25519',
      proxyJump: 'bastion',
    })
  })

  it('支持应用内主机 CRUD，且对 ssh-config 来源仅写入覆盖元数据而不修改原配置文件', async () => {
    const root = await makeTempDir()
    const cfgPath = path.join(root, 'ssh_config')
    const originalConfig = 'Host tencent\n  HostName 1.15.171.111\n  User ubuntu\n'
    await fs.writeFile(cfgPath, originalConfig, 'utf8')

    const store = new SshHostStore(path.join(root, 'data'), { sshConfigPath: cfgPath })
    const initial = await store.reload()
    expect(initial).toHaveLength(1)
    expect(initial[0]?.source).toBe('ssh-config')

    const { savedHost } = await store.saveHost({
      id: 'tencent',
      source: 'ssh-config',
      label: '腾讯云生产',
      nodePath: '/usr/local/bin/node',
      defaultPath: '/opt/aichat/',
    })
    expect(savedHost.label).toBe('腾讯云生产')
    expect(savedHost.nodePath).toBe('/usr/local/bin/node')
    expect(savedHost.defaultPath).toBe('/opt/aichat')
    expect(await fs.readFile(cfgPath, 'utf8')).toBe(originalConfig)

    const created = await store.saveHost({
      label: 'Dev Box',
      hostName: '192.168.1.50',
      port: 2200,
      user: 'dev',
      identityFile: '~/.ssh/id_dev',
    })
    expect(created.savedHost.source).toBe('app')
    expect(created.hosts).toHaveLength(2)

    await store.recordRecentPath(created.savedHost.id, '/home/dev/RepoA')
    const afterRecent = await store.recordRecentPath(created.savedHost.id, '/home/dev/repoa')
    const devHost = afterRecent.find((h) => h.id === created.savedHost.id)!
    expect(devHost.recentPaths).toEqual(['/home/dev/repoa', '/home/dev/RepoA'])

    const afterDel = await store.deleteHost(created.savedHost.id)
    expect(afterDel).toHaveLength(1)

    await expect(
      store.saveHost({ label: 'Bad', hostName: '-oProxyCommand=id', port: 22, user: 'root' }),
    ).rejects.toThrow()
  })

  it('远端代理加载器原子落盘后仅保留最近 3 份缓存并清理残留 .tmp 文件', async () => {
    const root = await makeTempDir()
    const agentsDir = path.join(root, 'agents')
    await fs.mkdir(agentsDir)

    const nowSec = Math.floor(Date.now() / 1000)
    const oldNames = [
      { name: 'remote-runtime-11111111.mjs', offset: -400 },
      { name: 'remote-runtime-22222222.mjs', offset: -300 },
      { name: 'remote-runtime-33333333.mjs', offset: -200 },
      { name: 'remote-runtime-44444444.mjs', offset: -100 },
    ]
    for (const item of oldNames) {
      const file = path.join(agentsDir, item.name)
      await fs.writeFile(file, 'export const v = 0;\n', 'utf8')
      const t = new Date((nowSec + item.offset) * 1000)
      await fs.utimes(file, t, t)
    }
    await fs.writeFile(path.join(agentsDir, 'remote-runtime-99999999.mjs.tmp.123'), 'partial', 'utf8')
    await fs.writeFile(path.join(agentsDir, 'keep-other.txt'), 'note', 'utf8')

    const payload = Buffer.from('console.log("AGENT_LOADED_OK");\n', 'utf8')
    const sha = crypto.createHash('sha256').update(payload).digest('hex')
    const target = path.join(agentsDir, `remote-runtime-${sha.slice(0, 8)}.mjs`)
    const loader = buildRemoteAgentLoaderJs(3)

    const res = spawnSync(
      process.execPath,
      ['-e', loader, target, String(payload.byteLength), sha],
      { input: payload, encoding: 'utf8' },
    )
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('AGENT_LOADED_OK')

    const remaining = (await fs.readdir(agentsDir)).sort()
    expect(remaining).toEqual(
      [
        'keep-other.txt',
        'remote-runtime-33333333.mjs',
        'remote-runtime-44444444.mjs',
        path.basename(target),
      ].sort(),
    )
  })
})
