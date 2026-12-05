import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ToolExecutionCard from '../ToolExecutionCard.vue'
import type { ToolCallItem } from '@/interface/chat'

describe('ToolExecutionCard', () => {
  it('renders nothing when toolCalls is empty', () => {
    const wrapper = mount(ToolExecutionCard, {
      props: {
        toolCalls: [],
      },
    })
    expect(wrapper.find('.tool-execution-container').exists()).toBe(false)
  })

  it('aggregates multiple same-type web searches into one capsule and reveals query timeline on click', async () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_ws_1',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'Node.js PostgreSQL 高并发性能瓶颈' },
        result: { output: [{ title: 'Node PG Tuning' }] },
        durationMs: 285,
      },
      {
        id: 'call_ws_2',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'PostgreSQL 连接池最佳实践' },
        result: { output: [{ title: 'PgBouncer Guide' }] },
        durationMs: 248,
      },
      {
        id: 'call_ws_3',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'Node.js event loop lag 排查' },
        result: { output: [{ title: 'Event Loop Guide' }] },
        durationMs: 269,
      },
      {
        id: 'call_ws_4',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'pg_stat_statements 慢查询分析' },
        result: { output: [{ title: 'Slow Query Guide' }] },
        durationMs: 248,
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    // 一级：仅渲染一枚聚合胶囊，不平铺 4 张卡片
    expect(wrapper.findAll('.tool-group-panel')).toHaveLength(1)
    expect(wrapper.find('.tool-group-label').text()).toBe('已完成 4 次网络搜索')
    expect(wrapper.find('.tool-group-meta').text()).toBe('1.05s')
    expect(wrapper.find('.tool-timeline').exists()).toBe(false)

    // 二级：点击胶囊展开轻时间轴，每步展示语义关键词而非重复绿徽章
    await wrapper.find('.tool-group-toggle').trigger('click')
    const steps = wrapper.findAll('.tool-step-row')
    expect(steps).toHaveLength(4)
    expect(steps[0]!.text()).toContain('搜索')
    expect(steps[0]!.text()).toContain('Node.js PostgreSQL 高并发性能瓶颈')
    expect(steps[0]!.text()).toContain('285ms')
    expect(wrapper.find('.tool-step-detail').exists()).toBe(false)

    // 三级：点击某一步展开原始参数与输出
    await steps[1]!.trigger('click')
    expect(wrapper.findAll('.tool-step-detail')).toHaveLength(1)
    expect(wrapper.text()).toContain('调用参数')
    expect(wrapper.text()).toContain('PgBouncer Guide')
  })

  it('aggregates mixed tool types into a concise breakdown label', () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_mix_1',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'Vue 3.5' },
        result: { output: 'ok' },
        durationMs: 200,
      },
      {
        id: 'call_mix_2',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'Vite 7' },
        result: { output: 'ok' },
        durationMs: 180,
      },
      {
        id: 'call_mix_3',
        name: 'code_interpreter',
        title: '代码解释器',
        status: 'completed',
        arguments: { language: 'python', code: 'print(42)' },
        result: { rawOutput: '42' },
        durationMs: 90,
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-group-label').text()).toBe('已调用 3 项工具（网络搜索 ×2、代码解释器）')
    expect(wrapper.find('.tool-group-meta').text()).toBe('470ms')
  })

  it('shows live semantic progress while tools are running', () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_run_1',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'first query' },
        result: { output: 'ok' },
        durationMs: 210,
      },
      {
        id: 'call_run_2',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'executing',
        arguments: { query: 'AI最新资讯' },
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-group-panel.running').exists()).toBe(true)
    expect(wrapper.find('.tool-group-label').text()).toBe('正在搜索「AI最新资讯」')
    expect(wrapper.find('.tool-group-meta').text()).toBe('2/2')
  })

  it('expands detail directly on first click for a single completed tool', async () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_single_1',
        name: 'calculator',
        status: 'completed',
        arguments: { expression: '12 * 8' },
        result: { result: 96 },
        durationMs: 42,
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-group-label').text()).toBe('已计算「12 * 8」')
    expect(wrapper.find('.tool-group-meta').text()).toBe('42ms')
    expect(wrapper.find('.tool-step-detail').exists()).toBe(false)

    await wrapper.find('.tool-group-toggle').trigger('click')

    expect(wrapper.find('.tool-step-detail').exists()).toBe(true)
    expect(wrapper.text()).toContain('调用参数')
    expect(wrapper.text()).toContain('12 * 8')
    expect(wrapper.text()).toContain('执行输出')
    expect(wrapper.text()).toContain('96')
  })

  it('highlights failed state on capsule and shows error message on expand', async () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_fail_1',
        name: 'weather',
        status: 'failed',
        arguments: { city: 'Mars' },
        result: { error: 'City not found' },
        durationMs: 85,
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-group-panel.has-issue').exists()).toBe(true)
    expect(wrapper.find('.tool-group-label').text()).toContain('天气查询失败')
    expect(wrapper.find('.tool-group-meta').text()).toBe('85ms')

    await wrapper.find('.tool-group-toggle').trigger('click')
    expect(wrapper.text()).toContain('City not found')
  })

  it('keeps pending_approval tool pinned and expanded separately from regular tool capsule', () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_ws_done',
        name: 'web_search_v2',
        title: '网络搜索',
        status: 'completed',
        arguments: { query: 'test' },
        result: { output: 'ok' },
        durationMs: 120,
      },
      {
        id: 'call_danger_1',
        name: 'code_interpreter',
        status: 'pending_approval',
        arguments: { language: 'python', code: 'import os; os.system("whoami")' },
        approvalId: 'app_test_123',
        riskLevel: 'high',
        riskReason: '检测到底层系统操作指令，必须授权后执行',
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-card.is-pending-approval').exists()).toBe(true)
    expect(wrapper.find('.badge-approval').exists()).toBe(true)
    expect(wrapper.find('.tool-card-body').exists()).toBe(true)
    expect(wrapper.text()).toContain('待审批确认')
    expect(wrapper.text()).toContain('高危操作授权确认')
    expect(wrapper.text()).toContain('HIGH RISK')
    expect(wrapper.text()).toContain('放行执行')
    expect(wrapper.text()).toContain('终止调用')

    // 常规工具仍独立收拢于聚合胶囊中
    expect(wrapper.find('.tool-group-label').text()).toBe('已搜索「test」')
  })

  it('renders rejected state correctly', async () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_danger_rej',
        name: 'code_interpreter',
        status: 'rejected',
        arguments: { language: 'python', code: 'del c:' },
        error: '操作者已终止执行此高危操作',
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-group-panel.has-issue').exists()).toBe(true)
    expect(wrapper.find('.tool-group-label').text()).toContain('已终止')

    await wrapper.find('.tool-group-toggle').trigger('click')
    expect(wrapper.text()).toContain('已被就地终止')
  })

  it('renders code_interpreter code argument as formatted multiline code block without escaped newlines', async () => {
    const codeSnippet = 'const a = 1;\nconst b = 2;\nconsole.log(a + b);'
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_code_1',
        name: 'code_interpreter',
        title: '代码解释器',
        status: 'completed',
        args: {
          language: 'javascript',
          code: codeSnippet,
        },
        result: {
          status: 'success',
          rawOutput: '3\n',
        },
        durationMs: 75,
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-group-label').text()).toBe('已运行代码「JAVASCRIPT · 3 行」')

    await wrapper.find('.tool-group-toggle').trigger('click')

    expect(wrapper.find('.code-arg-card').exists()).toBe(true)
    expect(wrapper.find('.code-arg-lang').text()).toBe('JAVASCRIPT')
    const codeText = wrapper.find('.code-arg-pre code').text()
    expect(codeText).toBe(codeSnippet)
    expect(codeText).not.toContain('\\n')
  })

  it('summarizes spreadsheet inspection, cross-table query, and PPT generation cleanly', async () => {
    const toolCalls: ToolCallItem[] = [
      {
        id: 'call_s1',
        name: 'inspect_spreadsheets',
        status: 'completed',
        arguments: {},
        result: { output: { fileCount: 3 } },
        durationMs: 45,
      },
      {
        id: 'call_s2',
        name: 'query_spreadsheets',
        status: 'completed',
        arguments: {
          source: { fileName: 'Q3区域销售.xlsx' },
          join: { fileName: '区域预算目标.xlsx' },
        },
        result: { output: { rows: [] } },
        durationMs: 65,
      },
      {
        id: 'call_s3',
        name: 'generate_presentation',
        status: 'completed',
        arguments: {
          mode: 'create',
          spec: { title: 'Q3 经营复盘', slides: [{}, {}, {}] },
        },
        result: { output: { presentation: { presentationId: 'ppt_1' } } },
        durationMs: 420,
      },
    ]

    const wrapper = mount(ToolExecutionCard, {
      props: { toolCalls },
    })

    expect(wrapper.find('.tool-group-label').text()).toContain('已调用 3 项工具')
    await wrapper.find('.tool-group-toggle').trigger('click')

    const steps = wrapper.findAll('.tool-step-row')
    expect(steps[0]!.text()).toContain('探查表格')
    expect(steps[0]!.text()).toContain('全部上传表格')
    expect(steps[1]!.text()).toContain('聚合分析')
    expect(steps[1]!.text()).toContain('Q3区域销售.xlsx ⋈ 区域预算目标.xlsx')
    expect(steps[2]!.text()).toContain('生成演示稿')
    expect(steps[2]!.text()).toContain('Q3 经营复盘 · 3 页')
  })

  it('renders nothing in onlyPendingApprovals mode when all tools are regular', () => {
    const wrapper = mount(ToolExecutionCard, {
      props: {
        onlyPendingApprovals: true,
        toolCalls: [
          {
            id: 'call_calc_only',
            name: 'calculator',
            status: 'completed',
            arguments: { expression: '6*7' },
            result: { result: 42 },
            durationMs: 1,
          },
        ],
      },
    })

    expect(wrapper.find('.tool-execution-container').exists()).toBe(false)
    expect(wrapper.find('.tool-group-panel').exists()).toBe(false)
  })

  it('keeps pending_approval card visible in onlyPendingApprovals mode while hiding regular capsule', () => {
    const wrapper = mount(ToolExecutionCard, {
      props: {
        onlyPendingApprovals: true,
        toolCalls: [
          {
            id: 'call_regular',
            name: 'calculator',
            status: 'completed',
            arguments: { expression: '6*7' },
            durationMs: 1,
          },
          {
            id: 'call_approval',
            name: 'code_interpreter',
            status: 'pending_approval',
            approvalId: 'app_only_1',
            arguments: { language: 'python', code: 'print(1)' },
            riskLevel: 'high',
          },
        ],
      },
    })

    expect(wrapper.find('.tool-card.is-pending-approval').exists()).toBe(true)
    expect(wrapper.find('.tool-group-panel').exists()).toBe(false)
  })

  it('renders embedded timeline without outer capsule when embedded is true', async () => {
    const wrapper = mount(ToolExecutionCard, {
      props: {
        embedded: true,
        toolCalls: [
          {
            id: 'call_emb_1',
            name: 'calculator',
            status: 'completed',
            arguments: { expression: '6*7' },
            result: { result: 42 },
            durationMs: 1,
          },
        ],
      },
    })

    expect(wrapper.find('.tool-execution-container.is-embedded').exists()).toBe(true)
    expect(wrapper.find('.tool-group-panel').exists()).toBe(false)
    expect(wrapper.find('.tool-timeline.is-embedded').exists()).toBe(true)
    expect(wrapper.find('.tool-step-row').text()).toContain('6*7')

    await wrapper.find('.tool-step-row').trigger('click')
    expect(wrapper.find('.tool-step-detail').exists()).toBe(true)
    expect(wrapper.text()).toContain('42')
  })
})
