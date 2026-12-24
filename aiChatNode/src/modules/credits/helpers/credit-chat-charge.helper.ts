import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ChatCreditCharge } from '../entities/chat-credit-charge.entity';
import { CreditLedger } from '../entities/credit-ledger.entity';
import { UserCreditAccount } from '../entities/user-credit-account.entity';
import {
  ChatCreditChargeStatus,
  type ChatCreditChargeSummary,
  CreditBusinessType,
  CreditLedgerType,
  type UserCreditsSnapshot,
} from '../types/credits.types';
import {
  toChatCreditChargeSummary,
  toCreditsSnapshot,
} from './credit-ledger-mapper.helper';

export interface CreditTransactionCallbacks {
  ensureAccount: (
    userId: string,
    manager: EntityManager,
  ) => Promise<UserCreditAccount>;
  lockAccountByUserId: (
    userId: string,
    manager: EntityManager,
  ) => Promise<UserCreditAccount>;
}

export interface ChatChargeResult {
  charge: ChatCreditChargeSummary;
  creditsSnapshot: UserCreditsSnapshot;
}

/**
 * 事务内执行聊天/网关请求的积分预占（RESERVE）
 */
export async function executeReserveChatCharge(
  tm: EntityManager,
  callbacks: CreditTransactionCallbacks,
  params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    modelId: string;
    billingMode: string;
    creditCost: number;
    businessType?: CreditBusinessType | string;
    ruleSnapshot?: Record<string, unknown>;
  },
): Promise<ChatChargeResult> {
  const chargeRepository = tm.getRepository(ChatCreditCharge);
  const ledgerRepository = tm.getRepository(CreditLedger);
  const accountRepository = tm.getRepository(UserCreditAccount);

  const existingCharge = await chargeRepository.findOne({
    where: { userId: params.userId, clientRequestId: params.clientRequestId },
  });
  if (existingCharge) {
    if (existingCharge.status === ChatCreditChargeStatus.CAPTURED) {
      throw new BadRequestException('该请求已完成，请勿重复提交');
    }
    if (existingCharge.status === ChatCreditChargeStatus.RESERVED) {
      throw new BadRequestException('该请求正在处理中，请勿重复提交');
    }
    throw new BadRequestException('该请求已结束，请重新发起');
  }

  const account = await callbacks.lockAccountByUserId(params.userId, tm);
  const amount = Math.max(0, Math.trunc(params.creditCost));

  if (account.availableCredits < amount) {
    throw new BadRequestException(
      `积分不足，当前模型需要 ${amount} 积分，剩余 ${account.availableCredits} 积分`,
    );
  }

  account.availableCredits -= amount;
  account.reservedCredits += amount;
  const savedAccount = await accountRepository.save(account);

  const savedCharge = await chargeRepository.save(
    chargeRepository.create({
      userId: params.userId,
      clientRequestId: params.clientRequestId,
      sessionId: params.sessionId || null,
      modelId: params.modelId,
      billingMode: params.billingMode,
      unitCredits: amount,
      quantity: 1,
      totalCredits: amount,
      status: ChatCreditChargeStatus.RESERVED,
      ruleSnapshot: params.ruleSnapshot || null,
    }),
  );

  const ledgerBusinessType =
    params.businessType || CreditBusinessType.CHAT_MESSAGE;

  await ledgerRepository.save(
    ledgerRepository.create({
      userId: params.userId,
      accountId: savedAccount.id,
      type: CreditLedgerType.RESERVE,
      deltaAvailable: -amount,
      deltaReserved: amount,
      availableAfter: savedAccount.availableCredits,
      reservedAfter: savedAccount.reservedCredits,
      businessType: ledgerBusinessType,
      businessId: savedCharge.id,
      modelId: params.modelId,
      sessionId: params.sessionId || null,
      remark:
        String(ledgerBusinessType) === String(CreditBusinessType.API_GATEWAY)
          ? 'API 网关请求预占积分'
          : '聊天请求预占积分',
    }),
  );

  return {
    charge: toChatCreditChargeSummary(savedCharge),
    creditsSnapshot: toCreditsSnapshot(savedAccount),
  };
}

/**
 * 事务内执行预占积分的实际结算（CAPTURE），按差额多退少补
 */
