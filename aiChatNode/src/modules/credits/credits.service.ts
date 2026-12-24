import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not, Repository } from 'typeorm';
import { ChatCreditCharge } from './entities/chat-credit-charge.entity';
import { CreditLedger } from './entities/credit-ledger.entity';
import { UserCreditAccount } from './entities/user-credit-account.entity';
import {
  type ChatChargeResult,
  type CreditTransactionCallbacks,
  executeCaptureChatCharge,
  executeReleaseChatCharge,
  executeReserveChatCharge,
} from './helpers/credit-chat-charge.helper';
import {
  isPgUniqueConstraintError,
  toCreditsSnapshot,
  toRecentCreditLedgerItem,
} from './helpers/credit-ledger-mapper.helper';
import {
  CreditBusinessType,
  CreditLedgerType,
  type RecentCreditLedgerItem,
  type RecentCreditLedgerPage,
  type UserCreditsSnapshot,
} from './types/credits.types';

@Injectable()
export class CreditsService {
  private readonly logger = new Logger(CreditsService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(UserCreditAccount)
    private readonly userCreditAccountRepository: Repository<UserCreditAccount>,
    @InjectRepository(CreditLedger)
    private readonly creditLedgerRepository: Repository<CreditLedger>,
    @InjectRepository(ChatCreditCharge)
    private readonly chatCreditChargeRepository: Repository<ChatCreditCharge>,
  ) {}

  private getAccountRepository(
    manager?: EntityManager,
  ): Repository<UserCreditAccount> {
    return manager
      ? manager.getRepository(UserCreditAccount)
      : this.userCreditAccountRepository;
  }

  private getLedgerRepository(
    manager?: EntityManager,
  ): Repository<CreditLedger> {
    return manager
      ? manager.getRepository(CreditLedger)
      : this.creditLedgerRepository;
  }

  private getChargeCallbacks(): CreditTransactionCallbacks {
    return {
      ensureAccount: (userId, tm) => this.ensureAccount(userId, undefined, tm),
      lockAccountByUserId: (userId, tm) => this.lockAccountByUserId(userId, tm),
    };
  }

  private async runInTransaction<T>(
    manager: EntityManager | undefined,
    callback: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (manager) {
      return callback(manager);
    }
    return this.dataSource.transaction(callback);
  }

  private async lockAccountByUserId(
    userId: string,
    manager: EntityManager,
  ): Promise<UserCreditAccount> {
    await this.ensureAccount(userId, undefined, manager);

    const account = await manager
      .getRepository(UserCreditAccount)
      .createQueryBuilder('account')
      .setLock('pessimistic_write')
      .where('account.userId = :userId', { userId })
      .getOne();

    if (!account) {
      throw new BadRequestException('用户积分账户不存在');
    }
    return account;
  }

  /**
   * 确保用户积分账户存在；首次创建时可附带初始赠送积分并写入 GRANT 流水
   */
  async ensureAccount(
    userId: string,
    options?: {
      initialCredits?: number;
      businessType?: CreditBusinessType | string;
      businessId?: string;
      remark?: string;
    },
    manager?: EntityManager,
  ): Promise<UserCreditAccount> {
    const accountRepository = this.getAccountRepository(manager);
    const ledgerRepository = this.getLedgerRepository(manager);

    const existingAccount = await accountRepository.findOne({
      where: { userId },
    });
    if (existingAccount) return existingAccount;

    const initialCredits = Math.max(0, options?.initialCredits ?? 0);
    const account = accountRepository.create({
      userId,
      availableCredits: initialCredits,
      reservedCredits: 0,
      consumedCredits: 0,
    });

    try {
      const savedAccount = await accountRepository.save(account);
      if (initialCredits > 0) {
        await ledgerRepository.save(
          ledgerRepository.create({
            userId,
            accountId: savedAccount.id,
            type: CreditLedgerType.GRANT,
            deltaAvailable: initialCredits,
            deltaReserved: 0,
            availableAfter: savedAccount.availableCredits,
            reservedAfter: savedAccount.reservedCredits,
            businessType: options?.businessType || CreditBusinessType.SYSTEM,
            businessId: options?.businessId || null,
            remark: options?.remark || null,
          }),
        );
      }
      return savedAccount;
    } catch (error) {
      if (!isPgUniqueConstraintError(error)) {
        throw error;
      }
      const fallbackAccount = await accountRepository.findOne({
        where: { userId },
      });
      if (fallbackAccount) return fallbackAccount;
      throw error;
    }
  }

