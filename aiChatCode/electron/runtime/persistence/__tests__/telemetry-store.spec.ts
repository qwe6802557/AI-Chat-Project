import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TelemetryEventRecord } from '../../../ipc/protocol'
import {
  buildTelemetrySnapshot,
  sanitizeTelemetryError,
  TelemetryStoreService,
} from '../telemetry-store.service'

function makeEvent(overrides: Partial<TelemetryEventRecord> = {}): TelemetryEventRecord {
  return {
    id: overrides.id || 'evt_1',
    timestamp: overrides.timestamp ?? Date.now(),
    sessionId: overrides.sessionId ?? 'sess_1',
    sessionTitle: overrides.sessionTitle ?? '测试会话',
    workspaceRoot: overrides.workspaceRoot,
    projectName: overrides.projectName,
    turnId: overrides.turnId ?? 'turn_1',
    stepIndex: overrides.stepIndex ?? 1,
    modelId: overrides.modelId ?? 'deepseek/deepseek-v4.1-flash-1214',
    source: overrides.source ?? 'cloud',
    status: overrides.status ?? 'success',
    durationMs: overrides.durationMs ?? 2400,
    ttftMs: overrides.ttftMs ?? 480,
    outputTokensPerSec: overrides.outputTokensPerSec ?? 120.5,
    promptTokens: overrides.promptTokens ?? 1000,
    completionTokens: overrides.completionTokens ?? 300,
    cachedPromptTokens: overrides.cachedPromptTokens ?? 400,
    totalTokens: overrides.totalTokens ?? 1300,
    creditsCharged: overrides.creditsCharged === undefined ? 5 : overrides.creditsCharged,
    finishReason: overrides.finishReason ?? 'stop',
    errorMessage: overrides.errorMessage ?? null,
    retried: overrides.retried ?? false,
    failoverFromModelId: overrides.failoverFromModelId ?? null,
  }
}

