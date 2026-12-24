import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { McpServerConfig } from '../../ipc/protocol'

/**
 * 除 MCP SDK 默认白名单外，额外安全透传的宿主工具链、代理与包管理器缓存环境变量
 */
const EXTRA_STDIO_INHERITED_ENV_VARS = [
  'TMP',
  'TEMP',
  'COMSPEC',
  'PATHEXT',
  'WINDIR',
  'ProgramData',
  'NVM_HOME',
  'NVM_SYMLINK',
  'NODE_EXTRA_CA_CERTS',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'npm_config_cache',
  'NPM_CONFIG_CACHE',
  'npm_config_registry',
  'UV_CACHE_DIR',
  'PIP_CACHE_DIR',
]

export function buildStdioProcessEnv(configEnv?: Record<string, string>): Record<string, string> {
  const inherited: Record<string, string> = {
    ...getDefaultEnvironment(),
  }
  for (const key of EXTRA_STDIO_INHERITED_ENV_VARS) {
    const val = process.env[key]
    if (typeof val === 'string' && val.length > 0 && !val.startsWith('()')) {
      inherited[key] = val
    }
  }
  return {
    ...inherited,
    ...(configEnv || {}),
  }
}

/**
 * 按配置显式构造 stdio / Streamable HTTP / SSE 传输层实例（禁止隐式降级）
 */
export function createMcpClientTransport(params: {
  config: McpServerConfig
  defaultCwd: string
  onStderrLines: (lines: string[]) => void
}): { transport: Transport; spawnedCwd?: string } {
  const { config, defaultCwd, onStderrLines } = params

  if (config.transport === 'stdio') {
    const mergedEnv = buildStdioProcessEnv(config.env)
    const effectiveCwd = config.cwd?.trim() || defaultCwd
    const stdioTransport = new StdioClientTransport({
      command: config.command!,
      args: config.args || [],
      env: mergedEnv,
      cwd: effectiveCwd,
      stderr: 'pipe',
    })

    stdioTransport.stderr?.on('data', (chunk: Buffer | string) => {
      const lines = String(chunk)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
      if (lines.length > 0) {
        onStderrLines(lines)
      }
    })
    return { transport: stdioTransport, spawnedCwd: effectiveCwd }
  }

  const endpoint = new URL(config.url!)
  const requestInit: RequestInit | undefined = config.headers
    ? { headers: { ...config.headers } }
    : undefined

  if (config.transport === 'streamable-http') {
    return {
      transport: new StreamableHTTPClientTransport(endpoint, { requestInit }),
    }
  }

  return {
    transport: new SSEClientTransport(endpoint, { requestInit }),
  }
}

export function formatMcpConnectError(config: McpServerConfig, err: unknown): string {
  const detail = err instanceof Error ? err.message : String(err)
  if (config.transport === 'streamable-http') {
    return `Streamable HTTP 握手失败（若目标仅支持旧版 SSE，请切换传输协议为 sse）: ${detail}`
  }
  if (config.transport === 'sse') {
    return `SSE 握手失败（若目标采用新版 Streamable HTTP，请切换传输协议为 streamable-http）: ${detail}`
  }
  return `stdio 子进程连接失败: ${detail}`
}