  /**
   * 获取用户当前积分快照（旧用户无账户时自动补齐零余额账户）
   */
  async getSnapshotForUser(
    userId: string,
    manager?: EntityManager,
  ): Promise<UserCreditsSnapshot> {
    const account = await this.ensureAccount(userId, undefined, manager);
    return toCreditsSnapshot(account);
  }

  /**
   * 显式赠送积分（注册赠送或运营补偿）
   */
  async grantCredits(
    params: {
      userId: string;
      amount: number;
      businessType: CreditBusinessType | string;
      businessId?: string;
      remark?: string;
    },
    manager?: EntityManager,
  ): Promise<UserCreditsSnapshot> {
    const amount = Math.max(0, Math.trunc(params.amount));
    const accountRepository = this.getAccountRepository(manager);
    const ledgerRepository = this.getLedgerRepository(manager);

    const account = await this.ensureAccount(params.userId, undefined, manager);
    if (amount === 0) return toCreditsSnapshot(account);

    account.availableCredits += amount;
    const savedAccount = await accountRepository.save(account);

    await ledgerRepository.save(
      ledgerRepository.create({
        userId: params.userId,
        accountId: savedAccount.id,
        type: CreditLedgerType.GRANT,
        deltaAvailable: amount,
        deltaReserved: 0,
        availableAfter: savedAccount.availableCredits,
        reservedAfter: savedAccount.reservedCredits,
        businessType: params.businessType,
        businessId: params.businessId || null,
        remark: params.remark || null,
      }),
    );

    this.logger.log(
      `积分赠送成功: userId=${params.userId}, amount=${amount}, businessType=${params.businessType}`,
    );
    return toCreditsSnapshot(savedAccount);
  }

  /**
   * 为对话或 API 网关请求预占积分
   */
  async reserveChatCharge(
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
    manager?: EntityManager,
  ): Promise<ChatChargeResult> {
    return this.runInTransaction(manager, (tm) =>
      executeReserveChatCharge(tm, this.getChargeCallbacks(), params),
    );
  }

  /**
   * 结算预占积分并按实际用量多退少补
   */
  async captureChatCharge(
    params: {
      userId: string;
      clientRequestId: string;
      sessionId?: string;
      messageId?: string;
      totalCredits?: number;
      businessType?: CreditBusinessType | string;
    },
    manager?: EntityManager,
  ): Promise<ChatChargeResult> {
    return this.runInTransaction(manager, (tm) =>
      executeCaptureChatCharge(tm, this.getChargeCallbacks(), params),
    );
  }

  /**
   * 请求失败或中止时全额释放预占积分
   */
  async releaseChatCharge(
    params: {
      userId: string;
      clientRequestId: string;
      sessionId?: string;
      failureReason?: string;
      businessType?: CreditBusinessType | string;
    },
    manager?: EntityManager,
  ): Promise<ChatChargeResult> {
    return this.runInTransaction(manager, (tm) =>
      executeReleaseChatCharge(tm, this.getChargeCallbacks(), params),
    );
  }

