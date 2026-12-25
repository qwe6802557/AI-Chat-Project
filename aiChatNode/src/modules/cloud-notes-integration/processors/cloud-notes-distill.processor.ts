import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import {
  buildDistillUserJobId,
  buildIsoWeekKey,
  CLOUD_NOTES_DISTILL_DEFAULT_CRON,
  CLOUD_NOTES_DISTILL_JOB_SCAN,
  CLOUD_NOTES_DISTILL_JOB_USER,
  CLOUD_NOTES_DISTILL_QUEUE,
  CLOUD_NOTES_DISTILL_SCHEDULER_ID,
  CLOUD_NOTES_DISTILL_TIMEZONE,
  type CloudNotesDistillUserJobData,
} from '../constants/cloud-notes-distill.constants';
import { CloudNotesMemoryDistillerService } from '../services/cloud-notes-memory-distiller.service';

/**
 * Memory Vault → Cloud-Notes 热冷记忆分层周度蒸馏后台消费器（仅在 all / worker 进程挂载）
 */
@Processor(CLOUD_NOTES_DISTILL_QUEUE, {
  concurrency: 1,
})
export class CloudNotesDistillProcessor
  extends WorkerHost
  implements OnModuleInit
{
  private readonly logger = new Logger(CloudNotesDistillProcessor.name);

  constructor(
    @InjectQueue(CLOUD_NOTES_DISTILL_QUEUE)
    private readonly distillQueue: Queue,
    private readonly distillerService: CloudNotesMemoryDistillerService,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.distillQueue.upsertJobScheduler(
        CLOUD_NOTES_DISTILL_SCHEDULER_ID,
        {
          pattern: CLOUD_NOTES_DISTILL_DEFAULT_CRON,
          tz: CLOUD_NOTES_DISTILL_TIMEZONE,
        },
        {
          name: CLOUD_NOTES_DISTILL_JOB_SCAN,
          data: {},
          opts: {
            removeOnComplete: 20,
            removeOnFail: 20,
          },
        },
      );
      this.logger.log(
        `[CloudNotesDistill] 已注册周度记忆自动蒸馏调度器 (${CLOUD_NOTES_DISTILL_DEFAULT_CRON} ${CLOUD_NOTES_DISTILL_TIMEZONE})`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `[CloudNotesDistill] 注册周度调度器失败（不影响手动触发）: ${msg}`,
      );
    }
  }

  async process(
    job: Job<CloudNotesDistillUserJobData | Record<string, never>>,
  ): Promise<unknown> {
    if (job.name === CLOUD_NOTES_DISTILL_JOB_SCAN) {
      const weekKey = buildIsoWeekKey(new Date());
      const userIds = await this.distillerService.listDueAutoDistillUsers();
      let enqueued = 0;

      for (const userId of userIds) {
        const jobId = buildDistillUserJobId(userId, weekKey);
        await this.distillQueue.add(
          CLOUD_NOTES_DISTILL_JOB_USER,
          { userId, weekKey, days: 7 },
          {
            jobId,
            attempts: 2,
            backoff: { type: 'exponential', delay: 30_000 },
            removeOnComplete: 30,
            removeOnFail: 30,
          },
        );
        enqueued += 1;
      }

      this.logger.log(
        `[CloudNotesDistill] 周度扫描完成: week=${weekKey}, enqueued=${enqueued}`,
      );
      return { weekKey, enqueued };
    }

    if (job.name === CLOUD_NOTES_DISTILL_JOB_USER) {
      const payload = job.data as CloudNotesDistillUserJobData;
      if (!payload?.userId) {
        return { skipped: true };
      }
      return this.distillerService.distillUserMemoryToCloudNotes(
        payload.userId,
        {
          days: payload.days ?? 7,
          dryRun: false,
        },
      );
    }

    return { ignored: job.name };
  }
}
