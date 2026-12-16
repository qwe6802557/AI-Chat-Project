// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { McpLogBuffer, redactSensitiveText } from '../mcp/mcp-log.buffer'

describe('McpLogBuffer 结构化日志与脱敏缓冲', () => {
  it('自动脱敏 Bearer 令牌、CLI 密钥参数与 JSON 密钥字段', () => {
    const raw =
      'Authorization: Bearer sk-live-1234567890 --api-key=ctx7_secret_abc --token mytoken999 {"password":"p@ssword123"}'
    const redacted = redactSensitiveText(raw)

    expect(redacted).not.toContain('sk-live-1234567890')
    expect(redacted).not.toContain('ctx7_secret_abc')
    expect(redacted).not.toContain('mytoken999')
    expect(redacted).not.toContain('p@ssword123')
    expect(redacted).toContain('Bearer ••••••••')
    expect(redacted).toContain('--api-key=••••••••')
    expect(redacted).toContain('"password":"••••••••"')
  })

  it('按环形上限裁剪、支持按服务过滤/清空/导出并触发微批量推送', () => {
    const flushed: Array<number> = []
    const buf = new McpLogBuffer(
      (batch) => {
        flushed.push(batch.length)
      },
      3,
      0,
    )

    buf.append({
      serverId: 's1',
      serverName: 'srv-a',
      level: 'info',
      source: 'lifecycle',
      message: 'first',
    })
    buf.append({
      serverId: 's2',
      serverName: 'srv-b',
      level: 'warn',
      source: 'stderr',
      message: 'second',
    })
    buf.append({
      serverId: 's1',
      serverName: 'srv-a',
      level: 'info',
      source: 'rpc',
      message: 'third',
      durationMs: 42,
    })
    buf.append({
      serverId: 's2',
      serverName: 'srv-b',
      level: 'error',
      source: 'protocol',
      message: 'fourth',
      detail: 'Bearer secret-token-xyz',
    })

    expect(flushed).toEqual([1, 1, 1, 1])
    const all = buf.list()
    expect(all).toHaveLength(3)
    expect(all.map((e) => e.message)).toEqual(['second', 'third', 'fourth'])
    expect(all[2].detail).toBe('Bearer ••••••••')

    const textOut = buf.export('text', 's1')
    expect(textOut).toContain('[srv-a] [rpc] third (42ms)')
    expect(textOut).not.toContain('fourth')

    const jsonlOut = buf.export('jsonl', 's2').split('\n')
    expect(jsonlOut).toHaveLength(2)
    expect(JSON.parse(jsonlOut[1]).message).toBe('fourth')

    const removed = buf.clear('s2')
    expect(removed).toBe(2)
    expect(buf.list().map((e) => e.serverId)).toEqual(['s1'])
    buf.dispose()
  })

  it('在节流窗口内合并多条日志为单次推送事件', async () => {
    vi.useFakeTimers()
    try {
      const batches: number[] = []
      const buf = new McpLogBuffer((entries) => batches.push(entries.length), 100, 80)

      buf.append({
        serverId: 's1',
        serverName: 'srv-a',
        level: 'info',
        source: 'stderr',
        message: 'line 1',
      })
      buf.append({
        serverId: 's1',
        serverName: 'srv-a',
        level: 'info',
        source: 'stderr',
        message: 'line 2',
      })
      expect(batches).toEqual([])

      vi.advanceTimersByTime(85)
      expect(batches).toEqual([2])
      buf.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
