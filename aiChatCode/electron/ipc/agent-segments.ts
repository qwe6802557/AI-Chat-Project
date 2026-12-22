import type { LocalAgentSegment } from './protocol'

/**
 * 收口所有仍在进行的思考过程分段，避免切换至工具调用或正文输出时旧思考卡保持展开
 */
export function finishActiveReasoningSegments(
  segments: LocalAgentSegment[],
  status: 'done' | 'stopped' = 'done',
): LocalAgentSegment[] {
  let changed = false
  const next = segments.map((seg) => {
    if (seg.kind === 'reasoning' && seg.status === 'thinking') {
      changed = true
      return { ...seg, status }
    }
    return seg
  })
  return changed ? next : segments
}

/**
 * 将流式思考增量追加到时间线分段列表：
 * - 若尾部已是进行中的 reasoning 段则直接拼接；
 * - 若位于工具批、正文或已收口思考之后，则在尾部新建独立 reasoning 段，还原真实多轮思考时序。
 */
export function appendReasoningToSegments(
  segments: LocalAgentSegment[],
  delta: string,
): LocalAgentSegment[] {
  if (!delta) return segments
  const last = segments[segments.length - 1]
  if (last && last.kind === 'reasoning' && last.status === 'thinking') {
    const next = segments.slice()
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

  const next = segments.slice()
  next.push({
    id: `seg_reason_${next.length + 1}`,
    kind: 'reasoning',
    content: trimmedStart,
    status: 'thinking',
  })
  return next
}

/**
 * 将流式正文增量追加到时间线分段列表：
 * - 若尾部已是 text 段则原样拼接，完整保留段落内空格与换行；
 * - 若尚未建立 text 段且增量仅为空白字符，则跳过，避免模型在工具调用前输出空换行拆散连续工具批；
 * - 若紧跟 reasoning 或 tools 段之后开启新 text 段，自动收口活跃思考段并剥离前导换行符。
 */
export function appendAnswerToSegments(
  segments: LocalAgentSegment[],
  delta: string,
): LocalAgentSegment[] {
  if (!delta) return segments
  const last = segments[segments.length - 1]
  if (last && last.kind === 'text') {
    const next = segments.slice()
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

  const next = finishActiveReasoningSegments(segments, 'done').slice()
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
 * - 若前置存在未显式收口的思考分段，先收口为 done，再按需合并相邻工具批或新建工具批。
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

  const next = finishActiveReasoningSegments(segments, 'done').slice()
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
