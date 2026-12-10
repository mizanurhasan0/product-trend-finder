import {
  ConnectorConfigError,
  ConnectorUnsupportedError,
  QuotaExceededError,
  dedupeRaw,
  type DataConnector,
  type ConnectorContext,
  type Logger,
  type QuotaTracker,
} from "@gpi/connectors";
import { decryptJson } from "@gpi/config";
import {
  collectionJobs,
  dataSources,
  sourceCredentials,
  loadRaw,
  normalizeRawObservations,
  storeRawObservations,
  type Database,
} from "@gpi/db";
import {
  normalizationQueueFor,
  QUEUE_NAMES,
  trendDetectionRequest,
  type CollectionJobData,
  type NormalizationJobData,
  type TrendDetectionJobData,
  type QueueName,
} from "@gpi/shared-types";
import { UnrecoverableError, type JobsOptions } from "bullmq";
import { eq } from "drizzle-orm";

export interface WorkerDeps {
  db: Database;
  quota: QuotaTracker;
  logger: Logger;
  /** 32-byte key for source credentials; absent means credentialed sources cannot run. */
  encryptionKey: Buffer | undefined;
  enqueue(
    queue: QueueName,
    name: string,
    data: unknown,
    jobId: string,
    opts?: JobsOptions,
  ): Promise<void>;
  createConnector(key: string, ctx: ConnectorContext): DataConnector;
}

/** The slice of a BullMQ job the processors rely on (lets tests pass plain objects). */
export interface JobLike<T> {
  id?: string | undefined;
  data: T;
  attemptsMade: number;
  opts: { attempts?: number };
}

const NORMALIZE_BATCH = 500;

/** Errors where retrying cannot help: bad config, unsupported source, exhausted daily quota. */
function isTerminal(err: unknown): boolean {
  return (
    err instanceof ConnectorConfigError ||
    err instanceof ConnectorUnsupportedError ||
    err instanceof QuotaExceededError ||
    err instanceof UnrecoverableError
  );
}

async function loadCredentials(
  deps: WorkerDeps,
  dataSourceId: string,
): Promise<Record<string, string>> {
  const rows = await deps.db
    .select()
    .from(sourceCredentials)
    .where(eq(sourceCredentials.dataSourceId, dataSourceId));
  if (rows.length === 0) return {};
  if (!deps.encryptionKey)
    throw new ConnectorConfigError(
      "CREDENTIAL_ENCRYPTION_KEY is not set; cannot decrypt source credentials",
    );
  return Object.assign(
    {},
    ...rows.map((r) =>
      decryptJson<Record<string, string>>(r.encryptedPayload, deps.encryptionKey!),
    ),
  );
}

export async function processCollection(
  deps: WorkerDeps,
  job: JobLike<CollectionJobData>,
): Promise<{ stored: number; duplicates: number }> {
  const { sourceKey, country, keywords } = job.data;
  const [source] = await deps.db.select().from(dataSources).where(eq(dataSources.key, sourceKey));
  if (!source) throw new UnrecoverableError(`Unknown data source "${sourceKey}"`);

  // Scheduler-created jobs have no row yet; manual ones were created by the API.
  let jobId = job.data.collectionJobId;
  if (!jobId) {
    const [row] = await deps.db
      .insert(collectionJobs)
      .values({
        dataSourceId: source.id,
        queue: normalizationQueueFor(sourceKey),
        params: { country, keywords, scheduled: true },
      })
      .returning({ id: collectionJobs.id });
    jobId = row!.id;
  }
  await deps.db
    .update(collectionJobs)
    .set({ status: "running", startedAt: new Date(), error: null })
    .where(eq(collectionJobs.id, jobId));

  try {
    if (source.status !== "enabled")
      throw new ConnectorConfigError(`Source "${sourceKey}" is ${source.status}; enable it first`);
    const connector = deps.createConnector(sourceKey, {
      config: source.config,
      credentials: await loadCredentials(deps, source.id),
      quota: deps.quota,
      logger: deps.logger,
    });
    await connector.connect();
    const raw = dedupeRaw(
      await connector.fetchData({
        country,
        keywords,
        ...(job.data.startDate ? { startDate: new Date(job.data.startDate) } : {}),
        ...(job.data.endDate ? { endDate: new Date(job.data.endDate) } : {}),
      }),
    );
    const { insertedIds, duplicates } = await storeRawObservations(deps.db, {
      dataSourceId: source.id,
      collectionJobId: jobId,
      records: raw,
    });

    for (let i = 0; i < insertedIds.length; i += NORMALIZE_BATCH) {
      const data: NormalizationJobData = {
        sourceKey,
        rawObservationIds: insertedIds.slice(i, i + NORMALIZE_BATCH),
      };
      await deps.enqueue(
        normalizationQueueFor(sourceKey),
        "normalize",
        data,
        `norm-${jobId}-${i / NORMALIZE_BATCH}`,
      );
    }
    await deps.db
      .update(collectionJobs)
      .set({ status: "succeeded", finishedAt: new Date(), itemsCollected: insertedIds.length })
      .where(eq(collectionJobs.id, jobId));
    deps.logger.info("collection finished", {
      sourceKey,
      jobId,
      stored: insertedIds.length,
      duplicates,
    });
    return { stored: insertedIds.length, duplicates };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const final = isTerminal(err) || job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await deps.db
      .update(collectionJobs)
      .set(
        final
          ? { status: "failed", finishedAt: new Date(), error: message }
          : { status: "queued", error: `attempt ${job.attemptsMade + 1} failed: ${message}` },
      )
      .where(eq(collectionJobs.id, jobId));
    deps.logger.error("collection failed", { sourceKey, jobId, final, error: message });
    throw isTerminal(err) && !(err instanceof UnrecoverableError)
      ? new UnrecoverableError(message)
      : err;
  }
}

export async function processNormalization(deps: WorkerDeps, job: JobLike<NormalizationJobData>) {
  const result = await normalizeRawObservations(deps.db, {
    sourceKey: job.data.sourceKey,
    rawObservationIds: job.data.rawObservationIds,
    quota: deps.quota,
  });
  if (result.failures.length > 0) {
    deps.logger.warn("some raw observations failed to normalize", {
      sourceKey: job.data.sourceKey,
      failed: result.failures.length,
      first: result.failures[0],
    });
    // Nothing processed at all = systemic problem: let BullMQ retry. Partial failures are logged, not looped forever.
    if (result.rawProcessed === 0)
      throw new Error(
        `Normalization failed for all ${result.failures.length} observations: ${result.failures[0]!.error}`,
      );
  }
  if (result.observationsWritten > 0) {
    // Coalesced per country: many batches from one import trigger a single analysis run.
    const rows = await loadRaw(deps.db, job.data.rawObservationIds);
    for (const code of new Set(rows.map((r) => r.countryCode))) {
      const req = trendDetectionRequest(code);
      await deps.enqueue(
        QUEUE_NAMES.trendDetection,
        "detect",
        { country: code, thenScore: true } satisfies TrendDetectionJobData,
        req.jobId,
        req.opts,
      );
    }
  }
  deps.logger.info("normalization finished", {
    sourceKey: job.data.sourceKey,
    ...result,
    failures: result.failures.length,
  });
  return { ...result, failures: result.failures.length };
}
