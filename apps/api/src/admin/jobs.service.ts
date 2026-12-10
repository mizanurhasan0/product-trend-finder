import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { collectionJobs, dataSources } from "@gpi/db";
import { ALL_QUEUE_NAMES, collectionQueueFor, type CollectionJobData } from "@gpi/shared-types";
import type { JobsQuery } from "@gpi/validation";
import { and, desc, eq, sql } from "drizzle-orm";
import { Redis } from "ioredis";
import { AuditService } from "../audit/audit.service.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { HealthService } from "../health/health.service.js";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { REDIS } from "../redis/redis.module.js";
import { RedisQuotaTracker, DESCRIPTORS } from "@gpi/connectors";

@Injectable()
export class JobsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(QUEUES) private readonly queues: QueueRegistry,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly health: HealthService,
    private readonly audit: AuditService,
  ) {}

  async list(q: JobsQuery) {
    const where = and(
      q.status ? eq(collectionJobs.status, q.status) : undefined,
      q.source ? eq(dataSources.key, q.source) : undefined,
    );
    const [{ total }] = (await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(collectionJobs)
      .innerJoin(dataSources, eq(dataSources.id, collectionJobs.dataSourceId))
      .where(where)) as [{ total: number }];
    const items = await this.db
      .select({
        id: collectionJobs.id,
        source: dataSources.key,
        queue: collectionJobs.queue,
        status: collectionJobs.status,
        params: collectionJobs.params,
        itemsCollected: collectionJobs.itemsCollected,
        error: collectionJobs.error,
        createdAt: collectionJobs.createdAt,
        startedAt: collectionJobs.startedAt,
        finishedAt: collectionJobs.finishedAt,
      })
      .from(collectionJobs)
      .innerJoin(dataSources, eq(dataSources.id, collectionJobs.dataSourceId))
      .where(where)
      .orderBy(desc(collectionJobs.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return {
      items,
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
      },
    };
  }

  /** Re-queues a failed collection as a NEW job so history stays intact. Dataset imports cannot be retried (re-upload instead). */
  async retry(id: string, userId: string) {
    const [job] = await this.db
      .select({ job: collectionJobs, key: dataSources.key })
      .from(collectionJobs)
      .innerJoin(dataSources, eq(dataSources.id, collectionJobs.dataSourceId))
      .where(eq(collectionJobs.id, id));
    if (!job) throw new NotFoundException("Job not found");
    if (job.job.status !== "failed")
      throw new BadRequestException(
        `Only failed jobs can be retried (this one is ${job.job.status})`,
      );
    const p = job.job.params as {
      country?: string;
      keywords?: string[];
      startDate?: string | null;
      endDate?: string | null;
      kind?: string;
    };
    if (p.kind === "dataset_import" || !p.country || !p.keywords)
      throw new BadRequestException("This job cannot be retried; upload the dataset again");

    const queueName = collectionQueueFor(job.key);
    const [fresh] = await this.db
      .insert(collectionJobs)
      .values({
        dataSourceId: job.job.dataSourceId,
        countryId: job.job.countryId,
        queue: queueName,
        params: job.job.params,
        requestedBy: userId,
      })
      .returning();
    const data: CollectionJobData = {
      collectionJobId: fresh!.id,
      sourceKey: job.key,
      country: p.country,
      keywords: p.keywords,
      ...(p.startDate ? { startDate: p.startDate } : {}),
      ...(p.endDate ? { endDate: p.endDate } : {}),
    };
    await this.queues.get(queueName)!.add("collect", data, { jobId: `collect-${fresh!.id}` });
    await this.audit.log({
      action: "admin.job.retry",
      userId,
      entityType: "collection_job",
      entityId: fresh!.id,
      metadata: { retryOf: id },
    });
    return { jobId: fresh!.id, retryOf: id };
  }

  async systemHealth() {
    const report = await this.health.check();
    const quota = new RedisQuotaTracker(this.redis);
    const queues = await Promise.all(
      ALL_QUEUE_NAMES.map(async (name) => {
        const q = this.queues.get(name)!;
        const [counts, workers] = await Promise.all([
          q.getJobCounts("waiting", "active", "delayed", "failed", "completed"),
          q
            .getWorkers()
            .then((w) => w.length)
            .catch(() => 0),
        ]);
        return { name, ...counts, workers };
      }),
    );
    const sources = await Promise.all(
      DESCRIPTORS.filter((d) => d.mode === "live").map(async (d) => ({
        key: d.key,
        quotaUsedToday: await quota.used(d.key),
      })),
    );
    return { ...report, queues, sources };
  }
}
