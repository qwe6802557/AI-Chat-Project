import type { CodeRemoteApproval } from '../entities/code-remote-approval.entity';
import type { CodeRemoteCommand } from '../entities/code-remote-command.entity';
import type { CodeRemoteDevice } from '../entities/code-remote-device.entity';
import type { CodeRemoteImTarget } from '../entities/code-remote-im-target.entity';
import type { CodeRemoteSession } from '../entities/code-remote-session.entity';
import {
  type CodeRemoteCommandView,
  computeDeviceOnline,
} from '../services/code-control-stream.service';

export interface RemoteDeviceView {
  id: string;
  deviceKey: string;
  deviceName: string;
  platform: string;
  appVersion: string;
  activeWorkspace: string | null;
  isOnline: boolean;
  imNotifyEnabled: boolean;
  lastHeartbeatAt: string;
}

export interface RemoteSessionView {
  id: string;
  deviceId: string;
  deviceName: string;
  isDeviceOnline: boolean;
  remoteSessionId: string;
  shortCode: string;
  title: string;
  workspaceRoot: string;
  projectName: string;
  isSshRemote: boolean;
  mode: string;
  modelId: string;
  status: string;
  currentStep: number;
  summaryPayload: CodeRemoteSession['summaryPayload'];
  lastError: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface RemoteApprovalView {
  id: string;
  deviceId: string;
  sessionRecordId: string;
  remoteSessionId: string;
  shortCode: string;
  approvalType: string;
  toolName: string | null;
  title: string;
  projectName: string;
  deviceName: string;
  riskLevel: string;
  riskReason: string | null;
  payload: Record<string, unknown>;
  status: string;
  decidedBySource: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface RemoteImTargetView {
  id: string;
  instanceId: string;
  channelType: string;
  targetFromId: string;
  label: string | null;
  isEnabled: boolean;
  notifyOnComplete: boolean;
  lastNotifiedAt: string | null;
}

export function toDeviceView(device: CodeRemoteDevice): RemoteDeviceView {
  return {
    id: device.id,
    deviceKey: device.deviceKey,
    deviceName: device.deviceName,
    platform: device.platform,
    appVersion: device.appVersion,
    activeWorkspace: device.activeWorkspace,
    isOnline: computeDeviceOnline(device),
    imNotifyEnabled: device.imNotifyEnabled,
    lastHeartbeatAt: new Date(device.lastHeartbeatAt).toISOString(),
  };
}

export function toSessionView(
  session: CodeRemoteSession,
  device?: CodeRemoteDevice,
): RemoteSessionView {
  return {
    id: session.id,
    deviceId: session.deviceId,
    deviceName: device?.deviceName || '',
    isDeviceOnline: device ? computeDeviceOnline(device) : false,
    remoteSessionId: session.remoteSessionId,
    shortCode: session.shortCode,
    title: session.title,
    workspaceRoot: session.workspaceRoot,
    projectName: session.projectName,
    isSshRemote: session.isSshRemote,
    mode: session.mode,
    modelId: session.modelId,
    status: session.status,
    currentStep: session.currentStep,
    summaryPayload: session.summaryPayload ?? {},
    lastError: session.lastError,
    startedAt: session.startedAt
      ? new Date(session.startedAt).toISOString()
      : null,
    finishedAt: session.finishedAt
      ? new Date(session.finishedAt).toISOString()
      : null,
    updatedAt: new Date(session.updatedAt).toISOString(),
  };
}

export function toApprovalView(
  approval: CodeRemoteApproval,
  session?: CodeRemoteSession,
  device?: CodeRemoteDevice,
): RemoteApprovalView {
  return {
    id: approval.id,
    deviceId: approval.deviceId,
    sessionRecordId: approval.sessionRecordId,
    remoteSessionId: approval.remoteSessionId,
    shortCode: approval.shortCode,
    approvalType: approval.approvalType,
    toolName: approval.toolName,
    title: approval.title,
    projectName: session?.projectName || '',
    deviceName: device?.deviceName || '',
    riskLevel: approval.riskLevel,
    riskReason: approval.riskReason,
    payload: approval.payload ?? {},
    status: approval.status,
    decidedBySource: approval.decidedBySource,
    decisionNote: approval.decisionNote,
    decidedAt: approval.decidedAt
      ? new Date(approval.decidedAt).toISOString()
      : null,
    expiresAt: new Date(approval.expiresAt).toISOString(),
    createdAt: new Date(approval.createdAt).toISOString(),
  };
}

export function toCommandView(
  command: CodeRemoteCommand,
): CodeRemoteCommandView {
  return {
    id: command.id,
    seq: Number(command.seq),
    deviceId: command.deviceId,
    remoteSessionId: command.remoteSessionId,
    commandType: command.commandType,
    payload: command.payload ?? {},
    source: command.source,
    status: command.status,
    createdAt: new Date(command.createdAt).toISOString(),
  };
}

export function toImTargetView(target: CodeRemoteImTarget): RemoteImTargetView {
  return {
    id: target.id,
    instanceId: target.instanceId,
    channelType: target.channelType,
    targetFromId: target.targetFromId,
    label: target.label,
    isEnabled: target.isEnabled,
    notifyOnComplete: target.notifyOnComplete,
    lastNotifiedAt: target.lastNotifiedAt
      ? new Date(target.lastNotifiedAt).toISOString()
      : null,
  };
}

export function formatAlreadyDecidedMessage(
  approval: CodeRemoteApproval,
): string {
  const sourceLabel =
    approval.decidedBySource === 'im'
      ? 'IM 通道'
      : approval.decidedBySource === 'mobile'
        ? '移动端'
        : '桌面端';
  return `该审批已由${sourceLabel}处理（状态：${approval.status}）`;
}
