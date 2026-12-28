import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '../agentTask'
import { useAuthStore } from '../auth'
import { useDiffReviewStore } from '../diffReview'
import { useWorkbenchLayoutStore } from '../workbenchLayout'
import { useWorkspaceStore } from '../workspace'

describe('useAgentTaskStore', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('正确消费 Runtime 流式事件并同步积分快照与审批态', () => {
    const authStore = useAuthStore()
    authStore.user = {
      id: 'u-1',
      username: 'dev',
      credits: { total: 100, consumed: 0, remaining: 100, reserved: 0 },
    }
    const agentStore = useAgentTaskStore()
    const sid = agentStore.activeSessionId

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 't1',
      userMessage: {
        id: 'm-user',
        turnId: 't1',
        role: 'user',
        content: '检查代码',
        timestamp: Date.now(),
      },
      assistantMessageId: 'm-ai',
    })

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:reasoning-delta',
      sessionId: sid,
      messageId: 'm-ai',
      delta: '先检索入口文件',
    })

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:approval-required',
      sessionId: sid,
      messageId: 'm-ai',
      step: {
        id: 'call_1',
        name: 'run_command',
        title: '执行终端命令',
        status: 'pending_approval',
        args: { command: 'npm test' },
        approvalId: 'apr_123',
        riskLevel: 'medium',
      },
    })

    expect(agentStore.runStatus).toBe('awaiting_approval')
    expect(agentStore.pendingApproval?.step.approvalId).toBe('apr_123')

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:credits-updated',
      creditsSnapshot: { total: 100, consumed: 10, remaining: 90, reserved: 0 },
    })
    expect(authStore.credits.remaining).toBe(90)

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:answer-delta',
      sessionId: sid,
      messageId: 'm-ai',
      delta: '已完成检查',
    })

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-finished',
      sessionId: sid,
      messageId: 'm-ai',
      status: 'done',
      usage: { promptTokens: 50, completionTokens: 20, totalTokens: 70 },
    })

    expect(agentStore.runStatus).toBe('idle')
    expect(agentStore.messages[1]?.content).toBe('已完成检查')
    expect(agentStore.messages[1]?.reasoningStatus).toBe('done')
  })

  it('正确推导上下文占比、任务步骤矩阵与跨项目置顶会话分组', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const agentStore = useAgentTaskStore()
    agentStore.hydratePreviewSession()

    expect(authStore.credits.remaining).toBe(2450)
    expect(agentStore.contextUsagePercent).toBeGreaterThan(0)
    expect(agentStore.contextBreakdown.instructionsTokens).toBeGreaterThan(0)
    expect(agentStore.contextBreakdown.conversationTokens).toBeGreaterThan(0)
    expect(
      agentStore.contextBreakdown.totalUsedTokens + agentStore.contextBreakdown.freeTokens,
    ).toBe(agentStore.contextBreakdown.maxTokens)
    expect(agentStore.latestTurnTelemetry.totalTokens).toBe(1600)
    expect(agentStore.latestTurnTelemetry.credits).toBe(4)

    expect(agentStore.activeTaskSteps.total).toBe(3)
    expect(agentStore.activeTaskSteps.completed).toBe(2)
    expect(agentStore.activeTaskSteps.percent).toBe(67)

    expect(agentStore.pinnedSessions).toHaveLength(1)
    expect(agentStore.groupedSessionsByProject).toHaveLength(2)

    await agentStore.togglePinSession(agentStore.sessions[0])
    expect(agentStore.pinnedSessions).toHaveLength(0)

    agentStore.mode = 'plan'
    expect(agentStore.mode).toBe('plan')
  })

  it('双模型编排开启时自动按 Plan/Agent 模式路由规划与执行模型，并支持批准蓝图自愈与会话压缩', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const layoutStore = useWorkbenchLayoutStore()
    const agentStore = useAgentTaskStore()
    agentStore.hydratePreviewSession()

    layoutStore.updateDualModelConfig({
      enabled: true,
      plannerModelId: 'deepseek/deepseek-r1',
      executorModelId: 'z-ai/glm-5.4',
    })

    agentStore.mode = 'plan'
    expect(agentStore.effectiveModelId).toBe('deepseek/deepseek-r1')

    agentStore.mode = 'agent'
    expect(agentStore.effectiveModelId).toBe('z-ai/glm-5.4')

    // 切换至含 proposedPlan 的预览会话 02 并一键批准执行
    await agentStore.selectSession('preview-session-02')
    const planMsg = agentStore.messages.find((m) => Boolean(m.proposedPlan))
    expect(planMsg?.proposedPlan?.status).toBe('pending')

    await agentStore.approveAndExecutePlan(planMsg!.id, 'z-ai/glm-5.4')
    expect(agentStore.mode).toBe('agent')
    expect(planMsg?.proposedPlan?.status).toBe('completed')
    expect(agentStore.latestCommandVerification?.status).toBe('success')
    expect(agentStore.messages.length).toBeGreaterThanOrEqual(4)

    // 触发 /compact 上下文压缩
    const compacted = await agentStore.compactActiveSession()
    expect(compacted).toBe(true)
    expect(agentStore.messages[0]?.compactedDigest).toBe(true)
    expect(agentStore.messages[0]?.content).toContain('会话上下文压缩摘要')
  })

  it('持久化本机执行权限模式（Turbo / 受控审批 / 严格确认）并在重启后自动恢复', () => {
    const store = useAgentTaskStore()
    expect(store.permissionMode).toBe('balanced')

    store.setPermissionMode('turbo')
    expect(store.permissionMode).toBe('turbo')
    expect(store.requireEditApproval).toBe(false)
    expect(store.trustReadonlyCommands).toBe(true)

    setActivePinia(createPinia())
    const restored = useAgentTaskStore()
    expect(restored.permissionMode).toBe('turbo')
    expect(restored.trustReadonlyCommands).toBe(true)

    restored.setPermissionMode('strict')
    expect(restored.requireEditApproval).toBe(true)
    expect(restored.trustReadonlyCommands).toBe(false)
  })

  it('流式消费旁白与多步工具事件时按真实顺序交错构建 segments 并忽略工具前纯空白增量', () => {
    const agentStore = useAgentTaskStore()
    const sid = agentStore.activeSessionId

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 't-seg',
      userMessage: {
        id: 'u-seg',
        turnId: 't-seg',
        role: 'user',
        content: '排查登录流程',
        timestamp: Date.now(),
      },
      assistantMessageId: 'a-seg',
    })

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:answer-delta',
      sessionId: sid,
      messageId: 'a-seg',
      delta: '\n  ',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:answer-delta',
      sessionId: sid,
      messageId: 'a-seg',
      delta: '先检查登录页组件。',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: sid,
      messageId: 'a-seg',
      step: {
        id: 'step_1',
        name: 'read_file',
        title: '读取文件',
        status: 'calling',
        args: { path: 'src/views/Login/LoginView.vue' },
      },
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: sid,
      messageId: 'a-seg',
      step: {
        id: 'step_1',
        name: 'read_file',
        title: '读取文件',
        status: 'success',
        args: { path: 'src/views/Login/LoginView.vue' },
      },
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:answer-delta',
      sessionId: sid,
      messageId: 'a-seg',
      delta: '\n\n已定位问题原因。',
    })

    expect(agentStore.messages[1]?.segments).toEqual([
      { id: 'seg_txt_1', kind: 'text', content: '先检查登录页组件。' },
      { id: 'seg_tools_2', kind: 'tools', stepIds: ['step_1'] },
      { id: 'seg_txt_3', kind: 'text', content: '已定位问题原因。' },
    ])
  })

  it('多轮思考与工具调用交替流式推送时构建独立 reasoning 分段并在切换工具/正文时自动收口', () => {
    const agentStore = useAgentTaskStore()
    const sid = agentStore.activeSessionId

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 't-rseg',
      userMessage: {
        id: 'u-rseg',
        turnId: 't-rseg',
        role: 'user',
        content: '这是什么',
        timestamp: Date.now(),
      },
      assistantMessageId: 'a-rseg',
    })

    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:reasoning-delta',
      sessionId: sid,
      messageId: 'a-rseg',
      delta: '先检索个人记忆',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:reasoning-done',
      sessionId: sid,
      messageId: 'a-rseg',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: sid,
      messageId: 'a-rseg',
      step: { id: 'call_1', name: 'search_memory', title: 'search_memory', status: 'success', args: {} },
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:reasoning-delta',
      sessionId: sid,
      messageId: 'a-rseg',
      delta: '再记录消息摘要',
    })
    // 故意省略 reasoning-done，验证进入工具调用时自动收口前一段思考
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: sid,
      messageId: 'a-rseg',
      step: { id: 'call_2', name: 'add_message', title: 'add_message', status: 'success', args: {} },
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:reasoning-delta',
      sessionId: sid,
      messageId: 'a-rseg',
      delta: '最后组织回复内容',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:answer-delta',
      sessionId: sid,
      messageId: 'a-rseg',
      delta: '这是一只毛绒兔子玩偶。',
    })

    expect(agentStore.messages[1]?.segments).toEqual([
      { id: 'seg_reason_1', kind: 'reasoning', content: '先检索个人记忆', status: 'done' },
      { id: 'seg_tools_2', kind: 'tools', stepIds: ['call_1'] },
      { id: 'seg_reason_3', kind: 'reasoning', content: '再记录消息摘要', status: 'done' },
      { id: 'seg_tools_4', kind: 'tools', stepIds: ['call_2'] },
      { id: 'seg_reason_5', kind: 'reasoning', content: '最后组织回复内容', status: 'done' },
      { id: 'seg_txt_6', kind: 'text', content: '这是一只毛绒兔子玩偶。' },
    ])
  })

  it('支持多会话后台并发收流、切新会话不中断原任务、子代理实时快照与完成后未读角标', () => {
    const agentStore = useAgentTaskStore()
    const sessA = agentStore.activeSessionId

    // 会话 A 开始运行
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sessA,
      turnId: 't-a',
      userMessage: {
        id: 'u-a',
        turnId: 't-a',
        role: 'user',
        content: '后台重构模块 A',
        timestamp: Date.now(),
      },
      assistantMessageId: 'a-a',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: sessA,
      messageId: 'a-a',
      step: {
        id: 'sub-step-1',
        name: 'delegate_subagent',
        title: '委派子代理',
        source: 'subagent',
        status: 'executing',
        args: { role: '模块调研员', task: '分析依赖', mode: 'research' },
      },
    })

    // 在会话 A 运行期间自由新建并切至会话 B（不被 isRunning 锁死）
    agentStore.createNewSession()
    const sessB = agentStore.activeSessionId
    expect(sessB).not.toBe(sessA)
    expect(agentStore.isRunning).toBe(false)
    expect(agentStore.getSessionBadgeStatus(sessA)).toBe('running')
    expect(agentStore.backgroundRunningCount).toBe(1)

    // 后台会话 A 持续接收子代理快照更新与流式正文，最后完成并产生未读角标
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:subagent-updated',
      sessionId: sessA,
      messageId: 'a-a',
      stepId: 'sub-step-1',
      subagent: {
        subagentId: 'sub_x',
        role: '模块调研员',
        task: '分析依赖',
        mode: 'research',
        status: 'running',
        currentStep: 2,
        maxSteps: 8,
        childSteps: [],
      },
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:answer-delta',
      sessionId: sessA,
      messageId: 'a-a',
      delta: '后台任务 A 已产出结果',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-finished',
      sessionId: sessA,
      messageId: 'a-a',
      status: 'done',
    })

    expect(agentStore.getSessionBadgeStatus(sessA)).toBe('unread')
    expect(agentStore.messages).toHaveLength(0)

    // 切回会话 A，热消息完整保留且未读角标自动清零
    agentStore.activeSessionId = sessA
    expect(agentStore.messages[1]?.content).toBe('后台任务 A 已产出结果')
    expect(agentStore.messages[1]?.toolSteps?.[0]?.subagent?.currentStep).toBe(2)
  })

  it('支持视觉能力门控推导、一键切换推荐视觉模型（含双模型模式）以及 BYOK 放行', () => {
    const layoutStore = useWorkbenchLayoutStore()
    const agentStore = useAgentTaskStore()

    agentStore.models = [
      {
        id: 'm1',
        modelId: 'deepseek/deepseek-r1',
        modelName: 'DeepSeek R1',
        supportsVision: false,
        isActive: true,
      },
      {
        id: 'm2',
        modelId: 'anthropic/claude-sonnet-4',
        modelName: 'Claude Sonnet 4',
        supportsVision: true,
        isActive: true,
      },
    ]
    agentStore.selectedModelId = 'deepseek/deepseek-r1'

    expect(agentStore.activeModelSupportsVision).toBe(false)
    expect(agentStore.recommendedVisionModel?.modelId).toBe('anthropic/claude-sonnet-4')

    const switched = agentStore.switchToRecommendedVisionModel()
    expect(switched?.modelId).toBe('anthropic/claude-sonnet-4')
    expect(agentStore.activeModelSupportsVision).toBe(true)

    // 双模型开启时按当前模式路由切换规划模型
    layoutStore.updateDualModelConfig({
      enabled: true,
      plannerModelId: 'deepseek/deepseek-r1',
      executorModelId: 'anthropic/claude-sonnet-4',
    })
    agentStore.mode = 'plan'
    expect(agentStore.activeModelSupportsVision).toBe(false)
    agentStore.switchToRecommendedVisionModel()
    expect(layoutStore.dualModelConfig.plannerModelId).toBe('anthropic/claude-sonnet-4')
    expect(agentStore.activeModelSupportsVision).toBe(true)

    // BYOK 启用时放行透传
    layoutStore.updateByokConfig({
      enabled: true,
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      modelId: 'my-custom-vlm',
    })
    expect(agentStore.activeModelSupportsVision).toBe(true)

    // 同时存在 GLM 5.4 与旧版 GLM-4V 时应优先推荐 GLM 5.4
    layoutStore.updateByokConfig({ enabled: false })
    agentStore.models = [
      {
        id: 'm-text',
        modelId: 'qiniu/conatus-free',
        modelName: 'Conatus Free',
        supportsVision: false,
        isActive: true,
      },
      {
        id: 'm-glm54',
        modelId: 'z-ai/glm-5.4',
        modelName: 'GLM 5.4',
        supportsVision: true,
        isActive: true,
      },
      {
        id: 'm-glm4v',
        modelId: 'glm-4v-flash',
        modelName: 'GLM-4V-Flash',
        supportsVision: true,
        isActive: true,
      },
    ]
    agentStore.selectedModelId = 'qiniu/conatus-free'
    expect(agentStore.recommendedVisionModel?.modelId).toBe('z-ai/glm-5.4')
  })

  it('未打开任何项目或切换为不关联项目时，应直接放行发送消息并按 standalone 桶管理会话', async () => {
    const authStore = useAuthStore()
    const workspaceStore = useWorkspaceStore()
    const agentStore = useAgentTaskStore()

    authStore.token = 'jwt-demo-token'
    agentStore.models = [
      {
        id: 'm1',
        modelId: 'glm-4v-flash',
        modelName: 'GLM-4V-Flash',
        supportsVision: true,
        isActive: true,
      },
    ]
    agentStore.selectedModelId = 'glm-4v-flash'

    const invokeSpy = vi
      .spyOn(runtimeBridge, 'invoke')
      .mockResolvedValue({ started: true })

    // 1) 未打开任何工作区时直接发送消息
    expect(workspaceStore.workspaceRoot).toBe('')
    expect(agentStore.isActiveSessionStandalone).toBe(true)
    await agentStore.startTask('不打开项目也能直接聊天吗？')

    expect(invokeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'agent:start-run',
        standalone: true,
        sessionWorkspaceRoot: '',
        executionWorkspaceRoot: undefined,
        prompt: '不打开项目也能直接聊天吗？',
      }),
    )
    expect(agentStore.standaloneSessions).toHaveLength(1)
    expect(agentStore.groupedSessionsByProject).toHaveLength(0)

    // 2) 即使后台打开了其他项目，删除该独立会话时仍向 Runtime 准确传入空 workspaceRoot
    const freeSessionId = agentStore.standaloneSessions[0]!.id
    workspaceStore.workspaceRoot = 'D:/demo/existing-repo'
    invokeSpy.mockClear()
    vi.spyOn(runtimeBridge, 'isElectronRuntimeAvailable').mockReturnValue(false)
    await agentStore.deleteSession(freeSessionId, '')
    expect(invokeSpy).toHaveBeenCalledWith({
      type: 'agent:delete-session',
      sessionId: freeSessionId,
      workspaceRoot: '',
    })

    invokeSpy.mockRestore()
  })

  it('带图消息撤回返回完整 restoredImages，编辑重发按 keptImageIds 精准过滤原图附件', async () => {
    const authStore = useAuthStore()
    const agentStore = useAgentTaskStore()
    const pngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const pngUrl = `data:image/png;base64,${pngB64}`

    authStore.token = 'jwt-test-token'
    agentStore.models = [
      {
        id: 'm-vis',
        modelId: 'deepseek/deepseek-v4.1-flash-1214',
        modelName: 'DeepSeek V4.1 Flash 1214',
        supportsVision: true,
        isActive: true,
      },
    ]
    agentStore.selectedModelId = 'deepseek/deepseek-v4.1-flash-1214'

    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke').mockImplementation(async (payload) => {
      if (payload.type === 'agent:rewind-session') {
        return { messages: [], removedCount: 2 }
      }
      if (payload.type === 'agent:start-run') {
        return { started: true }
      }
      return null
    })

    const sid = agentStore.activeSessionId
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 't-rw-img',
      userMessage: {
        id: 'u-rw-img',
        turnId: 't-rw-img',
        role: 'user',
        content: '这是什么',
        timestamp: Date.now(),
        status: 'done',
        images: [
          {
            id: 'img_1',
            name: 'rabbit.png',
            mimeType: 'image/png',
            sizeBytes: 68,
            width: 437,
            height: 436,
            attachmentFileName: 'img_1.png',
            source: 'drop',
            previewDataUrl: pngUrl,
          },
          {
            id: 'img_2',
            name: 'coffee.png',
            mimeType: 'image/png',
            sizeBytes: 68,
            width: 300,
            height: 300,
            attachmentFileName: 'img_2.png',
            source: 'drop',
            previewDataUrl: pngUrl,
          },
        ],
      },
      assistantMessageId: 'a-rw-img',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-finished',
      sessionId: sid,
      messageId: 'a-rw-img',
      status: 'done',
    })

    // 撤回场景应完整返回 2 张 DraftImageAttachment
    const rewindRes = await agentStore.rewindToMessage('u-rw-img', { revertFiles: false })
    expect(rewindRes?.restoredImages).toHaveLength(2)
    expect(rewindRes?.restoredImages[0]).toMatchObject({
      id: 'img_1',
      name: 'rabbit.png',
      dataBase64: pngB64,
      previewDataUrl: pngUrl,
    })
    expect(rewindRes?.localOnlyFallback).toBe(false)

    // 当磁盘快照因落盘失败缺失目标报错消息时，应降级本地视图撤回并清除错误态
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 't-err-unsaved',
      userMessage: {
        id: 'u-err-unsaved',
        turnId: 't-err-unsaved',
        role: 'user',
        content: '到底是什么',
        timestamp: Date.now(),
        status: 'done',
      },
      assistantMessageId: 'a-err-unsaved',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-finished',
      sessionId: sid,
      messageId: 'a-err-unsaved',
      status: 'error',
      error: '当前模型 "Conatus Free" 不支持图像视觉输入',
    })
    invokeSpy.mockImplementationOnce(async () => {
      throw new Error('目标消息不存在，无法撤回')
    })
    const fallbackRes = await agentStore.rewindToMessage('u-err-unsaved', {
      revertFiles: false,
    })
    expect(fallbackRes?.localOnlyFallback).toBe(true)
    expect(fallbackRes?.targetMessage.content).toBe('到底是什么')
    expect(agentStore.messages.some((m) => m.id === 'u-err-unsaved')).toBe(false)
    expect(agentStore.lastError).toBe('')

    // 重新塞入消息后测试编辑过滤 keptImageIds=['img_2']
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 't-edit-img',
      userMessage: rewindRes!.targetMessage,
      assistantMessageId: 'a-edit-img',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-finished',
      sessionId: sid,
      messageId: 'a-edit-img',
      status: 'done',
    })

    invokeSpy.mockClear()
    await agentStore.editMessageAndResend('u-rw-img', '只看第二张图', {
      revertFiles: false,
      keptImageIds: ['img_2'],
    })

    expect(invokeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'agent:start-run',
        prompt: '只看第二张图',
        images: [
          expect.objectContaining({
            id: 'img_2',
            name: 'coffee.png',
            dataBase64: pngB64,
          }),
        ],
      }),
    )

    invokeSpy.mockRestore()
  })

  it('selectSession 自动批量水合磁盘 Checkpoint，acceptFileDiff 后撤回首条消息按 LIFO 回滚两轮', async () => {
    const prevApi = window.erjCodeAPI
    Object.defineProperty(window, 'erjCodeAPI', {
      configurable: true,
      value: { requestRuntimePort: vi.fn() },
    })
    const availSpy = vi
      .spyOn(runtimeBridge, 'isElectronRuntimeAvailable')
      .mockReturnValue(true)

    const revertOrder: string[] = []
    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke').mockImplementation(async (payload) => {
      if (payload.type === 'agent:load-session') {
        return {
          id: 'sess-hydrate-1',
          title: '多轮重构',
          workspaceRoot: '/repo-h',
          updatedAt: Date.now(),
          messageCount: 4,
          messages: [
            { id: 'u-1', turnId: 'turn_1', role: 'user', content: '第一轮', timestamp: 1, status: 'done' },
            { id: 'a-1', turnId: 'turn_1', role: 'assistant', content: '已改 v1', timestamp: 2, status: 'done' },
            { id: 'u-2', turnId: 'turn_2', role: 'user', content: '第二轮', timestamp: 3, status: 'done' },
            { id: 'a-2', turnId: 'turn_2', role: 'assistant', content: '已改 v2', timestamp: 4, status: 'done' },
          ],
        }
      }
      if (payload.type === 'workspace:set-root') return { workspaceRoot: payload.rootPath }
      if (payload.type === 'workspace:list-tree') return []
      if (payload.type === 'workspace:list-files') return []
      if (payload.type === 'workspace:git-status') {
        return { isGitRepo: false, branch: '', dirtyCount: 0, fileStatuses: {} }
      }
      if (payload.type === 'workspace:git-branches') {
        return { isGitRepo: false, current: '', branches: [] }
      }
      if (payload.type === 'workspace:git-worktree-list') return []
      if (payload.type === 'checkpoint:get-turn-diffs') {
        return {
          diffs: [
            {
              turnId: 'turn_1',
              filePath: '/repo-h/src/a.ts',
              relativePath: 'src/a.ts',
              existedBefore: true,
              beforeContent: 'v0',
              afterContent: 'v1',
              additions: 1,
              deletions: 1,
              patch: '',
              updatedAt: 2,
            },
            {
              turnId: 'turn_2',
              filePath: '/repo-h/src/a.ts',
              relativePath: 'src/a.ts',
              existedBefore: true,
              beforeContent: 'v1',
              afterContent: 'v2',
              additions: 1,
              deletions: 1,
              patch: '',
              updatedAt: 4,
            },
          ],
        }
      }
      if (payload.type === 'checkpoint:revert-turn') {
        revertOrder.push(payload.turnId)
        return { reverted: ['src/a.ts'] }
      }
      if (payload.type === 'agent:rewind-session') {
        return { messages: [], removedCount: 4 }
      }
      return {}
    })

    const agentStore = useAgentTaskStore()
    const diffStore = useDiffReviewStore()
    await agentStore.selectSession('sess-hydrate-1', '/repo-h')

    expect(invokeSpy).toHaveBeenCalledWith({
      type: 'checkpoint:get-turn-diffs',
      turnIds: ['turn_1', 'turn_2'],
    })
    expect(diffStore.checkpoints.map((c) => c.turnId)).toEqual(['turn_2', 'turn_1'])

    diffStore.acceptFileDiff('src/a.ts')
    expect(diffStore.changedFiles).toHaveLength(0)

    const preview = agentStore.getRewindPreview('u-1')
    expect(preview?.affectedTurnIds).toEqual(['turn_2', 'turn_1'])
    expect(preview?.affectedFiles).toEqual(['src/a.ts'])

    await agentStore.rewindToMessage('u-1', { revertFiles: true })
    expect(revertOrder).toEqual(['turn_2', 'turn_1'])
    expect(diffStore.checkpoints).toHaveLength(0)

    availSpy.mockRestore()
    invokeSpy.mockRestore()
    Object.defineProperty(window, 'erjCodeAPI', {
      configurable: true,
      value: prevApi,
    })
  })

  it('UtilityProcess 重连对账时自动收敛已消亡的 running/awaiting_approval 会话与流式气泡', async () => {
    const availSpy = vi
      .spyOn(runtimeBridge, 'isElectronRuntimeAvailable')
      .mockReturnValue(true)
    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke').mockImplementation(async (payload) => {
      if (payload.type === 'agent:list-active-runs') return []
      if (payload.type === 'checkpoint:get-turn-diffs') return { diffs: [] }
      return {}
    })

    const agentStore = useAgentTaskStore()
    const sid = agentStore.activeSessionId
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 'turn_crash_1',
      userMessage: {
        id: 'u-crash',
        turnId: 'turn_crash_1',
        role: 'user',
        content: '执行长任务',
        timestamp: 1,
        status: 'done',
      },
      assistantMessageId: 'a-crash',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:reasoning-delta',
      sessionId: sid,
      messageId: 'a-crash',
      delta: '分析中',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:answer-delta',
      sessionId: sid,
      messageId: 'a-crash',
      delta: '已完成一半',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: sid,
      messageId: 'a-crash',
      step: {
        id: 'step-hang',
        name: 'run_command',
        title: '运行命令',
        status: 'executing',
        args: { command: 'npm test' },
      },
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:approval-required',
      sessionId: sid,
      messageId: 'a-crash',
      step: {
        id: 'step-hang',
        name: 'run_command',
        title: '运行命令',
        status: 'pending_approval',
        args: { command: 'npm test' },
        approvalId: 'appr-1',
      },
    })

    await agentStore.syncActiveRunsFromRuntime({
      interruptReason: '本地 Runtime 进程异常重启，当前执行已中断，请重试',
    })

    expect(agentStore.runStatus).toBe('idle')
    expect(agentStore.pendingApproval).toBeNull()
    expect(agentStore.lastError).toContain('异常重启')
    const assistantMsg = agentStore.messages.find((m) => m.id === 'a-crash')
    expect(assistantMsg?.status).toBe('error')
    expect(assistantMsg?.content).toBe('已完成一半')
    expect(assistantMsg?.reasoningStatus).toBe('stopped')
    expect(assistantMsg?.toolSteps?.[0]?.status).toBe('error')

    availSpy.mockRestore()
    invokeSpy.mockRestore()
  })

  it('上下文工程 v2: 多轮对话按最新单步 contextWindowUsage 精准计量防累加通胀，并透传 /compact focus', async () => {
    const authStore = useAuthStore()
    authStore.enterUiPreview()
    const agentStore = useAgentTaskStore()
    const sid = agentStore.activeSessionId

    // 模拟 3 轮对话：每轮都有累计 usage（若旧版求和会虚高到 15000+），但真实单步窗口仅 4200
    agentStore.messages = [
      { id: 'u1', turnId: 't1', role: 'user', content: '第一轮', timestamp: 1, status: 'done' },
      {
        id: 'a1',
        turnId: 't1',
        role: 'assistant',
        content: '第一轮回复',
        usage: { promptTokens: 4000, completionTokens: 500, totalTokens: 4500 },
        contextWindowUsage: { promptTokens: 2000, completionTokens: 200, totalTokens: 2200, cachedPromptTokens: 1200 },
        timestamp: 2,
        status: 'done',
      },
      { id: 'u2', turnId: 't2', role: 'user', content: '第二轮', timestamp: 3, status: 'done' },
      {
        id: 'a2',
        turnId: 't2',
        role: 'assistant',
        content: '第二轮回复',
        usage: { promptTokens: 9000, completionTokens: 800, totalTokens: 9800 },
        contextWindowUsage: { promptTokens: 3800, completionTokens: 400, totalTokens: 4200, cachedPromptTokens: 3040 },
        timestamp: 4,
        status: 'done',
      },
    ]

    expect(agentStore.contextBreakdown.source).toBe('measured')
    // 严格等于最新单步窗口 4200，绝不会把 4500 + 9800 累加
    expect(agentStore.contextBreakdown.totalUsedTokens).toBe(4200)
    expect(agentStore.contextBreakdown.cachedPromptTokens).toBe(3040)
    expect(agentStore.contextBreakdown.cacheHitRate).toBe(80)

    // 流式 step-usage 实时刷新最新窗口占用与缓存命中率
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:step-usage',
      sessionId: sid,
      messageId: 'a2',
      stepIndex: 2,
      usage: { promptTokens: 5000, completionTokens: 300, totalTokens: 5300, cachedPromptTokens: 4500 },
    })
    expect(agentStore.contextBreakdown.totalUsedTokens).toBe(5300)
    expect(agentStore.contextBreakdown.cacheHitRate).toBe(90)

    // 支持带聚焦指令的 /compact <focus>
    const ok = await agentStore.compactActiveSession('保留认证与路由守卫细节')
    expect(ok).toBe(true)
    expect(agentStore.messages[0]?.compactedDigest).toBe(true)
    expect(agentStore.messages[0]?.compactedMeta?.focus).toBe('保留认证与路由守卫细节')
    expect(agentStore.messages[0]?.content).toContain('保留认证与路由守卫细节')
  })

  it('执行引擎 v3: 持久化并透传 reasoningEffort 思考力度，实时归约 agent:tool-output-delta 终端流输出', async () => {
    const authStore = useAuthStore()
    const layoutStore = useWorkbenchLayoutStore()
    const agentStore = useAgentTaskStore()

    authStore.token = 'jwt-v3-token'
    agentStore.models = [
      {
        id: 'm1',
        modelId: 'z-ai/glm-5.4',
        modelName: 'GLM 5.4',
        supportsVision: true,
        isActive: true,
      },
    ]
    agentStore.selectedModelId = 'z-ai/glm-5.4'
    layoutStore.setReasoningEffort('high')
    expect(layoutStore.reasoningEffort).toBe('high')

    const invokeSpy = vi.spyOn(runtimeBridge, 'invoke').mockResolvedValue({ started: true })
    await agentStore.startTask('验证思考力度透传')
    expect(invokeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'agent:start-run',
        reasoningEffort: 'high',
        modelSupportsVision: true,
      }),
    )

    // 切换至纯文本模型时应将 modelSupportsVision=false 透传给 Runtime，防止 browser_screenshot 触发网关 400
    agentStore.models = [
      {
        id: 'm2',
        modelId: 'deepseek-reasoner',
        modelName: 'DeepSeek Reasoner',
        supportsVision: false,
        isActive: true,
      },
    ]
    agentStore.selectedModelId = 'deepseek-reasoner'
    await agentStore.startTask('验证纯文本模型视觉标志透传')
    expect(invokeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'agent:start-run',
        modelId: 'deepseek-reasoner',
        modelSupportsVision: false,
      }),
    )

    const sid = agentStore.activeSessionId
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:run-started',
      sessionId: sid,
      turnId: 't-stream-cmd',
      userMessage: {
        id: 'u-sc',
        turnId: 't-stream-cmd',
        role: 'user',
        content: '运行测试',
        timestamp: 1,
      },
      assistantMessageId: 'a-sc',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-step',
      sessionId: sid,
      messageId: 'a-sc',
      step: {
        id: 'cmd-1',
        name: 'run_command',
        title: '执行终端命令',
        status: 'executing',
        args: { command: 'npm test', background: true },
      },
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-output-delta',
      sessionId: sid,
      messageId: 'a-sc',
      stepId: 'cmd-1',
      chunk: 'RUN vitest...\n',
      backgroundTaskId: 'bg_demo123',
    })
    agentStore.handleRuntimeEvent({
      kind: 'event',
      type: 'agent:tool-output-delta',
      sessionId: sid,
      messageId: 'a-sc',
      stepId: 'cmd-1',
      chunk: 'PASS 10 tests\n',
    })

    const assistantMsg = agentStore.messages.find((m) => m.id === 'a-sc')
    expect(assistantMsg?.toolSteps?.[0]?.outputPreview).toBe('RUN vitest...\nPASS 10 tests\n')
    expect(assistantMsg?.toolSteps?.[0]?.backgroundTaskId).toBe('bg_demo123')

    // P1-2: 持久化脱敏开关与 OS 沙箱模式并透传至 agent:start-run 与 agent:decide-approval
    agentStore.setSecretRedactionEnabled(false)
    agentStore.setSandboxMode('workspace-write')
    agentStore.setSandboxAllowNetwork(false)
    expect(agentStore.secretRedactionEnabled).toBe(false)
    expect(agentStore.sandboxMode).toBe('workspace-write')
    await agentStore.startTask('验证脱敏与沙箱参数透传')
    expect(invokeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'agent:start-run',
        secretRedactionEnabled: false,
        sandboxMode: 'workspace-write',
        sandboxAllowNetwork: false,
      }),
    )

    invokeSpy.mockRestore()
  })
})
