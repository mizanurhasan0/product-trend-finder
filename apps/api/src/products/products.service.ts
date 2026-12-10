import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  backfillObservationProducts,
  countries,
  forecasts,
  keywords,
  linkProductKeywords,
  productKeywords,
  products,
  trendEvents,
} from "@gpi/db";
import { QUEUE_NAMES, trendDetectionRequest, type TrendDetectionJobData } from "@gpi/shared-types";
import type {
  AddKeywordsInput,
  CreateProductInput,
  ProductsQuery,
  RunAnalysisInput,
  TrendsQuery,
  UpdateProductInput,
} from "@gpi/validation";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { AuditService } from "../audit/audit.service.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";

const SCORE_NOTE =
  "Scores are estimates derived from stored evidence by a versioned formula. A null score means it could not be computed from the available data; it is never zero.";

/** Drizzle wraps driver errors; the Postgres code lives on `cause`. */
const pgCode = (err: unknown): string | undefined =>
  (err as { cause?: { code?: string }; code?: string }).cause?.code ??
  (err as { code?: string }).code;

@Injectable()
export class ProductsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(QUEUES) private readonly queues: QueueRegistry,
    private readonly audit: AuditService,
  ) {}

  private async country(code?: string) {
    const rows = await this.db
      .select()
      .from(countries)
      .where(code ? eq(countries.code, code) : eq(countries.enabled, true))
      .orderBy(asc(countries.code))
      .limit(1);
    const c = rows[0];
    if (!c || !c.enabled)
      throw new BadRequestException(
        code ? `Country ${code} is not enabled` : "No country is enabled",
      );
    return c;
  }

  /** Coalesced with the worker's own post-normalization requests (same job id scheme). */
  private async requestAnalysis(country: string) {
    const req = trendDetectionRequest(country);
    const data: TrendDetectionJobData = { country, thenScore: true };
    await this.queues
      .get(QUEUE_NAMES.trendDetection)!
      .add("detect", data, { ...req.opts, jobId: req.jobId });
  }

  async list(q: ProductsQuery) {
    const c = await this.country(q.country);
    const order = {
      opportunity: sql`s.opportunity_score desc nulls last, p.canonical_name`,
      demand: sql`s.demand_score desc nulls last, p.canonical_name`,
      growth: sql`s.growth_score desc nulls last, p.canonical_name`,
      name: sql`p.canonical_name`,
    }[q.sort];
    const where = sql`p.is_active = true
      ${q.categoryId ? sql`and p.category_id = ${q.categoryId}` : sql``}
      ${q.scored === "true" ? sql`and s.opportunity_score is not null` : q.scored === "false" ? sql`and s.opportunity_score is null` : sql``}
      ${q.trend ? sql`and exists (select 1 from product_keywords pk join lateral (select status from trend_events te where te.keyword_id = pk.keyword_id and te.country_id = ${c.id} order by te.detected_at desc limit 1) lt on true where pk.product_id = p.id and ${q.trend === "rising" ? sql`lt.status in ('emerging','trending','viral')` : sql`lt.status = ${q.trend}`})` : sql``}
      ${q.q ? sql`and (p.canonical_name ilike ${"%" + q.q.replace(/[%_\\]/g, "\\$&") + "%"} or p.name_bn ilike ${"%" + q.q.replace(/[%_\\]/g, "\\$&") + "%"})` : sql``}`;
    const [{ total }] = (
      await this.db.execute(sql`
        select count(*)::int as total from products p
        left join lateral (
          select opportunity_score from product_scores ps
          where ps.product_id = p.id and ps.country_id = ${c.id}
          order by ps.computed_at desc limit 1) s on true
        where ${where}`)
    ).rows as [{ total: number }];
    const rows = (
      await this.db.execute(sql`
        select p.id, p.canonical_name, p.name_bn, p.brand, p.category_id,
               s.status, s.demand_score, s.growth_score, s.competition_score, s.opportunity_score,
               s.confidence_score, s.computed_at,
               -- The strongest latest classification among the product's keywords (null when none).
               (select lt.status::text from product_keywords pk
                  join lateral (select te.status from trend_events te
                    where te.keyword_id = pk.keyword_id and te.country_id = ${c.id}
                    order by te.detected_at desc limit 1) lt on true
                  where pk.product_id = p.id
                  order by array_position(array['viral','trending','emerging','seasonal','stable','declining','insufficient_data'], lt.status::text)
                  limit 1) as trend_status
        from products p
        left join lateral (
          select * from product_scores ps where ps.product_id = p.id and ps.country_id = ${c.id}
          order by ps.computed_at desc limit 1) s on true
        where ${where}
        order by ${order}
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`)
    ).rows as Record<string, unknown>[];
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      country: c.code,
      note: SCORE_NOTE,
      items: rows.map((r) => ({
        id: r.id,
        canonicalName: r.canonical_name,
        nameBn: r.name_bn,
        brand: r.brand,
        categoryId: r.category_id,
        trendStatus: (r.trend_status as string | null) ?? null,
        score: r.status
          ? {
              status: r.status,
              demand: n(r.demand_score),
              growth: n(r.growth_score),
              competition: n(r.competition_score),
              opportunity: n(r.opportunity_score),
              confidence: n(r.confidence_score),
              computedAt: r.computed_at,
              provenance: "estimated" as const,
            }
          : null, // never scored: shown as "not yet analysed", not as zeros
      })),
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
      },
    };
  }

  async detail(id: string, countryCode?: string) {
    const c = await this.country(countryCode);
    const [p] = await this.db.select().from(products).where(eq(products.id, id));
    if (!p) throw new NotFoundException("Product not found");
    const kws = await this.db
      .select({
        id: keywords.id,
        text: keywords.text,
        language: keywords.language,
        origin: productKeywords.origin,
      })
      .from(productKeywords)
      .innerJoin(keywords, eq(keywords.id, productKeywords.keywordId))
      .where(eq(productKeywords.productId, id));
    const kwIds = kws.map((k) => k.id);

    const [score] = (
      await this.db.execute(sql`
        select ps.*, sv.version as score_version from product_scores ps
        join score_versions sv on sv.id = ps.score_version_id
        where ps.product_id = ${id} and ps.country_id = ${c.id} order by ps.computed_at desc limit 1`)
    ).rows as Record<string, unknown>[];

    const events = kwIds.length
      ? await this.db
          .select()
          .from(trendEvents)
          .where(and(inArray(trendEvents.keywordId, kwIds), eq(trendEvents.countryId, c.id)))
          .orderBy(desc(trendEvents.detectedAt))
      : [];
    const latestEvents = new Map<string, (typeof events)[number]>();
    for (const e of events)
      if (!latestEvents.has(`${e.keywordId}|${e.metric}`))
        latestEvents.set(`${e.keywordId}|${e.metric}`, e);

    const fcs = kwIds.length
      ? await this.db
          .select()
          .from(forecasts)
          .where(and(inArray(forecasts.keywordId, kwIds), eq(forecasts.countryId, c.id)))
          .orderBy(desc(forecasts.computedAt))
      : [];
    const latestForecast = new Map<string, (typeof fcs)[number]>();
    for (const f of fcs)
      if (!latestForecast.has(`${f.keywordId}|${f.metric}`))
        latestForecast.set(`${f.keywordId}|${f.metric}`, f);

    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      country: c.code,
      product: p,
      keywords: kws,
      score: score
        ? {
            status: score.status,
            demand: n(score.demand_score),
            growth: n(score.growth_score),
            competition: n(score.competition_score),
            opportunity: n(score.opportunity_score),
            confidence: n(score.confidence_score),
            computedAt: score.computed_at,
            scoreVersion: score.score_version,
            provenance: "estimated" as const,
            evidence: score.evidence,
            methodology: score.methodology,
          }
        : null,
      scoreNote: SCORE_NOTE,
      trends: [...latestEvents.values()].map((e) => ({
        keyword: kws.find((k) => k.id === e.keywordId)?.text ?? null,
        metric: e.metric,
        status: e.status,
        explanation: e.explanation,
        statistics: e.statistics,
        supportingObservationIds: e.supportingObservationIds,
        rulesVersion: e.rulesVersion,
        detectedAt: e.detectedAt,
      })),
      forecasts: [...latestForecast.values()].map((f) => ({
        keyword: kws.find((k) => k.id === f.keywordId)?.text ?? null,
        metric: f.metric,
        model: f.model,
        horizonDays: f.horizonDays,
        trainingObservations: f.trainingObservations,
        points: f.points,
        provenance: "estimated" as const,
        note: "Statistical projection with an 80% prediction interval of the relative index. Not a sales forecast.",
      })),
    };
  }

  /** The table constraint treats NULL categories as distinct, so uniqueness is enforced here (case-insensitive). */
  private async assertNameFree(name: string, categoryId: string | null, exceptId?: string) {
    const rows = await this.db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          sql`lower(${products.canonicalName}) = lower(${name})`,
          sql`${products.categoryId} is not distinct from ${categoryId}`,
        ),
      );
    if (rows.some((r) => r.id !== exceptId)) {
      throw new ConflictException("A product with this name already exists in the category");
    }
  }

  async create(input: CreateProductInput, userId: string) {
    const countryId = input.countryCode ? (await this.country(input.countryCode)).id : null;
    await this.assertNameFree(input.canonicalName, input.categoryId ?? null);
    let product;
    try {
      [product] = await this.db
        .insert(products)
        .values({
          canonicalName: input.canonicalName,
          nameBn: input.nameBn ?? null,
          brand: input.brand ?? null,
          description: input.description ?? null,
          categoryId: input.categoryId ?? null,
        })
        .returning();
    } catch (err) {
      if (pgCode(err) === "23505")
        throw new ConflictException("A product with this name already exists in the category");
      if (pgCode(err) === "23503") throw new BadRequestException("Unknown categoryId");
      throw err;
    }
    if (input.keywords.length) {
      await linkProductKeywords(this.db, {
        productId: product!.id,
        countryId,
        keywords: input.keywords,
      });
      await backfillObservationProducts(this.db);
      await this.requestAnalysis(input.countryCode!);
    }
    await this.audit.log({
      action: "catalog.product.create",
      userId,
      entityType: "product",
      entityId: product!.id,
    });
    return product!;
  }

  async update(id: string, input: UpdateProductInput, userId: string) {
    if (Object.keys(input).length === 0) throw new BadRequestException("Nothing to update");
    if (input.canonicalName !== undefined || input.categoryId !== undefined) {
      const [cur] = await this.db.select().from(products).where(eq(products.id, id));
      if (!cur) throw new NotFoundException("Product not found");
      await this.assertNameFree(
        input.canonicalName ?? cur.canonicalName,
        input.categoryId === undefined ? cur.categoryId : input.categoryId,
        id,
      );
    }
    let row;
    try {
      [row] = await this.db.update(products).set(input).where(eq(products.id, id)).returning();
    } catch (err) {
      if (pgCode(err) === "23505")
        throw new ConflictException("A product with this name already exists in the category");
      if (pgCode(err) === "23503") throw new BadRequestException("Unknown categoryId");
      throw err;
    }
    if (!row) throw new NotFoundException("Product not found");
    await this.audit.log({
      action: "catalog.product.update",
      userId,
      entityType: "product",
      entityId: id,
      metadata: { fields: Object.keys(input) },
    });
    return row;
  }

  async addKeywords(id: string, input: AddKeywordsInput, userId: string) {
    const [p] = await this.db.select({ id: products.id }).from(products).where(eq(products.id, id));
    if (!p) throw new NotFoundException("Product not found");
    const c = await this.country(input.countryCode);
    const { keywordIds } = await linkProductKeywords(this.db, {
      productId: id,
      countryId: c.id,
      keywords: input.keywords,
    });
    const linked = await backfillObservationProducts(this.db);
    await this.requestAnalysis(c.code);
    await this.audit.log({
      action: "catalog.product.keywords.add",
      userId,
      entityType: "product",
      entityId: id,
      metadata: { count: keywordIds.length },
    });
    return { keywordIds, observationsLinked: linked };
  }

  async removeKeyword(id: string, keywordId: string, userId: string) {
    const res = await this.db
      .delete(productKeywords)
      .where(and(eq(productKeywords.productId, id), eq(productKeywords.keywordId, keywordId)))
      .returning({ k: productKeywords.keywordId });
    if (res.length === 0) throw new NotFoundException("Keyword is not linked to this product");
    // Observations linked through this keyword must not keep pointing at the product.
    await this.db.execute(
      sql`update normalized_observations set product_id = null where keyword_id = ${keywordId} and product_id = ${id}`,
    );
    await this.audit.log({
      action: "catalog.product.keywords.remove",
      userId,
      entityType: "product",
      entityId: id,
    });
  }

  /** Latest trend event per keyword/metric across the country (discovery view). */
  async trends(q: TrendsQuery) {
    const c = await this.country(q.country);
    // The status filter applies to the LATEST event per keyword/metric, so it is applied after de-duplication.
    const base = sql`
      select distinct on (te.keyword_id, te.metric) te.*, k.text as keyword_text
      from trend_events te join keywords k on k.id = te.keyword_id
      where te.country_id = ${c.id} order by te.keyword_id, te.metric, te.detected_at desc`;
    const filter = q.status ? sql`where t.status = ${q.status}` : sql``;
    const [{ total }] = (
      await this.db.execute(sql`select count(*)::int as total from (${base}) t ${filter}`)
    ).rows as [{ total: number }];
    const rows = (
      await this.db.execute(
        sql`select * from (${base}) t ${filter} order by t.detected_at desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      )
    ).rows as Record<string, unknown>[];
    return {
      country: c.code,
      items: rows.map((r) => ({
        id: r.id,
        keyword: r.keyword_text,
        keywordId: r.keyword_id,
        productId: r.product_id,
        metric: r.metric,
        status: r.status,
        explanation: r.explanation,
        statistics: r.statistics,
        detectedAt: r.detected_at,
      })),
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
      },
    };
  }

  async trendEvent(id: string) {
    const [r] = (
      await this.db.execute(sql`
        select te.*, k.text as keyword_text, c.code as country
        from trend_events te join keywords k on k.id = te.keyword_id join countries c on c.id = te.country_id
        where te.id = ${id}`)
    ).rows as Record<string, unknown>[];
    if (!r) throw new NotFoundException("Trend not found");
    const history = (
      await this.db.execute(sql`
        select id, status, detected_at from trend_events
        where keyword_id = ${String(r.keyword_id)} and metric = ${String(r.metric)} and country_id = ${String(r.country_id)}
        order by detected_at desc limit 50`)
    ).rows as Record<string, unknown>[];
    return {
      id: r.id,
      country: r.country,
      keyword: r.keyword_text,
      keywordId: r.keyword_id,
      productId: r.product_id,
      metric: r.metric,
      status: r.status,
      explanation: r.explanation,
      statistics: r.statistics,
      detectedAt: r.detected_at,
      history: history.map((h) => ({ id: h.id, status: h.status, detectedAt: h.detected_at })),
    };
  }

  async runAnalysis(input: RunAnalysisInput, userId: string) {
    const c = await this.country(input.country);
    const bucket = Math.floor(Date.now() / 60_000);
    const data: TrendDetectionJobData = { country: c.code, thenScore: input.thenScore };
    await this.queues
      .get(QUEUE_NAMES.trendDetection)!
      .add("detect", data, { jobId: `trend-${c.code}-${bucket}` });
    await this.audit.log({
      action: "analysis.run",
      userId,
      entityType: "country",
      entityId: c.code,
    });
    return { queued: true, country: c.code, scoring: input.thenScore } satisfies {
      queued: boolean;
      country: string;
      scoring: boolean;
    };
  }
}
