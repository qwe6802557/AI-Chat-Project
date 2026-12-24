import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSshStore } from '@/stores/ssh'
import { useTerminalStore } from '@/stores/terminal'
import { useWorkspaceStore } from '@/stores/workspace'
import XtermTerminalPane from '../XtermTerminalPane.vue'

const writtenLines: string[] = []
const invokeMock = vi.fn()
const isElectronRuntimeAvailableMock = vi.fn(() => true)

vi.mock('@xterm/xterm', () => ({
  Terminal: class MockTerminal {
    cols = 100
    rows = 24
    options: Record<string, unknown> = {}
    loadAddon = vi.fn()
    open = vi.fn()
    onData = vi.fn(() => ({ dispose: vi.fn() }))
    onResize = vi.fn(() => ({ dispose: vi.fn() }))
    write = vi.fn()
    writeln = vi.fn((text: string) => {
      writtenLines.push(text)
    })
    clear = vi.fn()
    dispose = vi.fn()
  },
}))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class MockFitAddon {
    fit = vi.fn()
  },
}))

vi.mock('@/services/runtime-bridge', () => ({
  runtimeBridge: {
    isElectronRuntimeAvailable: () => isElectronRuntimeAvailableMock(),
    invoke: (req: unknown) => invokeMock(req),
    onEvent: vi.fn(() => () => undefined),
    onReconnected: vi.fn(() => () => undefined),
  },
}))

