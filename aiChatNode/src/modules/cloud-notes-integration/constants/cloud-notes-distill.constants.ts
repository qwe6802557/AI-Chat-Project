export const CLOUD_NOTES_DISTILL_QUEUE = 'cloud-notes-distill';

export const CLOUD_NOTES_DISTILL_JOB_SCAN = 'scan-weekly-distill';
export const CLOUD_NOTES_DISTILL_JOB_USER = 'distill-user-memory';

/**
 * 默认每周日 22:00（北京时间）扫描开启周度自动蒸馏的绑定用户
 */
export const CLOUD_NOTES_DISTILL_SCHEDULER_ID =
  'weekly-cloud-notes-memory-distill';
export const CLOUD_NOTES_DISTILL_DEFAULT_CRON = '0 22 * * 0';
export const CLOUD_NOTES_DISTILL_TIMEZONE = 'Asia/Shanghai';

export interface CloudNotesDistillUserJobData {
  userId: string;
  weekKey: string;
  days?: number;
}

/**
 * 计算基于 ISO 周编号的幂等周键（例如 2026-W52），不含冒号兼容 BullMQ v6 jobId 限制
 */
export function buildIsoWeekKey(date = new Date()): string {
  const utc = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function buildDistillUserJobId(userId: string, weekKey: string): string {
  const safeUser = userId.trim().replace(/:/g, '_');
  const safeWeek = weekKey.trim().replace(/:/g, '_');
  return `cn-distill__${safeUser}__${safeWeek}`;
}
