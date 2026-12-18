import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SshHostView } from '../../../../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useSshStore } from '@/stores/ssh'
import { useWorkbenchLayoutStore } from '@/stores/workbenchLayout'
import SshHostModal from '../SshHostModal.vue'

function makeHost(overrides: Partial<SshHostView> = {}): SshHostView {
  return {
    config: {
      id: 'app-linux',
      label: 'Test Linux',
      hostName: '10.0.0.9',
      port: 22,
      user: 'ubuntu',
      source: 'app',
      recentPaths: ['/home/ubuntu/demo'],
    },
    status: 'idle',
    activeRunCount: 0,
    ...overrides,
  }
}

describe('SshHostModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
    vi.spyOn(runtimeBridge, 'isElectronRuntimeAvailable').mockReturnValue(true)
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('在 TOFU 未知指纹时展示确认按钮并触发信任，在指纹漂移时仅展示关闭与清理命令', async () => {
    const sshStore = useSshStore()
    const layoutStore = useWorkbenchLayoutStore()
    const host = makeHost()

    vi.spyOn(sshStore, 'loadHosts').mockImplementation(async () => {
      sshStore.hosts = [host]
      sshStore.sshBinary = 'ssh.exe'
      sshStore.sshConfigPath = 'C:\\Users\\u\\.ssh\\config'
      return {
        hosts: [host],
        sshBinary: 'ssh.exe',
        sshConfigPath: 'C:\\Users\\u\\.ssh\\config',
      }
    })
    const trustSpy = vi.spyOn(sshStore, 'trustHostKey').mockResolvedValue({
      ok: true,
      host: { ...host, status: 'connected' },
    })

    const wrapper = mount(SshHostModal, { attachTo: document.body })
    layoutStore.openSshModal({ hostId: 'app-linux', tab: 'browse' })
    await flushPromises()

    sshStore.pendingFailure = {
      'app-linux': {
        code: 'host_key_unknown',
        message: '首次连接需要确认指纹',
        details: {
          hostName: '10.0.0.9',
          port: 22,
          token: 'tok-xyz',
          fingerprints: [{ keyType: 'ED25519', bits: 256, fingerprint: 'SHA256:verifyMe' }],
        },
      },
    }
    await wrapper.vm.$nextTick()

    const dialog = document.body.querySelector('.ssh-window')!
    expect(dialog.textContent).toContain('SHA256:verifyMe')
    const trustBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('信任并继续'),
    )
    expect(trustBtn).toBeTruthy()
    trustBtn!.click()
    await flushPromises()
    expect(trustSpy).toHaveBeenCalledWith('app-linux', 'tok-xyz')

    sshStore.pendingFailure = {
      'app-linux': {
        code: 'host_key_changed',
        message: '主机指纹发生变更',
        details: {
          hostName: '10.0.0.9',
          port: 22,
          offendingLocation: 'known_hosts:4',
          removeCommand: 'ssh-keygen -R "10.0.0.9"',
        },
      },
    }
    await wrapper.vm.$nextTick()

    expect(dialog.textContent).toContain('ssh-keygen -R "10.0.0.9"')
    const anyTrustBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('信任并继续'),
    )
    expect(anyTrustBtn).toBeUndefined()
  })

  it('已连接时渲染远端目录列表，支持 Node 缺失诊断卡跳转到配置页', async () => {
    const sshStore = useSshStore()
    const layoutStore = useWorkbenchLayoutStore()
    const host = makeHost({ status: 'connected', nodeVersion: '22.12.0', rttMs: 12 })

    vi.spyOn(sshStore, 'loadHosts').mockImplementation(async () => {
      sshStore.hosts = [host]
      sshStore.sshBinary = 'ssh.exe'
      sshStore.sshConfigPath = 'C:\\Users\\u\\.ssh\\config'
      return {
        hosts: [host],
        sshBinary: 'ssh.exe',
        sshConfigPath: 'C:\\Users\\u\\.ssh\\config',
      }
    })
    vi.spyOn(sshStore, 'listRemoteDirs').mockImplementation(async () => {
      const res = {
        hostId: 'app-linux',
        currentPath: '/home/ubuntu',
        parentPath: '/home',
        homedir: '/home/ubuntu',
        entries: [{ name: 'demo', path: '/home/ubuntu/demo', isHidden: false, isSymlink: false }],
      }
      sshStore.dirList = res
      return res
    })

    const wrapper = mount(SshHostModal, { attachTo: document.body })
    layoutStore.openSshModal({ hostId: 'app-linux', tab: 'browse' })
    await flushPromises()

    const dialog = document.body.querySelector('.ssh-window')!
    expect(dialog.textContent).toContain('Node 22.12.0')
    expect(dialog.textContent).toContain('demo')
    expect(dialog.textContent).toContain('打开此目录')

    sshStore.pendingFailure = {
      'app-linux': {
        code: 'node_missing',
        message: '未找到 Node 18+',
        details: {
          detectedNodeVersion: '16.20.2',
          probedPaths: ['/usr/bin/node'],
          installHint: 'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -',
        },
      },
    }
    await wrapper.vm.$nextTick()
    expect(dialog.textContent).toContain('16.20.2')
    const jumpBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('配置自定义 Node 路径'),
    )
    expect(jumpBtn).toBeTruthy()
    jumpBtn!.click()
    await wrapper.vm.$nextTick()
    expect(dialog.textContent).toContain('远端 Node.js 路径覆盖')
  })

  it('在收到 ssh:auth-prompt 时渲染纯内存口令卡片并支持提交，鉴权失败时展示口令重试按钮', async () => {
    const sshStore = useSshStore()
    const layoutStore = useWorkbenchLayoutStore()
    const host = makeHost({ status: 'connecting' })

    vi.spyOn(sshStore, 'loadHosts').mockImplementation(async () => {
      sshStore.hosts = [host]
      sshStore.sshBinary = 'ssh.exe'
      sshStore.sshConfigPath = 'C:\\Users\\u\\.ssh\\config'
      return { hosts: [host], sshBinary: 'ssh.exe', sshConfigPath: 'C:\\Users\\u\\.ssh\\config' }
    })
    const respondSpy = vi.spyOn(sshStore, 'respondAuthPrompt').mockResolvedValue()
    const connectSpy = vi.spyOn(sshStore, 'connectHost').mockResolvedValue({
      ok: true,
      host: { ...host, status: 'connected' },
    })

    const wrapper = mount(SshHostModal, { attachTo: document.body })
    layoutStore.openSshModal({ hostId: 'app-linux', tab: 'browse' })
    await flushPromises()

    sshStore.activeAuthPrompt = {
      requestId: 'ask-42',
      hostId: 'app-linux',
      hostLabel: 'Test Linux',
      prompt: "ubuntu@10.0.0.9's password:",
      kind: 'password',
      echo: false,
    }
    await wrapper.vm.$nextTick()

    const dialog = document.body.querySelector('.ssh-window')!
    expect(dialog.textContent).toContain("ubuntu@10.0.0.9's password:")
    const input = dialog.querySelector<HTMLInputElement>('.secret-input')!
    input.value = 'my-temp-pass'
    input.dispatchEvent(new Event('input'))
    await wrapper.vm.$nextTick()
    dialog.querySelector('form.prompt-form')!.dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(respondSpy).toHaveBeenCalledWith('ask-42', 'my-temp-pass')

    sshStore.activeAuthPrompt = null
    sshStore.hosts = [makeHost({ status: 'error' })]
    sshStore.pendingFailure = {
      'app-linux': { code: 'auth_failed', message: 'SSH 鉴权失败' },
    }
    await wrapper.vm.$nextTick()
    const retryBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('使用密码 / 口令重试'),
    )
    expect(retryBtn).toBeTruthy()
    retryBtn!.click()
    await flushPromises()
    expect(connectSpy).toHaveBeenCalledWith('app-linux', { interactive: true })
  })

  it('在多步 MFA 时展示步骤徽标、支持推送空回车确认、取消认证不落入红框，且新增页副标题随认证方式联动', async () => {
    const sshStore = useSshStore()
    const layoutStore = useWorkbenchLayoutStore()
    const host = makeHost({ status: 'connecting' })

    vi.spyOn(sshStore, 'loadHosts').mockImplementation(async () => {
      sshStore.hosts = [host]
      sshStore.sshBinary = 'ssh.exe'
      sshStore.sshConfigPath = 'C:\\Users\\u\\.ssh\\config'
      return { hosts: [host], sshBinary: 'ssh.exe', sshConfigPath: 'C:\\Users\\u\\.ssh\\config' }
    })
    const respondSpy = vi.spyOn(sshStore, 'respondAuthPrompt').mockResolvedValue()

    const wrapper = mount(SshHostModal, { attachTo: document.body })
    layoutStore.openSshModal({ hostId: 'app-linux', tab: 'browse' })
    await flushPromises()

    sshStore.activeAuthPrompt = {
      requestId: 'ask-mfa-2',
      hostId: 'app-linux',
      hostLabel: 'Test Linux',
      prompt: 'Duo Push - Press Enter to send push notification:',
      kind: 'verification',
      echo: false,
      stepIndex: 2,
      allowEmpty: true,
    }
    await wrapper.vm.$nextTick()

    const dialog = document.body.querySelector('.ssh-window')!
    expect(dialog.textContent).toContain('第 2 步验证')
    expect(dialog.textContent).toContain('确认并继续')

    // 允许空回车直接提交推送确认
    dialog.querySelector('form.prompt-form')!.dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(respondSpy).toHaveBeenCalledWith('ask-mfa-2', '')

    // 取消认证返回 auth_cancelled 后不记录失败错误卡
    sshStore.activeAuthPrompt = null
    sshStore.pendingFailure = {}
    const cancelledRes = await sshStore.connectHost('app-linux').catch(() => null)
    expect(cancelledRes).toBeNull()
    sshStore.handleRuntimeEvent({
      kind: 'event',
      type: 'ssh:host-state-changed',
      host: makeHost({ status: 'idle' }),
    })
    await wrapper.vm.$nextTick()
    expect(dialog.querySelector('.diag-card')).toBeNull()

    // 新增主机表单切换「密钥或口令」后副标题同步更新
    const addBtn = dialog.querySelector<HTMLButtonElement>('.rail-icon-btn.is-add')!
    addBtn.click()
    await wrapper.vm.$nextTick()
    expect(dialog.textContent).toContain('使用本机 OpenSSH 密钥或 ssh-agent 认证')
    const interactiveBtn = Array.from(dialog.querySelectorAll('.auth-seg-btn')).find((b) =>
      b.textContent?.includes('密钥或口令'),
    ) as HTMLButtonElement
    interactiveBtn.click()
    await wrapper.vm.$nextTick()
    expect(dialog.textContent).toContain('纯内存交互式口令 / 动态验证码认证')
  })
})
