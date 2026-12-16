import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEcosystemStore } from '@/stores/ecosystem'
import McpResourcesPromptsPanel from '../McpResourcesPromptsPanel.vue'

describe('McpResourcesPromptsPanel', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('展示 MCP 资源与 URI 模板，支持预览内容、一键引用到对话与 Prompt 参数渲染载入', async () => {
    const store = useEcosystemStore()
    store.mcpServers = [
      {
        config: {
          id: 'srv-db',
          name: 'postgres-ro',
          transport: 'stdio',
          command: 'npx',
          enabled: true,
        },
        status: 'connected',
        capabilities: { tools: true, resources: true, prompts: true, logging: false },
        tools: [],
        resources: [
          {
            serverId: 'srv-db',
            serverName: 'postgres-ro',
            uri: 'pg://public/users',
            name: 'users_schema',
            description: '用户主表结构定义',
            mimeType: 'text/sql',
          },
        ],
        resourceTemplates: [
          {
            serverId: 'srv-db',
            serverName: 'postgres-ro',
            uriTemplate: 'pg://public/{table}',
            name: '按表名读取结构',
            mimeType: 'text/sql',
          },
        ],
        prompts: [
          {
            serverId: 'srv-db',
            serverName: 'postgres-ro',
            name: 'explain_query',
            title: '慢查询剖析',
            description: '分析 SQL 执行计划并给出索引建议',
            arguments: [{ name: 'sql', description: '待分析 SQL', required: true }],
          },
        ],
        stderrTail: [],
      },
    ]

    vi.spyOn(store, 'readMcpResource').mockResolvedValue({
      serverId: 'srv-db',
      serverName: 'postgres-ro',
      uri: 'pg://public/users',
      items: [
        {
          uri: 'pg://public/users',
          mimeType: 'text/sql',
          text: 'CREATE TABLE users (id UUID PRIMARY KEY);',
          isBinary: false,
          byteLength: 41,
        },
      ],
    })

    vi.spyOn(store, 'renderMcpPrompt').mockResolvedValue({
      serverId: 'srv-db',
      serverName: 'postgres-ro',
      name: 'explain_query',
      messages: [{ role: 'user', text: '请分析 SQL: SELECT * FROM users' }],
      combinedText: '请分析 SQL: SELECT * FROM users',
    })

    const wrapper = mount(McpResourcesPromptsPanel)
    expect(wrapper.text()).toContain('users_schema')
    expect(wrapper.text()).toContain('pg://public/{table}')

    // 预览固定资源并点击「引用到对话」
    const previewBtn = wrapper.findAll('button').find((b) => b.text().includes('预览'))
    expect(previewBtn).toBeDefined()
    await previewBtn!.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('CREATE TABLE users')

    const attachBtn = wrapper.findAll('button').find((b) => b.text().includes('引用到对话'))
    await attachBtn!.trigger('click')
    expect(wrapper.emitted('attach-resource')?.[0]?.[0]).toMatchObject({
      kind: 'mcp-resource',
      label: '@mcp:users_schema',
      value: 'srv-db::pg://public/users',
      inlineContent: 'CREATE TABLE users (id UUID PRIMARY KEY);',
    })

    // 切换至 Prompts 并填参渲染载入
    const promptsTab = wrapper.findAll('[role="tab"]').find((b) => b.text().includes('Prompts'))
    await promptsTab!.trigger('click')
    expect(wrapper.text()).toContain('慢查询剖析')

    const formBtn = wrapper.findAll('button').find((b) => b.text().includes('填写参数'))
    await formBtn!.trigger('click')
    await wrapper.find('.param-input').setValue('SELECT * FROM users')

    const applyBtn = wrapper.findAll('button').find((b) => b.text().includes('渲染并载入'))
    await applyBtn!.trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('apply-prompt')?.[0]).toEqual([
      '请分析 SQL: SELECT * FROM users',
      'explain_query',
    ])
  })
})