describe('TelemetryStoreService', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-telemetry-test-'))
  })

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('自动脱敏错误摘要中的 Bearer Token、sk- 密钥与查询参数', () => {
    const raw =
      'HTTP 401 Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc sk-1234567890abcdef https://api.example.com?api_key=mysecret&foo=1'
    const cleaned = sanitizeTelemetryError(raw)
    expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    expect(cleaned).not.toContain('sk-1234567890abcdef')
    expect(cleaned).not.toContain('mysecret')
    expect(cleaned).toContain('[REDACTED]')
  })

  it('正确写入 JSONL、跳过损坏行并按筛选聚合 KPI / 缓存命中率 / 模型健康 / 分布', async () => {
    const now = new Date('2026-12-22T15:00:00.000Z').getTime()
    const filePath = path.join(tempDir, 'telemetry', 'events.jsonl')
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, '{corrupted json line\n', 'utf8')

    const store = new TelemetryStoreService(tempDir)
    await store.recordEvent(
      makeEvent({
        id: 'e1',
        timestamp: now - 10 * 60 * 1000,
        promptTokens: 1000,
        completionTokens: 200,
        cachedPromptTokens: 600,
        totalTokens: 1200,
        creditsCharged: 5,
      }),
    )
    await store.recordEvent(
      makeEvent({
        id: 'e2',
        timestamp: now - 5 * 60 * 1000,
        modelId: 'z-ai/glm-5.4',
        source: 'byok',
        promptTokens: 500,
        completionTokens: 100,
        cachedPromptTokens: 0,
        totalTokens: 600,
        creditsCharged: 0,
        retried: true,
      }),
    )
    await store.recordEvent(
      makeEvent({
        id: 'e3',
        timestamp: now - 1 * 60 * 1000,
        status: 'error',
        promptTokens: 0,
        completionTokens: 0,
        cachedPromptTokens: 0,
        totalTokens: 0,
        creditsCharged: 0,
        errorMessage: 'HTTP 503 with Bearer secret-token-xyz',
      }),
    )

    const snapshot = await store.queryTelemetry({ range: 'today' }, now)
    expect(snapshot.summary.totalRequests).toBe(3)
    expect(snapshot.summary.successRequests).toBe(2)
    expect(snapshot.summary.errorRequests).toBe(1)
    expect(snapshot.summary.retryCount).toBe(1)
    expect(snapshot.summary.totalTokens).toBe(1800)
    expect(snapshot.summary.cacheHitRate).toBe(40)
    expect(snapshot.summary.totalCredits).toBe(5)
    expect(snapshot.summary.cloudCredits).toBe(5)
    expect(snapshot.summary.byokTokens).toBe(600)
    expect(snapshot.errorEvents).toHaveLength(1)
    expect(snapshot.errorEvents[0].errorMessage).toContain('[REDACTED]')
    expect(snapshot.modelHealth).toHaveLength(2)
    expect(snapshot.tokenDistribution[0].modelId).toBe('deepseek/deepseek-v4.1-flash-1214')

    const byokOnly = buildTelemetrySnapshot(
      [
        makeEvent({
          id: 'a',
          timestamp: now - 1000,
          source: 'cloud',
          creditsCharged: 5,
          workspaceRoot: 'D:/repo/alpha',
          projectName: 'alpha',
          ttftMs: 400,
          outputTokensPerSec: 100,
        }),
        makeEvent({
          id: 'b',
          timestamp: now - 2000,
          source: 'byok',
          creditsCharged: 0,
          sessionId: 'sess_2',
          workspaceRoot: '',
          projectName: '未归属项目',
          ttftMs: 800,
          outputTokensPerSec: 150,
        }),
      ],
      { range: 'today', source: 'byok' },
      now,
    )
    expect(byokOnly.summary.totalRequests).toBe(1)
    expect(byokOnly.summary.totalCredits).toBe(0)
    expect(byokOnly.facets.models).toHaveLength(1)
    expect(byokOnly.projectStats).toHaveLength(1)
    expect(byokOnly.projectStats[0].name).toBe('未归属项目')
    expect(byokOnly.projectStats[0].slots).toHaveLength(24)

    // 验证多项目归组、模型性能统计及昨天/最近24小时/本周/本月时间窗
    const multiDay = buildTelemetrySnapshot(
      [
        makeEvent({
          id: 'm1',
          timestamp: now - 30 * 60 * 1000,
          modelId: 'deepseek/deepseek-v4.1-flash-1214',
          workspaceRoot: 'D:/webstormProjects/aiChatProjects',
          projectName: 'aiChatProjects',
          promptTokens: 1000,
          cachedPromptTokens: 800,
          completionTokens: 200,
          totalTokens: 1200,
          creditsCharged: 6,
          ttftMs: 500,
          outputTokensPerSec: 120,
        }),
        makeEvent({
          id: 'm2',
          timestamp: now - 20 * 60 * 1000,
          modelId: 'deepseek/deepseek-v4.1-flash-1214',
          workspaceRoot: 'D:/webstormProjects/aiChatProjects',
          projectName: 'aiChatProjects',
          promptTokens: 1000,
          cachedPromptTokens: 600,
          completionTokens: 400,
          totalTokens: 1400,
          creditsCharged: 8,
          ttftMs: 900,
          outputTokensPerSec: 200,
          retried: true,
        }),
        makeEvent({
          id: 'y1',
          timestamp: now - 24 * 60 * 60 * 1000,
          modelId: 'z-ai/glm-5.4',
          workspaceRoot: '',
          promptTokens: 500,
          cachedPromptTokens: 0,
          completionTokens: 100,
          totalTokens: 600,
          creditsCharged: 2,
          ttftMs: 600,
          outputTokensPerSec: 90,
        }),
      ],
      { range: 'today' },
      now,
    )
    expect(multiDay.projectStats[0].name).toBe('aiChatProjects')
    expect(multiDay.projectStats[0].tokens).toBe(2600)
    expect(multiDay.modelStats[0].retryCount).toBe(1)
    expect(multiDay.modelStats[0].avgTtftMs).toBe(700)
    expect(multiDay.modelStats[0].avgTokensPerSec).toBe(160)
    expect(multiDay.modelStats[0].peakTokensPerSec).toBe(200)
    expect(multiDay.modelStats[0].cacheHitRate).toBe(70)

    const yesterdaySnap = buildTelemetrySnapshot(
      [
        makeEvent({ id: 'y_only', timestamp: now - 24 * 60 * 60 * 1000 }),
        makeEvent({ id: 't_only', timestamp: now - 10 * 60 * 1000 }),
      ],
      { range: 'yesterday' },
      now,
    )
    expect(yesterdaySnap.summary.totalRequests).toBe(1)
    expect(yesterdaySnap.events[0].id).toBe('y_only')

    const searchByProject = buildTelemetrySnapshot(
      [
        makeEvent({ id: 'p1', timestamp: now - 1000, workspaceRoot: 'D:/work/ShellExt', projectName: 'ShellExt' }),
        makeEvent({ id: 'p2', timestamp: now - 2000, workspaceRoot: 'D:/work/Demo', projectName: 'Demo' }),
      ],
      { range: 'today', search: 'shellext' },
      now,
    )
    expect(searchByProject.events).toHaveLength(1)
    expect(searchByProject.events[0].id).toBe('p1')
  })
})
