import type { LocalAgentSegment } from './protocol'

/**
 * 将流式正文增量追加到时间线分段列表：
 * - 若尾部已是 text 段则原样拼接，完整保留段落内空格与换行；
 * - 若尚未建立 text 段且增量仅为空白字符，则跳过，避免模型在工具调用前输出空换行拆散连续工具批；
 * - 若紧跟 tools 段之后开启新 text 段，自动剥离前导换行符。
 */
export function appendAnswerToSegments(
  segments: LocalAgentSegment[],
  delta: string,
): LocalAgentSegment[] {
  if (!delta) return segments
  const next = segments.slice()
  const last = next[next.length - 1]
  if (last && last.kind === 'text') {
    next[next.length - 1] = {
      ...last,
      content: last.content + delta,
    }
    return next
  }

  const trimmedStart = delta.replace(/^\r?\n+/, '')
  if (!trimmedStart.trim()) {
    return segments
  }

  next.push({
    id: `seg_txt_${next.length + 1}`,
    kind: 'text',
    content: trimmedStart,
  })
  return next
}

/**
 * 将工具步骤 ID 登记到时间线分段列表（幂等）：
 * - 已登记过的 stepId 直接复用原位，步骤状态仍以 msg.toolSteps 为唯一事实源；
 * - 若尾部是纯空白 text 段，先移除再归并，保证相邻工具批保持聚合。
 */
export function registerToolStepInSegments(
  segments: LocalAgentSegment[],
  stepId: string,
): LocalAgentSegment[] {
  if (!stepId) return segments
  for (const seg of segments) {
    if (seg.kind === 'tools' && seg.stepIds.includes(stepId)) {
      return segments
    }
  }

  const next = segments.slice()
  const last = next[next.length - 1]
  if (last && last.kind === 'text' && !last.content.trim()) {
    next.pop()
  }

  const tail = next[next.length - 1]
  if (tail && tail.kind === 'tools') {
    next[next.length - 1] = {
      ...tail,
      stepIds: [...tail.stepIds, stepId],
    }
    return next
  }

  next.push({
    id: `seg_tools_${next.length + 1}`,
    kind: 'tools',
    stepIds: [stepId],
  })
  return next
}

/**
 * Plan 模式提取并剥离 ```erj-plan 围栏块后，同步清洗对应 text 分段
 */
export function stripPlanBlockFromSegments(
  segments: LocalAgentSegment[],
  stripPlanFence: (raw: string) => string,
): LocalAgentSegment[] {
  if (segments.length === 0) return segments
  const next: LocalAgentSegment[] = []
  for (const seg of segments) {
    if (seg.kind !== 'text') {
      next.push(seg)
      continue
    }
    const cleaned = stripPlanFence(seg.content)
    if (cleaned.trim()) {
      next.push({ ...seg, content: cleaned })
    }
  }
  return next
}
