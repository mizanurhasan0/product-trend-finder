import { countries, dataSources, type Database } from "@gpi/db";
import {
  collectionQueueFor,
  QUEUE_NAMES,
  type CollectionJobData,
  type QueueName,
  type TrendDetectionJobData,
} from "@gpi/shared-types";
import type { Queue } from "bullmq";
import { eq } from "drizzle-orm";
import type { Logger } from "@gpi/connectors";

export interface ScheduleConfig {
  cron: string;
  country: string;
  keywords: string[];
}

export function readSchedule(config: Record<string, unknown>): ScheduleConfig | null {
  const s = config.schedule as Partial<ScheduleConfig> | undefined;
  if (
    !s ||
    typeof s.cron !== "string" ||
    typeof s.country !== "string" ||
    !Array.isArray(s.keywords) ||
    s.keywords.length === 0
  )
    return null;
  return { cron: s.cron, country: s.country, keywords: s.keywords.map(String) };
}

/**
 * Keeps BullMQ job schedulers in step with data_sources: enabled sources with a `schedule` config
 * get one repeatable job; anything else has its scheduler removed. Safe to run repeatedly.
 */
export async function syncSchedulers(
  db: Database,
  queues: Map<QueueName, Queue>,
  logger: Logger,
  trendCron?: string,
): Promise<void> {
  const sources = await db.select().from(dataSources).where(eq(dataSources.status, "enabled"));
  const wanted = new Map<string, { queue: Queue; schedule: ScheduleConfig; sourceKey: string }>();
  for (const s of sources) {
    const schedule = readSchedule(s.config);
    const queue = queues.get(collectionQueueFor(s.key));
    if (schedule && queue) wanted.set(`schedule:${s.key}`, { queue, schedule, sourceKey: s.key });
  }

  for (const [id, w] of wanted) {
    const data: CollectionJobData = {
      sourceKey: w.sourceKey,
      country: w.schedule.country,
      keywords: w.schedule.keywords,
    };
    await w.queue.upsertJobScheduler(
      id,
      { pattern: w.schedule.cron },
      { name: "scheduled-collection", data },
    );
  }
  // Nightly trend detection + scoring per enabled country: evidence ages even when no new data arrives.
  const trendQueue = queues.get(QUEUE_NAMES.trendDetection);
  const wantedTrend = new Set<string>();
  if (trendCron && trendQueue) {
    for (const c of await db
      .select({ code: countries.code })
      .from(countries)
      .where(eq(countries.enabled, true))) {
      const id = `schedule:trend-detection:${c.code}`;
      wantedTrend.add(id);
      const data: TrendDetectionJobData = { country: c.code, thenScore: true };
      await trendQueue.upsertJobScheduler(
        id,
        { pattern: trendCron },
        { name: "scheduled-detection", data },
      );
    }
  }
  for (const queue of queues.values()) {
    for (const sched of await queue.getJobSchedulers()) {
      if (
        sched.key.startsWith("schedule:") &&
        !wanted.has(sched.key) &&
        !wantedTrend.has(sched.key)
      ) {
        await queue.removeJobScheduler(sched.key);
        logger.info("removed stale scheduler", { key: sched.key });
      }
    }
  }
  logger.info("schedulers synced", { active: wanted.size, trendDetection: wantedTrend.size });
}
