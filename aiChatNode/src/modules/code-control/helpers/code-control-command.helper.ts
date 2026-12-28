import { randomInt } from 'node:crypto';
import type { CodeRemoteApproval } from '../entities/code-remote-approval.entity';
import type { CodeRemoteDevice } from '../entities/code-remote-device.entity';
import type { CodeRemoteSession } from '../entities/code-remote-session.entity';

// 剔除 0/O/1/I 等易混字符，方便手机与 IM 场景人工核对短码
export const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SHORT_CODE_REGEX = /^[A-HJ-NP-Z2-9]{4}$/i;

export type ParsedCodeControlCommand =
  | { kind: 'bind'; pairCode: string }
  | { kind: 'unbind' }
  | { kind: 'status' }
  | { kind: 'approve'; shortCode?: string }
  | {
      kind: 'reject';
      shortCode?: string;
      explicitShortCode?: boolean;
      note?: string;
      rawTail?: string;
    }
  | {
      kind: 'steer';
      targetCode?: string;
      explicitTargetCode?: boolean;
      restMessage?: string;
      rawTail: string;
    }
  | { kind: 'stop'; targetCode?: string };

const RISK_LABELS: Record<string, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
  critical: '严重风险',
};

const SESSION_STATUS_LABELS: Record<string, string> = {
  idle: '空闲',
  running: '运行中',
  awaiting_tool_approval: '待审批工具',
  awaiting_plan_approval: '待审批蓝图',
  done: '已完成',
  stopped: '已中止',
  error: '执行异常',
};

export function generateShortCode(length = 4): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += SHORT_CODE_ALPHABET[randomInt(0, SHORT_CODE_ALPHABET.length)];
  }
  return code;
}

export function generatePairCode(): string {
  return String(randomInt(100000, 1000000));
}

