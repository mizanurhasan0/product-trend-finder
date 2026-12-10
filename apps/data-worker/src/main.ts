import { redisConnectionFromUrl, parseEncryptionKey } from "@gpi/config";
import { RedisQuotaTracker, createConnector } from "@gpi/connectors";
import { createDb, createPool } from "@gpi/db";
import {
  ALL_QUEUE_NAMES,
  DEFAULT_JOB_OPTIONS,
  QUEUE_NAMES,
  type AiReportJobData,
  type AlertsJobData,
  type CollectionJobData,
  type EmbeddingJobData,
  type NormalizationJobData,
  type ScoringJobData,
  type TrendDetectionJobData,
  type QueueName,
} from "@gpi/shared-types";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { createEmbeddingProvider, createLlmProvider } from "@gpi/ai";
import { processEmbeddings, processReport, type AiDeps } from "./ai.js";
import { processAlerts } from "./alerts.js";
import { createAnalyticsClient } from "./analytics-client.js";
import { processScoring, processTrendDetection, type AnalysisDeps } from "./analysis.js";
import { loadEnv } from "./env.js";
import { logger } from "./logger.js";
import { processCollection, processNormalization, type WorkerDeps } from "./processors.js";
import { syncSchedulers } from "./scheduler.js";

/**
 * Registered processors (queues without a processor are intentionally left unconsumed until the
 * phase that owns them): trend/youtube/marketplace collection, government import + product
 * normalization (both normalize raw observations).
 * Phase 4 adds trend-detection (calls the Python analytics engine) and scoring.
 * Phase 6 adds ai-report-generation (needs AI_PROVIDER) and embedding-generation (needs EMBEDDING_PROVIDER).
 * Phase 7 adds alerts (after every scoring run and normalization batch).
 */
const env = loadEnv();
const connection = redisConnectionFromUrl(env.REDIS_URL);
const redis = new Redis({ ...connection, maxRetriesPerRequest: null });
await redis.ping();

const pool = createPool(env.DATABASE_URL, 10);
const db = createDb(pool);

const queues = new Map<QueueName, Queue>(
  ALL_QUEUE_NAMES.map((n) => [
    n,
    new Queue(n, {
      connection,
      defaultJobOptions: { ...DEFAULT_JOB_OPTIONS, backoff: { ...DEFAULT_JOB_OPTIONS.backoff } },
    }),
  ]),
);

const deps: WorkerDeps = {
  db,
  logger,
  quota: new RedisQuotaTracker(redis),
  encryptionKey: env.CREDENTIAL_ENCRYPTION_KEY
    ? parseEncryptionKey(env.CREDENTIAL_ENCRYPTION_KEY)
    : undefined,
  createConnector,
  async enqueue(queue, name, data, jobId, opts) {
    await queues.get(queue)!.add(name, data, { ...opts, jobId }); // deterministic jobId = deduplication
  },
};

const analysisDeps: AnalysisDeps = {
  db,
  logger,
  analytics: createAnalyticsClient(env.ANALYTICS_URL, env.ANALYTICS_INTERNAL_TOKEN),
  enqueue: deps.enqueue,
};

const aiDeps: AiDeps = {
  db,
  logger,
  llm: createLlmProvider(env),
  embeddings: createEmbeddingProvider(env),
};

const opts = (concurrency: number) => ({ connection, concurrency });
const workers = [
  ...[
    QUEUE_NAMES.trendCollection,
    QUEUE_NAMES.youtubeCollection,
    QUEUE_NAMES.marketplaceCollection,
  ].map((q) => new Worker<CollectionJobData>(q, (job) => processCollection(deps, job), opts(1))),
  ...[QUEUE_NAMES.productNormalization, QUEUE_NAMES.governmentDataImport].map(
    (q) =>
      new Worker<NormalizationJobData | CollectionJobData>(
        q,
        async (job) => {
          if (!("rawObservationIds" in job.data)) return processCollection(deps, job as never);
          const result = await processNormalization(deps, job as never);
          // New prices may satisfy price-change alerts.
          await deps.enqueue(
            QUEUE_NAMES.alerts,
            "evaluate",
            {} satisfies AlertsJobData,
            `alerts-all-${Math.floor(Date.now() / 60_000)}`,
          );
          return result;
        },
        opts(env.WORKER_CONCURRENCY),
      ),
  ),
  new Worker<TrendDetectionJobData>(
    QUEUE_NAMES.trendDetection,
    (job) => processTrendDetection(analysisDeps, job),
    opts(1),
  ),
  new Worker<ScoringJobData>(
    QUEUE_NAMES.scoring,
    async (job) => {
      const result = await processScoring(analysisDeps, job);
      // Keep product embeddings in step with the catalogue (unchanged content is skipped by hash).
      if (aiDeps.embeddings && result.productIds.length)
        await deps.enqueue(
          QUEUE_NAMES.embeddingGeneration,
          "embed-products",
          { ownerType: "product", ownerIds: result.productIds } satisfies EmbeddingJobData,
          `embed-${job.id ?? Date.now()}`,
        );
      // Scores and trends changed: re-check every active alert (deduplicated per minute).
      await deps.enqueue(
        QUEUE_NAMES.alerts,
        "evaluate",
        {} satisfies AlertsJobData,
        `alerts-all-${Math.floor(Date.now() / 60_000)}`,
      );
      return result;
    },
    opts(1),
  ),
  new Worker<AlertsJobData>(
    QUEUE_NAMES.alerts,
    (job) => processAlerts({ db, logger }, job),
    opts(1),
  ),
  new Worker<AiReportJobData>(
    QUEUE_NAMES.aiReportGeneration,
    (job) => processReport(aiDeps, job),
    opts(2),
  ),
  new Worker<EmbeddingJobData>(
    QUEUE_NAMES.embeddingGeneration,
    (job) => processEmbeddings(aiDeps, job),
    opts(1),
  ),
];
for (const w of workers) {
  w.on("failed", (job, err) =>
    logger.error("job failed", {
      queue: w.name,
      jobId: job?.id,
      attempt: job?.attemptsMade,
      error: err.message,
    }),
  );
  w.on("error", (err) => logger.error("worker error", { queue: w.name, error: err.message }));
}
logger.info("worker started", {
  ai: { llm: aiDeps.llm?.model ?? "disabled", embeddings: aiDeps.embeddings?.model ?? "disabled" },
  processors: workers.map((w) => w.name),
  unconsumedQueues: ALL_QUEUE_NAMES.filter((q) => !workers.some((w) => w.name === q)),
});

const syncOnce = () =>
  syncSchedulers(db, queues, logger, env.TREND_DETECTION_CRON).catch((e: unknown) =>
    logger.error("scheduler sync failed", { error: String(e) }),
  );
await syncOnce();
const timer = setInterval(() => void syncOnce(), env.SCHEDULER_SYNC_SECONDS * 1000);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("shutting down", { signal });
  clearInterval(timer);
  // Stop taking jobs and wait for in-flight ones to finish.
  await Promise.all(workers.map((w) => w.close()));
  await Promise.all([...queues.values()].map((q) => q.close()));
  await pool.end();
  await redis.quit().catch(() => redis.disconnect());
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