function createDeferred<T>() {
  let resolve!: (val: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('XtermTerminalPane 工作区切换联动与并发防漏', () => {
  const mountedWrappers: Array<ReturnType<typeof mount>> = []

  beforeEach(() => {
    writtenLines.length = 0
    invokeMock.mockReset()
    isElectronRuntimeAvailableMock.mockReturnValue(true)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        disconnect = vi.fn()
      },
    )
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
    setActivePinia(createPinia())
  })

  afterEach(() => {
    while (mountedWrappers.length > 0) {
      mountedWrappers.pop()?.unmount()
    }
    vi.unstubAllGlobals()
  })

  const mountPane = async () => {
    const wrapper = mount(XtermTerminalPane)
    mountedWrappers.push(wrapper)
    await flushPromises()
    return wrapper
  }

  it('本地项目切换时杀死旧 PTY、清空缓冲并按新目录重建，同路径大小写变化不重复重启', async () => {
    const workspaceStore = useWorkspaceStore()
    const terminalStore = useTerminalStore()
    workspaceStore.workspaceRoot = 'D:/repo-a'

    let seq = 0
    invokeMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === 'terminal:create') {
        seq += 1
        return {
          terminalId: `term_${seq}`,
          backendName: 'node-pty',
          workspaceRoot: workspaceStore.workspaceRoot,
        }
      }
      return { ok: true }
    })

    await mountPane()
    expect(terminalStore.activeTerminalId).toBe('term_1')
    expect(terminalStore.boundWorkspaceRoot).toBe('D:/repo-a')

    terminalStore.appendTerminalOutput('old repo-a output')
    expect(terminalStore.recentLines.length).toBe(1)

    workspaceStore.workspaceRoot = 'D:/repo-b'
    await flushPromises()

    expect(invokeMock).toHaveBeenCalledWith({
      type: 'terminal:kill',
      terminalId: 'term_1',
    })
    expect(terminalStore.recentLines).toEqual([])
    expect(terminalStore.activeTerminalId).toBe('term_2')
    expect(terminalStore.boundWorkspaceRoot).toBe('D:/repo-b')

    const createCallsBeforeCaseChange = invokeMock.mock.calls.filter(
      (c) => (c[0] as { type: string }).type === 'terminal:create',
    ).length
    workspaceStore.workspaceRoot = 'd:/repo-b'
    await flushPromises()
    const createCallsAfterCaseChange = invokeMock.mock.calls.filter(
      (c) => (c[0] as { type: string }).type === 'terminal:create',
    ).length
    expect(createCallsAfterCaseChange).toBe(createCallsBeforeCaseChange)
  })

  it('本地主仓与 Worktree 目录互切时释放旧目录 PTY 并重建', async () => {
    const workspaceStore = useWorkspaceStore()
    const terminalStore = useTerminalStore()
    workspaceStore.workspaceRoot = 'D:/repo-a'

    let seq = 0
    invokeMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === 'terminal:create') {
        seq += 1
        return {
          terminalId: `term_${seq}`,
          backendName: 'node-pty',
          workspaceRoot: workspaceStore.workspaceRoot,
        }
      }
      return { ok: true }
    })

    await mountPane()
    expect(terminalStore.activeTerminalId).toBe('term_1')

    const worktreeRoot = 'C:/Users/admin/.erj-code-data/worktrees/wt-01'
    workspaceStore.workspaceRoot = worktreeRoot
    await flushPromises()
    expect(invokeMock).toHaveBeenCalledWith({ type: 'terminal:kill', terminalId: 'term_1' })
    expect(terminalStore.activeTerminalId).toBe('term_2')
    expect(terminalStore.boundWorkspaceRoot).toBe(worktreeRoot)

    workspaceStore.workspaceRoot = 'D:/repo-a'
    await flushPromises()
    expect(invokeMock).toHaveBeenCalledWith({ type: 'terminal:kill', terminalId: 'term_2' })
    expect(terminalStore.activeTerminalId).toBe('term_3')
    expect(terminalStore.boundWorkspaceRoot).toBe('D:/repo-a')
  })

  it('同一 SSH 主机切换不同远端目录时准确重建远端终端', async () => {
    const workspaceStore = useWorkspaceStore()
    const sshStore = useSshStore()
    const terminalStore = useTerminalStore()
    vi.spyOn(sshStore, 'isHostConnected').mockReturnValue(true)
    vi.spyOn(sshStore, 'getHostLabel').mockReturnValue('prod-box')
    workspaceStore.workspaceRoot = 'ssh://host-1/srv/app-a'

    let seq = 0
    invokeMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === 'terminal:create') {
        seq += 1
        return {
          terminalId: `ssh_term_${seq}`,
          backendName: 'node-pty',
          sshHostId: 'host-1',
          workspaceRoot: workspaceStore.workspaceRoot,
        }
      }
      return { ok: true }
    })

    await mountPane()
    expect(terminalStore.activeTerminalId).toBe('ssh_term_1')
    expect(terminalStore.sshHostId).toBe('host-1')

    workspaceStore.workspaceRoot = 'ssh://host-1/srv/app-b'
    await flushPromises()

    expect(invokeMock).toHaveBeenCalledWith({
      type: 'terminal:kill',
      terminalId: 'ssh_term_1',
    })
    expect(terminalStore.activeTerminalId).toBe('ssh_term_2')
    expect(terminalStore.boundWorkspaceRoot).toBe('ssh://host-1/srv/app-b')
    expect(writtenLines.some((line) => line.includes('prod-box:/srv/app-b'))).toBe(true)
  })

  it('切入离线待连 SSH 工作区时终止本地 PTY，连接恢复后自动拉起远端终端', async () => {
    const workspaceStore = useWorkspaceStore()
    const sshStore = useSshStore()
    const terminalStore = useTerminalStore()
    const connectedSpy = vi.spyOn(sshStore, 'isHostConnected').mockReturnValue(false)
    vi.spyOn(sshStore, 'getHostLabel').mockReturnValue('offline-node')
    workspaceStore.workspaceRoot = 'D:/repo-a'

    let seq = 0
    invokeMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === 'terminal:create') {
        seq += 1
        return {
          terminalId: `term_${seq}`,
          backendName: 'node-pty',
          sshHostId: workspaceStore.activeSshHostId ?? undefined,
          workspaceRoot: workspaceStore.workspaceRoot,
        }
      }
      return { ok: true }
    })

    await mountPane()
    expect(terminalStore.activeTerminalId).toBe('term_1')
    terminalStore.appendTerminalOutput('local stale line')

    workspaceStore.setPendingRemoteWorkspace('ssh://host-2/srv/offline')
    await flushPromises()

    expect(invokeMock).toHaveBeenCalledWith({ type: 'terminal:kill', terminalId: 'term_1' })
    expect(terminalStore.activeTerminalId).toBeNull()
    expect(terminalStore.boundWorkspaceRoot).toBe('')
    expect(terminalStore.sshHostId).toBe('host-2')
    expect(terminalStore.exited).toBe(true)
    expect(terminalStore.recentLines).toEqual([])
    expect(
      invokeMock.mock.calls.filter((c) => (c[0] as { type: string }).type === 'terminal:create')
        .length,
    ).toBe(1)

    connectedSpy.mockReturnValue(true)
    workspaceStore.isPendingRemote = false
    await flushPromises()

    expect(terminalStore.activeTerminalId).toBe('term_2')
    expect(terminalStore.sshHostId).toBe('host-2')
    expect(terminalStore.boundWorkspaceRoot).toBe('ssh://host-2/srv/offline')
    expect(terminalStore.exited).toBe(false)
  })

  it('连续快速切换工作区时立即回收晚到的过期 PTY，避免孤儿进程与状态串扰', async () => {
    const workspaceStore = useWorkspaceStore()
    const terminalStore = useTerminalStore()
    workspaceStore.workspaceRoot = 'D:/repo-a'

    const deferredB = createDeferred<{
      terminalId: string
      backendName: 'node-pty'
      workspaceRoot: string
    }>()

    invokeMock.mockImplementation(async (req: { type: string }) => {
      if (req.type === 'terminal:create') {
        if (workspaceStore.workspaceRoot === 'D:/repo-a') {
          return {
            terminalId: 'term_a',
            backendName: 'node-pty',
            workspaceRoot: 'D:/repo-a',
          }
        }
        if (workspaceStore.workspaceRoot === 'D:/repo-b') {
          return deferredB.promise
        }
        return {
          terminalId: 'term_c',
          backendName: 'node-pty',
          workspaceRoot: 'D:/repo-c',
        }
      }
      return { ok: true }
    })

    await mountPane()
    expect(terminalStore.activeTerminalId).toBe('term_a')

    workspaceStore.workspaceRoot = 'D:/repo-b'
    await flushPromises()

    workspaceStore.workspaceRoot = 'D:/repo-c'
    await flushPromises()

    expect(terminalStore.activeTerminalId).toBe('term_c')
    expect(terminalStore.boundWorkspaceRoot).toBe('D:/repo-c')

    deferredB.resolve({
      terminalId: 'term_b_stale',
      backendName: 'node-pty',
      workspaceRoot: 'D:/repo-b',
    })
    await flushPromises()

    expect(invokeMock).toHaveBeenCalledWith({
      type: 'terminal:kill',
      terminalId: 'term_b_stale',
    })
    expect(terminalStore.activeTerminalId).toBe('term_c')
    expect(terminalStore.boundWorkspaceRoot).toBe('D:/repo-c')
  })
})
