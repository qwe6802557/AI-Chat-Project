import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SshHostView } from '../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '../agentTask'
import { useSshStore } from '../ssh'
import { useWorkspaceStore } from '../workspace'

function makeHost(overrides: Partial<SshHostView> = {}): SshHostView {
  return {
    config: {
      id: 'app-prod',
      label: 'Prod HK',
      hostName: '10.0.0.8',
      port: 22,
      user: 'ubuntu',
      source: 'app',
      recentPaths: ['/opt/demo'],
    },
    status: 'idle',
    activeRunCount: 0,
    ...overrides,
  }
}

describe('useSshStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('加载主机列表并按来源分组、同步状态与失败诊断', async () => {
    vi.spyOn(runtimeBridge, 'isElectronRuntimeAvailable').mockReturnValue(true)
    const appHost = makeHost()
    const cfgHost = makeHost({
      config: {
        id: 'cfg-bastion',
        label: 'bastion',
        hostName: '10.0.0.2',
        port: 2222,
        user: 'ops',
        source: 'ssh-config',
        sshConfigAlias: 'bastion',
        recentPaths: [],
      },
      status: 'connected',
      nodeVersion: '22.12.0',
      rttMs: 18,
    })
    vi.spyOn(runtimeBridge, 'invoke').mockResolvedValue({
      hosts: [appHost, cfgHost],
      sshBinary: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe',
      sshConfigPath: 'C:\\Users\\u\\.ssh\\config',
    })

    const store = useSshStore()
    await store.loadHosts()

    expect(store.hosts).toHaveLength(2)
    expect(store.appHosts.map((h) => h.config.id)).toEqual(['app-prod'])
    expect(store.configHosts.map((h) => h.config.id)).toEqual(['cfg-bastion'])
    expect(store.isHostConnected('cfg-bastion')).toBe(true)
    expect(store.isHostConnected('app-prod')).toBe(false)
    expect(store.getHostLabel('app-prod')).toBe('Prod HK')
  })

  it('连接返回 host_key_unknown 时记录待确认指纹，信任后清除失败并置为已连接', async () => {
    const store = useSshStore()
    const failedHost = makeHost({ status: 'error', errorCode: 'host_key_unknown' })
    const connectedHost = makeHost({ status: 'connected', nodeVersion: '22.12.0' })

    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke')
    invokeSpy.mockResolvedValueOnce({
      ok: false,
      code: 'host_key_unknown',
      message: '首次连接需要确认指纹',
      details: {
        hostName: '10.0.0.8',
        port: 22,
        token: 'tok-123',
        fingerprints: [{ keyType: 'ED25519', bits: 256, fingerprint: 'SHA256:abc' }],
      },
      host: failedHost,
    })

    const first = await store.connectHost('app-prod')
    expect(first.ok).toBe(false)
    expect(store.pendingFailure['app-prod']?.code).toBe('host_key_unknown')
    expect(store.pendingFailure['app-prod']?.details?.token).toBe('tok-123')

    invokeSpy.mockResolvedValueOnce({ ok: true, host: connectedHost })
    const second = await store.trustHostKey('app-prod', 'tok-123')
    expect(second.ok).toBe(true)
    expect(store.pendingFailure['app-prod']).toBeUndefined()
    expect(store.isHostConnected('app-prod')).toBe(true)
  })

  it('响应 runtime 推送的 host-state-changed 与 logs-appended 事件', () => {
    const store = useSshStore()
    store.handleRuntimeEvent({
      kind: 'event',
      type: 'ssh:host-state-changed',
      host: makeHost({ status: 'connecting', stage: 'uploading_agent' }),
    })
    expect(store.getHostById('app-prod')?.stage).toBe('uploading_agent')

    store.handleRuntimeEvent({
      kind: 'event',
      type: 'ssh:logs-appended',
      entries: [
        {
          id: 'log-1',
          timestamp: Date.now(),
          hostId: 'app-prod',
          hostLabel: 'Prod HK',
          level: 'info',
          source: 'bootstrap',
          message: '上传远端代理',
        },
      ],
    })
    expect(store.logs).toHaveLength(1)
    expect(store.logs[0].message).toBe('上传远端代理')
  })

  it('点击离线 SSH 远程 Worktree 会话时保留绑定并进入待连接态，不误标已清理', async () => {
    const sshStore = useSshStore()
    const workspaceStore = useWorkspaceStore()
    const agentStore = useAgentTaskStore()
    sshStore.hosts = [makeHost({ status: 'disconnected' })]

    const wtUri = 'ssh://app-prod/home/ubuntu/.erj-code-server/worktrees/abc/wt-1'
    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke').mockResolvedValue({
      id: 'sess-wt',
      title: '远端隔离任务',
      workspaceRoot: 'ssh://app-prod/opt/demo',
      updatedAt: Date.now(),
      messages: [],
      worktree: {
        worktreePath: wtUri,
        parentWorkspaceRoot: 'ssh://app-prod/opt/demo',
        branch: 'wt/1',
        baseBranch: 'main',
        createdAt: Date.now(),
      },
    })

    await agentStore.selectSession('sess-wt', 'ssh://app-prod/opt/demo')

    expect(workspaceStore.workspaceRoot).toBe(wtUri)
    expect(workspaceStore.isPendingRemote).toBe(true)
    expect(agentStore.activeWorktree?.worktreePath).toBe(wtUri)
    expect(
      invokeSpy.mock.calls.some(
        ([payload]) => (payload as { type?: string }).type === 'agent:mark-worktree-cleaned',
      ),
    ).toBe(false)
  })
})