export async function executeCaptureChatCharge(
  tm: EntityManager,
  callbacks: CreditTransactionCallbacks,
  params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    messageId?: string;
    totalCredits?: number;
    businessType?: CreditBusinessType | string;
  },
): Promise<ChatChargeResult> {
  const chargeRepository = tm.getRepository(ChatCreditCharge);
  const ledgerRepository = tm.getRepository(CreditLedger);
  const accountRepository = tm.getRepository(UserCreditAccount);

  const charge = await chargeRepository.findOne({
    where: { userId: params.userId, clientRequestId: params.clientRequestId },
  });
  if (!charge) {
    throw new BadRequestException('未找到待结算的积分记录');
  }

  if (charge.status === ChatCreditChargeStatus.CAPTURED) {
    const account = await callbacks.ensureAccount(params.userId, tm);
    return {
      charge: toChatCreditChargeSummary(charge),
      creditsSnapshot: toCreditsSnapshot(account),
    };
  }

  if (charge.status !== ChatCreditChargeStatus.RESERVED) {
    throw new BadRequestException('当前积分记录不可结算');
  }

  const account = await callbacks.lockAccountByUserId(params.userId, tm);
  const reservedCredits = charge.totalCredits;
  const actualCredits = Math.max(
    0,
    Math.trunc(params.totalCredits ?? reservedCredits),
  );

  if (account.reservedCredits < reservedCredits) {
    throw new BadRequestException('预占积分状态异常，无法完成结算');
  }

  const deltaAvailable = reservedCredits - actualCredits;
  account.reservedCredits -= reservedCredits;
  account.availableCredits += deltaAvailable;
  account.consumedCredits += actualCredits;
  const savedAccount = await accountRepository.save(account);

  charge.status = ChatCreditChargeStatus.CAPTURED;
  charge.unitCredits = actualCredits;
  charge.quantity = 1;
  charge.totalCredits = actualCredits;
  charge.sessionId = params.sessionId || charge.sessionId || null;
  charge.messageId = params.messageId || charge.messageId || null;
  charge.failureReason = null;
  const savedCharge = await chargeRepository.save(charge);

  const captureRemark =
    deltaAvailable > 0
      ? '按实际 token 结算，返还预占差额'
      : deltaAvailable < 0
        ? '按实际 token 结算，补扣预占差额'
        : '聊天请求积分结算';

  const captureBusinessType =
    params.businessType ||
    (typeof savedCharge.ruleSnapshot?.businessType === 'string'
      ? savedCharge.ruleSnapshot.businessType
      : CreditBusinessType.CHAT_MESSAGE);

  await ledgerRepository.save(
    ledgerRepository.create({
      userId: params.userId,
      accountId: savedAccount.id,
      type: CreditLedgerType.CAPTURE,
      deltaAvailable,
      deltaReserved: -reservedCredits,
      availableAfter: savedAccount.availableCredits,
      reservedAfter: savedAccount.reservedCredits,
      businessType: captureBusinessType,
      businessId: savedCharge.id,
      modelId: savedCharge.modelId,
      sessionId: savedCharge.sessionId || null,
      messageId: savedCharge.messageId || null,
      remark: captureRemark,
    }),
  );

  return {
    charge: toChatCreditChargeSummary(savedCharge),
    creditsSnapshot: toCreditsSnapshot(savedAccount),
  };
}

/**
 * 事务内释放预占积分（RELEASE），在请求失败或中止时全额返还
 */
export async function executeReleaseChatCharge(
  tm: EntityManager,
  callbacks: CreditTransactionCallbacks,
  params: {
    userId: string;
    clientRequestId: string;
    sessionId?: string;
    failureReason?: string;
    businessType?: CreditBusinessType | string;
  },
): Promise<ChatChargeResult> {
  const chargeRepository = tm.getRepository(ChatCreditCharge);
  const ledgerRepository = tm.getRepository(CreditLedger);
  const accountRepository = tm.getRepository(UserCreditAccount);

  const charge = await chargeRepository.findOne({
    where: { userId: params.userId, clientRequestId: params.clientRequestId },
  });
  if (!charge) {
    throw new BadRequestException('未找到待释放的积分记录');
  }

  if (
    charge.status === ChatCreditChargeStatus.RELEASED ||
    charge.status === ChatCreditChargeStatus.CAPTURED
  ) {
    const account = await callbacks.ensureAccount(params.userId, tm);
    return {
      charge: toChatCreditChargeSummary(charge),
      creditsSnapshot: toCreditsSnapshot(account),
    };
  }

  if (charge.status !== ChatCreditChargeStatus.RESERVED) {
    throw new BadRequestException('当前积分记录不可释放');
  }

  const account = await callbacks.lockAccountByUserId(params.userId, tm);
  if (account.reservedCredits < charge.totalCredits) {
    throw new BadRequestException('预占积分状态异常，无法释放');
  }

  account.reservedCredits -= charge.totalCredits;
  account.availableCredits += charge.totalCredits;
  const savedAccount = await accountRepository.save(account);

  charge.status = ChatCreditChargeStatus.RELEASED;
  charge.sessionId = params.sessionId || charge.sessionId || null;
  charge.failureReason =
    params.failureReason ||
    charge.failureReason ||
    '聊天请求失败，释放预占积分';
  const savedCharge = await chargeRepository.save(charge);

  const releaseBusinessType =
    params.businessType ||
    (typeof savedCharge.ruleSnapshot?.businessType === 'string'
      ? savedCharge.ruleSnapshot.businessType
      : CreditBusinessType.CHAT_MESSAGE);

  await ledgerRepository.save(
    ledgerRepository.create({
      userId: params.userId,
      accountId: savedAccount.id,
      type: CreditLedgerType.RELEASE,
      deltaAvailable: savedCharge.totalCredits,
      deltaReserved: -savedCharge.totalCredits,
      availableAfter: savedAccount.availableCredits,
      reservedAfter: savedAccount.reservedCredits,
      businessType: releaseBusinessType,
      businessId: savedCharge.id,
      modelId: savedCharge.modelId,
      sessionId: savedCharge.sessionId || null,
      remark: savedCharge.failureReason || '聊天请求失败，释放预占积分',
    }),
  );

  return {
    charge: toChatCreditChargeSummary(savedCharge),
    creditsSnapshot: toCreditsSnapshot(savedAccount),
  };
}
