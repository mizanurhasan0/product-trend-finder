import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CREDENTIAL_KEY_VERSION, decryptJson, encryptJson, parseEncryptionKey } from "@gpi/config";
import {
  DEMO_SOURCE_KEYS,
  DESCRIPTORS,
  RedisQuotaTracker,
  createConnector,
  getDescriptor,
  getProfile,
  hashPayload,
  type ConnectorDescriptor,
} from "@gpi/connectors";
import {
  collectionJobs,
  dataSources,
  sourceCredentials,
  storeRawObservations,
  countries,
} from "@gpi/db";
import {
  collectionQueueFor,
  normalizationQueueFor,
  type CollectionJobData,
  type NormalizationJobData,
} from "@gpi/shared-types";
import type {
  CollectInput,
  CredentialsInput,
  ImportInput,
  UpsertSourceInput,
} from "@gpi/validation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Redis } from "ioredis";
import { AuditService } from "../audit/audit.service.js";
import type { Env } from "../config/env.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { REDIS } from "../redis/redis.module.js";

type DataSource = typeof dataSources.$inferSelect;

@Injectable()
export class SourcesService {
  private readonly quota: RedisQuotaTracker;

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(REDIS) redis: Redis,
    @Inject(QUEUES) private readonly queues: QueueRegistry,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.quota = new RedisQuotaTracker(redis);
  }

  private descriptor(key: string): ConnectorDescriptor {
    const d = getDescriptor(key);
    if (!d) throw new NotFoundException(`Unknown data source "${key}"`);
    return d;
  }

  /** Synthetic demo sources are refused in production so demo data can never mix with real data there. */
  private assertDemoAllowed(d: ConnectorDescriptor) {
    if (
      (DEMO_SOURCE_KEYS as readonly string[]).includes(d.key) &&
      this.config.get("NODE_ENV", { infer: true }) === "production"
    )
      throw new BadRequestException(`${d.name} is for development and demos only`);
  }

  private encryptionKey(): Buffer {
    try {
      return parseEncryptionKey(this.config.get("CREDENTIAL_ENCRYPTION_KEY", { infer: true }));
    } catch (err) {
      throw new HttpException(
        `Credential storage is not configured: ${(err as Error).message}`,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async ensureRow(d: ConnectorDescriptor): Promise<DataSource> {
    await this.db
      .insert(dataSources)
      .values({
        key: d.key,
        name: d.name,
        kind: d.mode === "live" ? "api" : "dataset_import",
        status: "disabled",
        docsUrl: d.officialDocsUrl ?? null,
        dailyQuota: d.defaultDailyQuota ?? null,
      })
      .onConflictDoNothing({ target: dataSources.key });
    const [row] = await this.db.select().from(dataSources).where(eq(dataSources.key, d.key));
    return row!;
  }

  /** Every known connector, with its availability warning, DB state, credential presence and today's quota use. Never returns secrets. */
  async list() {
    const rows = await this.db.select().from(dataSources);
    const creds = await this.db
      .select({
        dataSourceId: sourceCredentials.dataSourceId,
        label: sourceCredentials.label,
        rotatedAt: sourceCredentials.rotatedAt,
      })
      .from(sourceCredentials);
    return Promise.all(
      DESCRIPTORS.map(async (d) => {
        const row = rows.find((r) => r.key === d.key);
        const mine = row ? creds.filter((c) => c.dataSourceId === row.id) : [];
        return {
          key: d.key,
          name: d.name,
          mode: d.mode,
          availabilityNote: d.availabilityNote,
          officialDocsUrl: d.officialDocsUrl ?? null,
          setupInstructions: d.setupInstructions,
          requiredCredentials: d.requiredCredentials,
          credentialsConfigured: d.requiredCredentials.length === 0 ? null : mine.length > 0,
          importProfile: d.importProfile ?? null,
          importColumns: d.importProfile ? (getProfile(d.importProfile)?.columns ?? []) : [],
          metrics: d.metrics,
          status: row?.status ?? "disabled",
          config: row?.config ?? {},
          dailyQuota: row?.dailyQuota ?? d.defaultDailyQuota ?? null,
          quotaUsedToday: d.mode === "live" ? await this.quota.used(d.key) : null,
          lastHealthCheckAt: row?.lastHealthCheckAt ?? null,
          lastHealthOk: row?.lastHealthOk ?? null,
        };
      }),
    );
  }

  async upsert(input: UpsertSourceInput, userId: string) {
    const d = this.descriptor(input.key);
    if (input.status === "enabled") {
      this.assertDemoAllowed(d);
      if (d.mode === "unavailable")
        throw new BadRequestException(`${d.name} cannot be enabled: ${d.availabilityNote}`);
      if (d.requiredCredentials.length > 0) {
        const row = await this.ensureRow(d);
        const [c] = await this.db
          .select({ id: sourceCredentials.id })
          .from(sourceCredentials)
          .where(eq(sourceCredentials.dataSourceId, row.id))
          .limit(1);
        if (!c)
          throw new BadRequestException(
            `Set credentials (${d.requiredCredentials.join(", ")}) before enabling ${d.name}`,
          );
      }
    }
    await this.ensureRow(d);
    const patch: Partial<typeof dataSources.$inferInsert> = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.config ? { config: input.config } : {}),
      ...(input.rateLimitPerMinute !== undefined
        ? { rateLimitPerMinute: input.rateLimitPerMinute }
        : {}),
      ...(input.dailyQuota !== undefined ? { dailyQuota: input.dailyQuota } : {}),
    };
    if (Object.keys(patch).length > 0)
      await this.db.update(dataSources).set(patch).where(eq(dataSources.key, d.key));
    await this.audit.log({
      action: "admin.source.upsert",
      userId,
      entityType: "data_source",
      entityId: d.key,
      metadata: {
        status: input.status,
        configKeys: input.config ? Object.keys(input.config) : undefined,
      },
    });
    return (await this.list()).find((s) => s.key === d.key)!;
  }

  async setCredentials(key: string, input: CredentialsInput, userId: string) {
    const d = this.descriptor(key);
    if (d.requiredCredentials.length === 0)
      throw new BadRequestException(`${d.name} does not use credentials`);
    const unknown = Object.keys(input.values).filter((k) => !d.requiredCredentials.includes(k));
    const missing = d.requiredCredentials.filter((k) => !(k in input.values));
    if (unknown.length || missing.length)
      throw new BadRequestException(
        `Expected exactly: ${d.requiredCredentials.join(", ")}${unknown.length ? ` (unknown: ${unknown.join(", ")})` : ""}`,
      );

    const encryptedPayload = encryptJson(input.values, this.encryptionKey());
    const row = await this.ensureRow(d);
    await this.db
      .insert(sourceCredentials)
      .values({
        dataSourceId: row.id,
        label: input.label,
        encryptedPayload,
        keyVersion: CREDENTIAL_KEY_VERSION,
        createdBy: userId,
      })
      .onConflictDoUpdate({
        target: [sourceCredentials.dataSourceId, sourceCredentials.label],
        set: { encryptedPayload, keyVersion: CREDENTIAL_KEY_VERSION, rotatedAt: new Date() },
      });
    await this.audit.log({
      action: "admin.credentials.set",
      userId,
      entityType: "data_source",
      entityId: key,
      metadata: { label: input.label, fields: Object.keys(input.values) },
    }); // names only, never values
    return { key, label: input.label, fields: d.requiredCredentials, configured: true };
  }

  async deleteCredentials(key: string, userId: string) {
    const d = this.descriptor(key);
    const row = await this.ensureRow(d);
    await this.db.delete(sourceCredentials).where(eq(sourceCredentials.dataSourceId, row.id));
    await this.db.update(dataSources).set({ status: "disabled" }).where(eq(dataSources.id, row.id)); // never leave a credential-less live source enabled
    await this.audit.log({
      action: "admin.credentials.delete",
      userId,
      entityType: "data_source",
      entityId: key,
    });
  }

  private async decryptedCredentials(row: DataSource): Promise<Record<string, string>> {
    const rows = await this.db
      .select()
      .from(sourceCredentials)
      .where(eq(sourceCredentials.dataSourceId, row.id));
    if (rows.length === 0) return {};
    const k = this.encryptionKey();
    return Object.assign(
      {},
      ...rows.map((r) => decryptJson<Record<string, string>>(r.encryptedPayload, k)),
    );
  }

  async healthCheck(key: string) {
    const d = this.descriptor(key);
    const row = await this.ensureRow(d);
    let ok = false;
    let detail: string;
    try {
      const connector = createConnector(key, {
        config: row.config,
        credentials: await this.decryptedCredentials(row),
        quota: this.quota,
      });
      ok = await connector.healthCheck();
      detail = ok
        ? "ok"
        : d.mode === "live"
          ? "the provider rejected the request or is unreachable"
          : d.availabilityNote;
    } catch (err) {
      detail = (err as Error).message; // config errors only; never contains secrets
    }
    await this.db
      .update(dataSources)
      .set({ lastHealthCheckAt: new Date(), lastHealthOk: ok })
      .where(eq(dataSources.id, row.id));
    return { key, ok, detail, mode: d.mode };
  }

  async collect(key: string, input: CollectInput, userId: string) {
    const d = this.descriptor(key);
    if (d.mode !== "live")
      throw new BadRequestException(
        `${d.name} has no live collection (${d.mode}). ${d.availabilityNote}`,
      );
    const row = await this.ensureRow(d);
    if (row.status !== "enabled")
      throw new BadRequestException(`${d.name} is disabled; enable it first`);
    const [country] = await this.db
      .select({ id: countries.id })
      .from(countries)
      .where(and(eq(countries.code, input.country), eq(countries.enabled, true)));
    if (!country) throw new BadRequestException(`Country ${input.country} is not enabled`);

    const params = {
      country: input.country,
      keywords: [...input.keywords].sort(),
      startDate: input.startDate?.toISOString() ?? null,
      endDate: input.endDate?.toISOString() ?? null,
    };
    const fingerprint = hashPayload(params);
    const active = await this.db
      .select({ id: collectionJobs.id })
      .from(collectionJobs)
      .where(
        and(
          eq(collectionJobs.dataSourceId, row.id),
          inArray(collectionJobs.status, ["queued", "running"]),
          sql`${collectionJobs.params}->>'fingerprint' = ${fingerprint}`,
        ),
      );
    if (active.length > 0)
      throw new ConflictException(
        `An identical collection is already ${"queued or running"} (job ${active[0]!.id})`,
      );

    const queueName = collectionQueueFor(key);
    const [job] = await this.db
      .insert(collectionJobs)
      .values({
        dataSourceId: row.id,
        countryId: country.id,
        queue: queueName,
        params: { ...params, fingerprint },
        requestedBy: userId,
      })
      .returning();
    const data: CollectionJobData = {
      collectionJobId: job!.id,
      sourceKey: key,
      country: input.country,
      keywords: input.keywords,
      ...(input.startDate ? { startDate: input.startDate.toISOString() } : {}),
      ...(input.endDate ? { endDate: input.endDate.toISOString() } : {}),
    };
    await this.queues.get(queueName)!.add("collect", data, { jobId: `collect-${job!.id}` });
    await this.audit.log({
      action: "admin.collect.enqueued",
      userId,
      entityType: "collection_job",
      entityId: job!.id,
      metadata: { source: key, country: input.country, keywords: input.keywords.length },
    });
    return { jobId: job!.id, queue: queueName, status: "queued" as const };
  }

  async importDataset(key: string, input: ImportInput, userId: string) {
    const d = this.descriptor(key);
    this.assertDemoAllowed(d);
    if (!d.importProfile)
      throw new BadRequestException(`${d.name} does not accept dataset imports`);
    const profile = getProfile(d.importProfile)!;
    const row = await this.ensureRow(d);
    if (row.status !== "enabled")
      throw new BadRequestException(`${d.name} is disabled; enable it before importing`);
    const [country] = await this.db
      .select({ id: countries.id })
      .from(countries)
      .where(eq(countries.code, input.country));
    if (!country) throw new BadRequestException(`Unknown country ${input.country}`);

    let parsed;
    try {
      parsed = profile.parse({
        content: input.content,
        format: input.format,
        countryCode: input.country,
        ...(input.fileName ? { fileName: input.fileName } : {}),
      });
    } catch (err) {
      throw new UnprocessableEntityException(`Could not read the file: ${(err as Error).message}`);
    }
    if (parsed.records.length === 0) {
      throw new UnprocessableEntityException({
        message: "No valid rows to import",
        errors: parsed.errors.slice(0, 50),
        totalRows: parsed.totalRows,
      });
    }

    const [job] = await this.db
      .insert(collectionJobs)
      .values({
        dataSourceId: row.id,
        countryId: country.id,
        queue: normalizationQueueFor(key),
        status: "running",
        startedAt: new Date(),
        requestedBy: userId,
        params: {
          kind: "dataset_import",
          profile: profile.key,
          fileName: input.fileName ?? null,
          rows: parsed.totalRows,
        },
      })
      .returning();
    const { insertedIds, duplicates } = await storeRawObservations(this.db, {
      dataSourceId: row.id,
      collectionJobId: job!.id,
      records: parsed.records,
      // Synthetic demo imports are flagged on every raw and normalized observation.
      isDemo: (DEMO_SOURCE_KEYS as readonly string[]).includes(key),
    });
    for (let i = 0; i < insertedIds.length; i += 500) {
      const data: NormalizationJobData = {
        sourceKey: key,
        rawObservationIds: insertedIds.slice(i, i + 500),
      };
      await this.queues
        .get(normalizationQueueFor(key))!
        .add("normalize", data, { jobId: `norm-${job!.id}-${i / 500}` });
    }
    await this.db
      .update(collectionJobs)
      .set({ status: "succeeded", finishedAt: new Date(), itemsCollected: insertedIds.length })
      .where(eq(collectionJobs.id, job!.id));
    await this.audit.log({
      action: "admin.import",
      userId,
      entityType: "collection_job",
      entityId: job!.id,
      metadata: {
        source: key,
        accepted: insertedIds.length,
        duplicates,
        rejected: parsed.errors.length,
      },
    });
    return {
      jobId: job!.id,
      totalRows: parsed.totalRows,
      accepted: insertedIds.length,
      duplicates,
      rejected: parsed.errors.length,
      errors: parsed.errors.slice(0, 50),
    };
  }
}
