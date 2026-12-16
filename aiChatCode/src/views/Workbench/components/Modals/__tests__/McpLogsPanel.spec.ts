import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEcosystemStore } from '@/stores/ecosystem'
import McpLogsPanel from '../McpLogsPanel.vue'

describe('McpLogsPanel', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('支持按级别、来源与关键词过滤，展开详情与清空日志', async () => {
    const store = useEcosystemStore()
    store.mcpLogs = [
      {
        id: 'l-1',
        timestamp: 1797390000000,
        serverId: 's-1',
        serverName: 'context7',
        level: 'info',
        source: 'lifecycle',
        message: '连接成功（2 工具）',
        durationMs: 120,
      },
      {
        id: 'l-2',
        timestamp: 1797390005000,
        serverId: 's-2',
        serverName: 'memos',
        level: 'error',
        source: 'rpc',
        message: 'callTool search_memory 异常',
        detail: 'HTTP 504 Gateway Timeout',
        durationMs: 30000,
      },
    ]

    const clearSpy = vi.spyOn(store, 'clearMcpLogs').mockImplementation(async () => {
      store.mcpLogs = []
    })

    const wrapper = mount(McpLogsPanel)
    expect(wrapper.findAll('.log-item')).toHaveLength(2)

    // 按 ERROR 级别筛选
    const errorChip = wrapper.findAll('.filter-chip').find((b) => b.text() === 'ERROR')
    await errorChip!.trigger('click')
    const filteredRows = wrapper.findAll('.log-item')
    expect(filteredRows).toHaveLength(1)
    expect(filteredRows[0].text()).toContain('callTool search_memory 异常')

    // 点击日志行展开详情
    await filteredRows[0].trigger('click')
    expect(wrapper.find('.log-detail').text()).toContain('HTTP 504 Gateway Timeout')

    // 清空日志
    const clearBtn = wrapper.findAll('button').find((b) => b.text().includes('清空'))
    await clearBtn!.trigger('click')
    expect(clearSpy).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('暂无匹配的 MCP 运行日志')
  })
})
