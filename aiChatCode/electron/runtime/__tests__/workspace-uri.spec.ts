import { describe, expect, it } from 'vitest'
import {
  extractWorkspaceDisplayInfo,
  formatSshWorkspaceUri,
  isSshWorkspaceUri,
  isValidSshHostId,
  normalizeWorkspaceKey,
  parseSshWorkspaceUri,
} from '../../ipc/workspace-uri'

describe('workspace-uri 工具', () => {
  it('正确解析与格式化 ssh:// URI 并保留远端 Linux 路径大小写', () => {
    const uri = formatSshWorkspaceUri('Prod-HK', '/opt/MyApp/Src/')
    expect(uri).toBe('ssh://Prod-HK/opt/MyApp/Src')
    expect(isSshWorkspaceUri(uri)).toBe(true)
    expect(isSshWorkspaceUri('D:\\projects\\demo')).toBe(false)

    const parsed = parseSshWorkspaceUri(uri)
    expect(parsed).toEqual({ hostId: 'Prod-HK', remotePath: '/opt/MyApp/Src' })

    expect(normalizeWorkspaceKey('ssh://Prod-HK/opt/MyApp')).toBe('ssh://prod-hk/opt/MyApp')
    expect(normalizeWorkspaceKey('ssh://prod-hk/opt/myapp')).not.toBe(
      normalizeWorkspaceKey('ssh://prod-hk/opt/MyApp'),
    )
    expect(formatSshWorkspaceUri('box', '/')).toBe('ssh://box/')
  })

  it('拦截以 - 开头的主机标识与非法控制字符，阻断选项注入', () => {
    expect(isValidSshHostId('-oProxyCommand=id')).toBe(false)
    expect(isValidSshHostId('bad host')).toBe(false)
    expect(isValidSshHostId('prod_01.internal')).toBe(true)

    expect(() => formatSshWorkspaceUri('-evil', '/tmp')).toThrow()
    expect(() => parseSshWorkspaceUri('ssh://-evil/tmp')).toThrow()
    expect(() => parseSshWorkspaceUri('ssh://prod-hk')).toThrow()
    expect(() => formatSshWorkspaceUri('prod-hk', '/tmp/\nbad')).toThrow()
  })

  it('提取本机与远程工作区的展示名称与紧凑路径', () => {
    expect(extractWorkspaceDisplayInfo('ssh://prod-hk/opt/aichat')).toEqual({
      isRemote: true,
      name: 'aichat',
      hostId: 'prod-hk',
      compactPath: '/opt/aichat',
    })
    expect(extractWorkspaceDisplayInfo('ssh://prod-hk/')).toEqual({
      isRemote: true,
      name: '/',
      hostId: 'prod-hk',
      compactPath: '/',
    })
    expect(extractWorkspaceDisplayInfo('D:\\personalProject\\demo\\')).toEqual({
      isRemote: false,
      name: 'demo',
      compactPath: 'D:/personalProject/demo',
    })
  })
})
