import { describe, expect, it } from 'vitest'
import type { ToolCallItem } from '@/interface/chat'
import {
  formatToolDuration,
  getToolArgSummary,
  partitionToolCalls,
  summarizeRegularToolCalls,
} from '../toolCallSummary'

describe('toolCallSummary', () => {
  it('separates pending_approval tools from regular tools cleanly', () => {
    const tools: ToolCallItem[] = [
      { id: 't1', name: 'calculator', status: 'completed', arguments: { expression: '6*7' } },
      { id: 't2', name: 'code_interpreter', status: 'pending_approval', approvalId: 'app_1' },
      { id: 't3', name: 'web_search_v2', status: 'executing', arguments: { query: 'Vue 3' } },
    ]

    const { pendingApprovalTools, regularTools } = partitionToolCalls(tools)
    expect(pendingApprovalTools.map((t) => t.id)).toEqual(['t2'])
    expect(regularTools.map((t) => t.id)).toEqual(['t1', 't3'])
  })

  it('summarizes single completed calculator and code_interpreter calls', () => {
    const calcSummary = summarizeRegularToolCalls([
      {
        id: 'c1',
        name: 'calculator',
        status: 'completed',
        arguments: { expression: '6*7' },
        durationMs: 1,
      },
    ])
    expect(calcSummary).toMatchObject({
      count: 1,
      label: '已计算「6*7」',
      durationText: '1ms',
      isRunning: false,
      hasIssue: false,
      primaryToolName: 'calculator',
    })

    const codeSummary = summarizeRegularToolCalls([
      {
        id: 'c2',
        name: 'code_interpreter',
        status: 'completed',
        arguments: { language: 'python', code: 'print(6*7)' },
        durationMs: 32,
      },
    ])
    expect(codeSummary).toMatchObject({
      count: 1,
      label: '已运行代码「PYTHON · 1 行」',
      durationText: '32ms',
      primaryToolName: 'code_interpreter',
    })
  })

  it('summarizes mixed and running multi-tool batches with progress and issues', () => {
    const running = summarizeRegularToolCalls([
      { id: 'r1', name: 'web_search_v2', status: 'completed', arguments: { query: 'A' }, durationMs: 120 },
      { id: 'r2', name: 'web_search_v2', status: 'executing', arguments: { query: 'B' } },
    ])
    expect(running.isRunning).toBe(true)
    expect(running.label).toBe('正在搜索「B」')
    expect(running.progressText).toBe('2/2')

    const failedMixed = summarizeRegularToolCalls([
      { id: 'm1', name: 'calculator', status: 'completed', arguments: { expression: '1+1' }, durationMs: 5 },
      { id: 'm2', name: 'weather', status: 'failed', arguments: { city: 'Mars' }, durationMs: 100 },
    ])
    expect(failedMixed.hasIssue).toBe(true)
    expect(failedMixed.issueCount).toBe(1)
    expect(failedMixed.label).toBe('已调用 2 项工具（1 项异常）')
    expect(failedMixed.durationText).toBe('105ms')
  })

  it('formats durations and arg summaries accurately', () => {
    expect(formatToolDuration(32)).toBe('32ms')
    expect(formatToolDuration(1050)).toBe('1.05s')
    expect(formatToolDuration(12400)).toBe('12.4s')
    expect(
      getToolArgSummary({
        id: 'u1',
        name: 'url_fetcher',
        status: 'completed',
        arguments: { url: 'https://www.example.com/docs/intro' },
      }),
    ).toBe('example.com/docs/intro')
  })
})