  /**
   * 直接扣减积分（生图、语音、PPT 等一次性扣费业务）
   */
  async deductDirectCredits(
    params: {
      userId: string;
      amount: number;
      businessType: CreditBusinessType | string;
      businessId?: string;
      modelId?: string;
      remark?: string;
    },
    manager?: EntityManager,
  ): Promise<UserCreditsSnapshot> {
    const amount = Math.max(0, Math.trunc(params.amount));
    return this.runInTransaction(manager, async (tm) => {
      const accountRepository = this.getAccountRepository(tm);
      const ledgerRepository = this.getLedgerRepository(tm);
      const account = await this.lockAccountByUserId(params.userId, tm);

      if (amount > 0 && account.availableCredits < amount) {
        throw new BadRequestException(
          `积分不足，本次需要 ${amount} 积分，剩余 ${account.availableCredits} 积分`,
        );
      }

      account.availableCredits -= amount;
      account.consumedCredits += amount;
      const savedAccount = await accountRepository.save(account);

      if (amount > 0) {
        await ledgerRepository.save(
          ledgerRepository.create({
            userId: params.userId,
            accountId: savedAccount.id,
            type: CreditLedgerType.CAPTURE,
            deltaAvailable: -amount,
            deltaReserved: 0,
            availableAfter: savedAccount.availableCredits,
            reservedAfter: savedAccount.reservedCredits,
            businessType: params.businessType,
            businessId: params.businessId || null,
            modelId: params.modelId || null,
            remark: params.remark || null,
          }),
        );
      }
      return toCreditsSnapshot(savedAccount);
    });
  }

  /**
   * 直接退还积分（生图、语音、PPT 等失败回滚）
   */
  async refundDirectCredits(
    params: {
      userId: string;
      amount: number;
      businessType: CreditBusinessType | string;
      businessId?: string;
      modelId?: string;
      remark?: string;
    },
    manager?: EntityManager,
  ): Promise<UserCreditsSnapshot> {
    const amount = Math.max(0, Math.trunc(params.amount));
    if (amount === 0) {
      return this.getSnapshotForUser(params.userId, manager);
    }
    return this.runInTransaction(manager, async (tm) => {
      const accountRepository = this.getAccountRepository(tm);
      const ledgerRepository = this.getLedgerRepository(tm);
      const account = await this.lockAccountByUserId(params.userId, tm);

      account.availableCredits += amount;
      account.consumedCredits = Math.max(0, account.consumedCredits - amount);
      const savedAccount = await accountRepository.save(account);

      await ledgerRepository.save(
        ledgerRepository.create({
          userId: params.userId,
          accountId: savedAccount.id,
          type: CreditLedgerType.REFUND,
          deltaAvailable: amount,
          deltaReserved: 0,
          availableAfter: savedAccount.availableCredits,
          reservedAfter: savedAccount.reservedCredits,
          businessType: params.businessType,
          businessId: params.businessId || null,
          modelId: params.modelId || null,
          remark: params.remark || null,
        }),
      );
      return toCreditsSnapshot(savedAccount);
    });
  }

  /**
   * 分页查询用户近期积分流水（过滤 RESERVE 内部预占项）
   */
  async getRecentLedgerForUser(
    userId: string,
    page: number = 1,
    pageSize: number = 10,
  ): Promise<RecentCreditLedgerPage> {
    const effectivePage = Math.max(1, Math.trunc(page));
    const effectivePageSize = Math.min(Math.max(1, Math.trunc(pageSize)), 20);
    await this.ensureAccount(userId);

    const [ledgers, total] = await this.creditLedgerRepository.findAndCount({
      where: {
        userId,
        type: Not(CreditLedgerType.RESERVE),
      },
      order: { createdAt: 'DESC' },
      skip: (effectivePage - 1) * effectivePageSize,
      take: effectivePageSize,
    });

    const items = ledgers
      .map((ledger) => toRecentCreditLedgerItem(ledger))
      .filter((item): item is RecentCreditLedgerItem => Boolean(item));

    return {
      items,
      total,
      page: effectivePage,
      pageSize: effectivePageSize,
      hasMore: effectivePage * effectivePageSize < total,
    };
  }
}
