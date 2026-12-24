import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Repository } from 'typeorm';
import { promises as fs } from 'node:fs';
import { resolveAppProcessRole } from '../../../common/utils/process-role.util';
import { ChatAttachment } from '../../chat/entities/chat-attachment.entity';
import { FILE_LIMITS } from '../types/files.types';
import { FileUrlSignerService } from './file-url-signer.service';

/**
 * 超期未绑定孤儿附件定时回收服务
 */
@Injectable()
export class FileOrphanCleanupService {
  private readonly logger = new Logger(FileOrphanCleanupService.name);
  private initialTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(ChatAttachment)
    private readonly attachmentRepository: Repository<ChatAttachment>,
    private readonly urlSigner: FileUrlSignerService,
  ) {}

  /** 在非 Worker 进程中启动周期清理任务 */
  startSchedule(): void {
    if (resolveAppProcessRole() === 'worker') {
      return;
    }
    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;
      void this.cleanupOrphanAttachments();
    }, 45 * 1000);
    this.initialTimer.unref();

    this.intervalTimer = setInterval(() => {
      void this.cleanupOrphanAttachments();
    }, FILE_LIMITS.ORPHAN_CLEANUP_INTERVAL_MS);
    this.intervalTimer.unref();
  }

  /** 清理定时器句柄 */
  stopSchedule(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  private formatError(err: unknown): string {
    if (err instanceof Error) return err.message;
    if (typeof err === 'string') return err;
    try {
      return JSON.stringify(err) || '未知异常';
    } catch {
      return '未知异常';
    }
  }

  /** 清理超过 24 小时仍未绑定到任何消息的孤儿附件 */
  async cleanupOrphanAttachments(
    maxAgeMs = FILE_LIMITS.ORPHAN_ATTACHMENT_TTL_MS,
  ): Promise<{ deletedRecords: number; unlinkedFiles: number }> {
    try {
      const cutoff = new Date(Date.now() - Math.max(60_000, maxAgeMs));
      const orphans = await this.attachmentRepository.find({
        where: {
          messageId: IsNull(),
          createdAt: LessThan(cutoff),
        },
        take: FILE_LIMITS.ORPHAN_CLEANUP_BATCH_SIZE,
      });

      if (orphans.length === 0) {
        return { deletedRecords: 0, unlinkedFiles: 0 };
      }

      let unlinkedFiles = 0;
      for (const orphan of orphans) {
        if (!orphan.storagePath) continue;
        const absolutePath = this.urlSigner.resolveAbsolutePath(
          orphan.storagePath,
        );
        try {
          await fs.unlink(absolutePath);
          unlinkedFiles += 1;
        } catch (err: unknown) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code !== 'ENOENT') {
            this.logger.warn(
              `[孤儿附件清理] 删除磁盘文件失败(${orphan.storagePath}): ${this.formatError(err)}`,
            );
          }
        }
      }

      const deleteResult = await this.attachmentRepository.delete({
        id: In(orphans.map((o) => o.id)),
        messageId: IsNull(),
      });
      const deletedRecords = Number(deleteResult.affected ?? 0);

      if (deletedRecords > 0 || unlinkedFiles > 0) {
        this.logger.log(
          `[孤儿附件清理] 已回收 ${deletedRecords} 条超期未绑定记录，释放物理文件 ${unlinkedFiles} 个`,
        );
      }

      return { deletedRecords, unlinkedFiles };
    } catch (err: unknown) {
      this.logger.warn(`[孤儿附件清理] 执行异常: ${this.formatError(err)}`);
      return { deletedRecords: 0, unlinkedFiles: 0 };
    }
  }
}