export function stripHashPrefix(token: string): string {
  return token.trim().replace(/^#/, '');
}

export function isValidShortCodeToken(token?: string): boolean {
  return Boolean(token && SHORT_CODE_REGEX.test(stripHashPrefix(token)));
}

function extractShortCodeCandidate(
  token?: string,
): { code: string; explicit: boolean } | null {
  const trimmed = (token || '').trim();
  if (!trimmed) return null;
  const hashMatch = trimmed.match(/^#(\S+)$/);
  if (hashMatch) {
    return { code: hashMatch[1].toUpperCase(), explicit: true };
  }
  if (SHORT_CODE_REGEX.test(trimmed)) {
    return { code: trimmed.toUpperCase(), explicit: false };
  }
  return null;
}

/**
 * 解析 5 大 IM 渠道下发的零积分 ERJ Code 远程控制指令
 */
export function parseCodeControlImCommand(
  rawContent: string,
): ParsedCodeControlCommand | null {
  const trimmed = String(rawContent || '').trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }

  const bindMatch = trimmed.match(/^\/(?:code\s+bind|绑定编码)\s+(\d{6})$/i);
  if (bindMatch) {
    return { kind: 'bind', pairCode: bindMatch[1] };
  }

  if (/^\/(?:code\s+unbind|解绑编码)$/i.test(trimmed)) {
    return { kind: 'unbind' };
  }

  if (/^\/(?:code(?:\s+status)?|编码|tasks)$/i.test(trimmed)) {
    return { kind: 'status' };
  }

  const approveMatch = trimmed.match(/^\/(?:ok|批准)(?:\s+(\S+))?$/i);
  if (approveMatch) {
    const token = approveMatch[1] ? stripHashPrefix(approveMatch[1]) : '';
    return {
      kind: 'approve',
      ...(token ? { shortCode: token.toUpperCase() } : {}),
    };
  }

  const rejectMatch = trimmed.match(/^\/(?:no|拒绝)(?:\s+([\s\S]+))?$/i);
  if (rejectMatch) {
    const rawTail = (rejectMatch[1] || '').trim();
    if (!rawTail) {
      return { kind: 'reject' };
    }
    const splitMatch = rawTail.match(/^(\S+)(?:\s+([\s\S]+))?$/);
    const first = splitMatch?.[1]?.trim();
    const rest = splitMatch?.[2]?.trim();
    const candidate = extractShortCodeCandidate(first);
    if (candidate) {
      return {
        kind: 'reject',
        shortCode: candidate.code,
        explicitShortCode: candidate.explicit,
        ...(rest ? { note: rest } : {}),
        rawTail,
      };
    }
    return { kind: 'reject', note: rawTail, rawTail };
  }

  const steerMatch = trimmed.match(/^\/(?:steer|干预)\s+([\s\S]+)$/i);
  if (steerMatch) {
    const rawTail = steerMatch[1].trim();
    if (!rawTail) {
      return null;
    }
    const splitMatch = rawTail.match(/^(\S+)(?:\s+([\s\S]+))?$/);
    const first = splitMatch?.[1]?.trim();
    const rest = splitMatch?.[2]?.trim();
    const candidate = extractShortCodeCandidate(first);
    if (candidate && rest) {
      return {
        kind: 'steer',
        targetCode: candidate.code,
        explicitTargetCode: candidate.explicit,
        restMessage: rest,
        rawTail,
      };
    }
    if (candidate?.explicit && !rest) {
      return {
        kind: 'steer',
        targetCode: candidate.code,
        explicitTargetCode: true,
        restMessage: '',
        rawTail,
      };
    }
    return { kind: 'steer', rawTail };
  }

  const stopMatch = trimmed.match(/^\/(?:stop|停止)(?:\s+(\S+))?$/i);
  if (stopMatch) {
    const token = stopMatch[1] ? stripHashPrefix(stopMatch[1]) : '';
    return {
      kind: 'stop',
      ...(token ? { targetCode: token.toUpperCase() } : {}),
    };
  }

  return null;
}

export function formatSessionStatusLabel(status: string): string {
  return SESSION_STATUS_LABELS[status] || status;
}

export function formatImApprovalPushMessage(params: {
  device: Pick<CodeRemoteDevice, 'deviceName'>;
  session: Pick<CodeRemoteSession, 'title' | 'projectName' | 'shortCode'>;
  approval: Pick<
    CodeRemoteApproval,
    | 'shortCode'
    | 'approvalType'
    | 'toolName'
    | 'title'
    | 'riskLevel'
    | 'riskReason'
    | 'payload'
  >;
}): string {
  const { device, session, approval } = params;
  const project = session.projectName || '默认工作区';
  const lines: string[] = [];

  if (approval.approvalType === 'plan') {
    lines.push(`[ERJ Code 蓝图待审批 · #${approval.shortCode}]`);
    lines.push(`设备：${device.deviceName} | 项目：${project}`);
    lines.push(`任务：${session.title}`);
    lines.push(`方案：${approval.title}`);

    const steps = Array.isArray(approval.payload?.steps)
      ? approval.payload.steps.filter((s): s is string => typeof s === 'string')
      : [];
    if (steps.length > 0) {
      const previewSteps = steps
        .slice(0, 4)
        .map((s, idx) => `  - (${idx + 1}) ${s}`);
      if (steps.length > 4) {
        previewSteps.push(`  - ...共 ${steps.length} 步`);
      }
      lines.push('步骤摘要：', ...previewSteps);
    }
    if (
      typeof approval.payload?.verificationCommand === 'string' &&
      approval.payload.verificationCommand.trim()
    ) {
      lines.push(`校验命令：${approval.payload.verificationCommand.trim()}`);
    }
    lines.push(
      `回复 /ok ${approval.shortCode} 批准执行，或 /no ${approval.shortCode} <修订意见> 退回调整`,
    );
    return lines.join('\n');
  }

  const riskLabel = RISK_LABELS[approval.riskLevel] || approval.riskLevel;
  lines.push(`[ERJ Code 待审批 · #${approval.shortCode}]`);
  lines.push(`设备：${device.deviceName} | 项目：${project}`);
  lines.push(`任务：${session.title} (#${session.shortCode})`);
  lines.push(
    `操作：${approval.title}${approval.toolName ? ` (${approval.toolName})` : ''} | ${riskLabel}`,
  );
  if (approval.riskReason) {
    lines.push(`原因：${approval.riskReason}`);
  }
  const argPreview = formatPayloadSnippet(approval.payload);
  if (argPreview) {
    lines.push(`参数：${argPreview}`);
  }
  lines.push(
    `回复 /ok ${approval.shortCode} 批准，或 /no ${approval.shortCode} [拒绝原因] 拦截`,
  );
  return lines.join('\n');
}

export function formatImSessionTerminalPushMessage(params: {
  device: Pick<CodeRemoteDevice, 'deviceName'>;
  session: Pick<
    CodeRemoteSession,
    | 'title'
    | 'projectName'
    | 'shortCode'
    | 'status'
    | 'lastError'
    | 'summaryPayload'
  >;
}): string {
  const { device, session } = params;
  const project = session.projectName || '默认工作区';
  const statusLabel = formatSessionStatusLabel(session.status);
  const lines = [
    `[ERJ Code 任务${statusLabel} · #${session.shortCode}]`,
    `设备：${device.deviceName} | 项目：${project}`,
    `任务：${session.title}`,
  ];
  const changedCount = session.summaryPayload?.changedFiles?.length ?? 0;
  if (changedCount > 0) {
    lines.push(`变更文件：${changedCount} 个`);
  }
  if (session.status === 'error' && session.lastError) {
    lines.push(`异常摘要：${session.lastError.slice(0, 260)}`);
  } else if (session.summaryPayload?.latestSummary) {
    lines.push(
      `结果摘要：${session.summaryPayload.latestSummary.slice(0, 260)}`,
    );
  }
  return lines.join('\n');
}

export function formatImStatusDigestMessage(params: {
  onlineDevices: Array<{ deviceName: string; activeWorkspace: string | null }>;
  activeSessions: Array<{
    shortCode: string;
    title: string;
    projectName: string;
    status: string;
  }>;
  pendingApprovals: Array<{
    shortCode: string;
    title: string;
    approvalType: string;
  }>;
}): string {
  const { onlineDevices, activeSessions, pendingApprovals } = params;
  const lines: string[] = ['[ERJ Code 远程控制面概览]'];

  if (onlineDevices.length === 0) {
    lines.push('在线工作站：0 台（桌面端当前离线）');
  } else {
    lines.push(
      `在线工作站：${onlineDevices.length} 台（${onlineDevices.map((d) => d.deviceName).join('、')}）`,
    );
  }

  if (pendingApprovals.length === 0) {
    lines.push('待审批项：0');
  } else {
    lines.push(`待审批项：${pendingApprovals.length}`);
    for (const item of pendingApprovals.slice(0, 6)) {
      const kindLabel = item.approvalType === 'plan' ? '蓝图' : '工具';
      lines.push(`- #${item.shortCode} [${kindLabel}] ${item.title}`);
    }
  }

  if (activeSessions.length === 0) {
    lines.push('活跃任务：0');
  } else {
    lines.push(`活跃任务：${activeSessions.length}`);
    for (const s of activeSessions.slice(0, 6)) {
      const proj = s.projectName ? `${s.projectName} · ` : '';
      lines.push(
        `- #${s.shortCode} [${formatSessionStatusLabel(s.status)}] ${proj}${s.title}`,
      );
    }
  }

  lines.push(
    '指令：/ok <短码> | /no <短码> [原因] | /steer [短码] <引导> | /stop [短码]',
  );
  return lines.join('\n');
}

function formatPayloadSnippet(payload: Record<string, unknown>): string {
  if (!payload || Object.keys(payload).length === 0) {
    return '';
  }
  const serialized = JSON.stringify(payload);
  return serialized.length > 260
    ? `${serialized.slice(0, 260)}...`
    : serialized;
}
