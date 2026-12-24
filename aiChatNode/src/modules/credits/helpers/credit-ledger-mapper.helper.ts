import type { ChatCreditCharge } from '../entities/chat-credit-charge.entity';
import type { CreditLedger } from '../entities/credit-ledger.entity';
import type { UserCreditAccount } from '../entities/user-credit-account.entity';
import {
  type ChatCreditChargeSummary,
  CreditBusinessType,
  CreditLedgerType,
  type RecentCreditLedgerItem,
  type UserCreditsSnapshot,
} from '../types/credits.types';

/**
 * 将用户积分账户实体映射为对外快照结构
 */
export function toCreditsSnapshot(
  account: UserCreditAccount,
): UserCreditsSnapshot {
  return {
    total:
      account.availableCredits +
      account.reservedCredits +
      account.consumedCredits,
    consumed: account.consumedCredits,
    remaining: account.availableCredits,
    reserved: account.reservedCredits,
  };
}

/**
 * 将聊天积分扣费单映射为精简摘要结构
 */
export function toChatCreditChargeSummary(
  charge: ChatCreditCharge,
): ChatCreditChargeSummary {
  return {
    id: charge.id,
    clientRequestId: charge.clientRequestId,
    modelId: charge.modelId,
    billingMode: charge.billingMode,
    credits: charge.totalCredits,
    status: charge.status,
  };
}

/**
 * 将积分流水记录格式化为前端“近期明细”展示条目（忽略 RESERVE 内部预占流水）
 */
export function toRecentCreditLedgerItem(
  ledger: CreditLedger,
): RecentCreditLedgerItem | null {
  if (ledger.type === CreditLedgerType.RESERVE) {
    return null;
  }

  const defaultDescription = ledger.modelId
    ? `模型：${ledger.modelId}`
    : ledger.remark || null;

  const createItem = (
    title: string,
    amount: number,
    description: string | null = defaultDescription,
  ): RecentCreditLedgerItem => ({
    id: ledger.id,
    type: ledger.type,
    title,
    description,
    amount,
    balanceAfter: ledger.availableAfter,
    createdAt: ledger.createdAt,
  });

  const biz = String(ledger.businessType);

  switch (ledger.type) {
    case CreditLedgerType.GRANT:
      if (biz === String(CreditBusinessType.REGISTER_BONUS)) {
        return createItem('注册赠送积分', Math.abs(ledger.deltaAvailable));
      }
      return createItem('积分发放', ledger.deltaAvailable);
    case CreditLedgerType.CAPTURE:
      if (biz === String(CreditBusinessType.IMAGE_GENERATION)) {
        return createItem(
          'AI 生图扣费',
          ledger.deltaAvailable,
          ledger.modelId ? `模型：${ledger.modelId}` : 'AI 生图扣费',
        );
      }
      if (biz === String(CreditBusinessType.VOICE_TTS)) {
        return createItem(
          '语音合成扣费',
          ledger.deltaAvailable,
          ledger.modelId ? `模型：${ledger.modelId}` : '语音合成扣费',
        );
      }
      if (biz === String(CreditBusinessType.VOICE_STT)) {
        return createItem(
          '语音识别扣费',
          ledger.deltaAvailable,
          ledger.modelId ? `模型：${ledger.modelId}` : '语音识别扣费',
        );
      }
      if (biz === String(CreditBusinessType.PPT_GENERATION)) {
        return createItem(
          'PPT 生成扣费',
          ledger.deltaAvailable,
          ledger.remark || '智能体 PPT 生成扣费',
        );
      }
      if (biz === String(CreditBusinessType.API_GATEWAY)) {
        return createItem(
          'API 网关调用扣费',
          ledger.deltaAvailable + ledger.deltaReserved,
          ledger.modelId
            ? `模型：${ledger.modelId}`
            : ledger.remark || '开放网关 API 调用扣费',
        );
      }
      if (biz === String(CreditBusinessType.CHAT_MESSAGE)) {
        return createItem(
          '模型消息扣费',
          ledger.deltaAvailable + ledger.deltaReserved,
          ledger.modelId ? `模型：${ledger.modelId}` : '聊天消息扣费',
        );
      }
      return createItem(
        '积分结算',
        ledger.deltaAvailable + ledger.deltaReserved,
      );
    case CreditLedgerType.RELEASE:
      if (biz === String(CreditBusinessType.API_GATEWAY)) {
        return createItem(
          'API 网关退还预占',
          ledger.deltaAvailable,
          ledger.remark || 'API 网关请求中止，返还预占积分',
        );
      }
      if (biz === String(CreditBusinessType.CHAT_MESSAGE)) {
        return createItem(
          '失败释放积分',
          ledger.deltaAvailable,
          ledger.remark || '聊天请求失败，返还预占积分',
        );
      }
      return createItem('释放预占积分', ledger.deltaAvailable);
    case CreditLedgerType.REFUND:
      if (biz === String(CreditBusinessType.IMAGE_GENERATION)) {
        return createItem(
          '生图失败退款',
          ledger.deltaAvailable,
          ledger.remark || '生图失败退还积分',
        );
      }
      if (biz === String(CreditBusinessType.VOICE_TTS)) {
        return createItem(
          '语音合成失败退款',
          ledger.deltaAvailable,
          ledger.remark || '语音合成失败退还积分',
        );
      }
      if (biz === String(CreditBusinessType.VOICE_STT)) {
        return createItem(
          '语音识别失败退款',
          ledger.deltaAvailable,
          ledger.remark || '语音识别失败退还积分',
        );
      }
      if (biz === String(CreditBusinessType.PPT_GENERATION)) {
        return createItem(
          'PPT 生成失败退款',
          ledger.deltaAvailable,
          ledger.remark || 'PPT 生成失败退还积分',
        );
      }
      return createItem('积分退款', ledger.deltaAvailable);
    case CreditLedgerType.ADJUST:
      return createItem('积分调整', ledger.deltaAvailable);
    default:
      return createItem('积分变动', ledger.deltaAvailable);
  }
}

/**
 * 判断数据库异常是否为 PostgreSQL 唯一约束冲突 (23505)
 */
export function isPgUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}
