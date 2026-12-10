import { createHash } from "node:crypto";
import type { DataProvenance, EvidenceItem } from "@gpi/shared-types";
import { sql, type SQL } from "drizzle-orm";
import type { Database } from "../index.js";

/**
 * Retrieval for the AI advisor and reports (RAG). Evidence text is rendered here, deterministically, from stored
 * rows; the model only ever sees these texts and cites them by id. Nothing here calls an AI provider.
 */

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const day = (v: unknown): string | null =>
  v ? new Date(v as string).toISOString().slice(0, 10) : null;
const fmt = (v: number | null, digits = 1) =>
  v === null ? "n/a" : Number.isInteger(v) ? String(v) : v.toFixed(digits).replace(/\.0+$/, "");

/** Observations older than this are labelled historical rather than verified-current. */
const FRESH_DAYS = 120;

export type EvidenceIntent =
  | "trending"
  | "growing_demand"
  | "opportunity"
  | "low_competition"
  | "product_lookup"
  | "cross_market"
  | "budget_planning"
  | "import_opportunity"
  | "other";

export interface RetrieveArgs {
  countryId: string;
  countryCode: string;
  /** Only this user's earlier reports are ever retrieved (tenant isolation). */
  userId: string;
  question?: string;
  terms: string[];
  intent: EvidenceIntent;
  productIds?: string[];
  /** Query embedding; when given, semantic matches over product embeddings are added. */
  queryVector?: { model: string; vector: number[] } | null;
  maxProducts?: number;
}

export interface RetrievedEvidence {
  items: EvidenceItem[];
  productIds: string[];
  period: { start: string | null; end: string | null };
}

async function rows(db: Database, q: SQL): Promise<Row[]> {
  return (await db.execute(q)).rows as Row[];
}

function cleanTerms(terms: string[]): string[] {
  return [
    ...new Set(
      terms.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2 && t.length <= 80),
    ),
  ].slice(0, 12);
}

const likeEscape = (t: string) => `%${t.replace(/[%_\\]/g, "\\$&")}%`;

async function selectProducts(db: Database, a: RetrieveArgs): Promise<string[]> {
  const max = a.maxProducts ?? 6;
  const picked: string[] = [];
  const add = (ids: unknown[]) => {
    for (const id of ids)
      if (typeof id === "string" && !picked.includes(id) && picked.length < max) picked.push(id);
  };
  add(a.productIds ?? []);

  const terms = cleanTerms(a.terms);
  const conds: SQL[] = terms.map(
    (t) => sql`(p.canonical_name ilike ${likeEscape(t)} or p.name_bn ilike ${likeEscape(t)}
      or c.name_en ilike ${likeEscape(t)} or c.name_bn ilike ${likeEscape(t)}
      or exists (select 1 from product_keywords pk join keywords k on k.id = pk.keyword_id
                 where pk.product_id = p.id and k.text ilike ${likeEscape(t)}))`,
  );
  if (a.question)
    conds.push(sql`(position(lower(p.canonical_name) in lower(${a.question})) > 0
      or (p.name_bn is not null and position(p.name_bn in ${a.question}) > 0))`);
  if (conds.length)
    add(
      (
        await rows(
          db,
          sql`select p.id from products p left join categories c on c.id = p.category_id
              where p.is_active and (${sql.join(conds, sql` or `)}) order by p.canonical_name limit ${max}`,
        )
      ).map((r) => r.id),
    );

  if (a.queryVector && picked.length < max)
    add(
      (
        await rows(
          db,
          sql`select e.owner_id from embeddings e join products p on p.id = e.owner_id and p.is_active
              where e.owner_type = 'product' and e.model = ${a.queryVector.model}
              order by e.embedding <=> ${JSON.stringify(a.queryVector.vector)}::vector limit 5`,
        )
      ).map((r) => r.owner_id),
    );

  const broad = !["product_lookup"].includes(a.intent) || picked.length === 0;
  if (broad && picked.length < max) {
    const latestScore = sql`select * from product_scores ps where ps.product_id = p.id and ps.country_id = ${a.countryId} order by ps.computed_at desc limit 1`;
    if (
      ["trending", "growing_demand", "other", "cross_market"].includes(a.intent) ||
      picked.length === 0
    )
      add(
        (
          await rows(
            db,
            sql`select product_id from (
                  select distinct on (te.keyword_id) te.product_id, te.status, te.statistics, te.detected_at
                  from trend_events te where te.country_id = ${a.countryId} and te.product_id is not null
                  order by te.keyword_id, te.detected_at desc) t
                where status in ('viral','trending','emerging')
                order by case status when 'viral' then 0 when 'trending' then 1 else 2 end,
                         (statistics->'metrics'->>'growth_pct')::float desc nulls last limit ${max}`,
          )
        ).map((r) => r.product_id),
      );
    const order =
      a.intent === "low_competition"
        ? sql`s.competition_score asc nulls last`
        : sql`s.opportunity_score desc nulls last`;
    add(
      (
        await rows(
          db,
          sql`select p.id from products p join lateral (${latestScore}) s on true
              where p.is_active and s.status = 'scored' order by ${order} limit ${max}`,
        )
      ).map((r) => r.id),
    );
  }
  return picked;
}

const PLATFORM_LIMITS =
  "Data this platform does not have: sales volume, absolute search volume (Google Trends gives only a relative 0-100 index), supplier prices, market size, competitor sales. Marketplace listing counts are not sales; video engagement is not purchase demand. Profit needs the user's own unit cost.";

/** Builds the evidence set for a question or report subject. */
export async function retrieveEvidence(db: Database, a: RetrieveArgs): Promise<RetrievedEvidence> {
  const items: EvidenceItem[] = [];
  const push = (e: Omit<EvidenceItem, "id">) => items.push({ ...e, id: `E${items.length + 1}` });
  const dates: string[] = [];

  push({
    kind: "platform_limit",
    title: "Platform data limits",
    text: PLATFORM_LIMITS,
    provenance: "missing",
    source: null,
    observedAt: null,
    refs: {},
  });

  const [counts] = await rows(
    db,
    sql`select count(*)::int as products,
          count(*) filter (where s.status = 'scored')::int as scored,
          count(*) filter (where s.status = 'insufficient_data')::int as insufficient
        from products p left join lateral (select status from product_scores ps where ps.product_id = p.id
          and ps.country_id = ${a.countryId} order by ps.computed_at desc limit 1) s on true where p.is_active`,
  );
  push({
    kind: "catalog",
    title: `Catalogue coverage (${a.countryCode})`,
    text: `Products tracked: ${num(counts?.products) ?? 0}. With scores: ${num(counts?.scored) ?? 0}. Insufficient data to score: ${num(counts?.insufficient) ?? 0}. Products outside this catalogue are not analysed.`,
    provenance: "verified",
    source: null,
    observedAt: null,
    refs: {},
  });

  for (const s of await rows(
    db,
    sql`select d.id, d.key, d.name, d.status, count(n.id)::int as n, min(n.observed_at) as first, max(n.observed_at) as last
        from data_sources d left join normalized_observations n on n.data_source_id = d.id and n.country_id = ${a.countryId}
        group by d.id having count(n.id) > 0 or d.status = 'enabled' order by d.key`,
  )) {
    const n = num(s.n) ?? 0;
    push({
      kind: "data_coverage",
      title: `Data source: ${s.name as string}`,
      text:
        n > 0
          ? `${n} stored observations for ${a.countryCode} from ${day(s.first)} to ${day(s.last)} (source status: ${s.status as string}).`
          : `No stored observations for ${a.countryCode} (source status: ${s.status as string}).`,
      provenance: n > 0 ? "verified" : "missing",
      source: { key: s.key as string, name: s.name as string },
      observedAt: day(s.last),
      refs: { dataSourceId: s.id as string },
    });
  }

  const productIds = await selectProducts(db, a);
  if (!productIds.length)
    push({
      kind: "catalog",
      title: "No matching products",
      text: `No tracked product matched the question${a.terms.length ? ` (searched: ${cleanTerms(a.terms).join(", ")})` : ""}.`,
      provenance: "missing",
      source: null,
      observedAt: null,
      refs: {},
    });

  for (const productId of productIds) {
    const [p] = await rows(
      db,
      sql`select p.id, p.canonical_name, p.name_bn, c.name_en as category from products p
          left join categories c on c.id = p.category_id where p.id = ${productId}`,
    );
    if (!p) continue;
    const name = `${p.canonical_name as string}${p.name_bn ? ` (${p.name_bn as string})` : ""}`;

    const [sc] = await rows(
      db,
      sql`select ps.*, sv.version from product_scores ps join score_versions sv on sv.id = ps.score_version_id
          where ps.product_id = ${productId} and ps.country_id = ${a.countryId} order by ps.computed_at desc limit 1`,
    );
    if (sc) {
      const m = (sc.methodology ?? {}) as {
        components?: { name: string; explanation: string }[];
        missing?: string[];
        weightCoverage?: number;
      };
      const comps = (m.components ?? []).map((c) => `${c.name}: ${c.explanation}`).join(" ");
      push({
        kind: "product_score",
        title: `Scores for ${name}${p.category ? ` [category: ${p.category as string}]` : ""}`,
        text:
          sc.status === "scored"
            ? `Opportunity ${fmt(num(sc.opportunity_score))}, demand ${fmt(num(sc.demand_score))}, growth ${fmt(num(sc.growth_score))}, competition ${fmt(num(sc.competition_score))} (higher = more competition), confidence ${fmt(num(sc.confidence_score))}, all on a 0-100 scale. Share of the formula backed by data: ${m.weightCoverage !== undefined ? Math.round(m.weightCoverage * 100) : "n/a"}%. Missing inputs: ${(m.missing ?? []).join(", ") || "none"}. Formula version ${sc.version as string}. ${comps}`
            : `Not enough data to score. Missing inputs: ${(m.missing ?? []).join(", ") || "unknown"}. ${comps}`,
        provenance: sc.status === "scored" ? "estimated" : "missing",
        source: null,
        observedAt: day(sc.computed_at),
        refs: { productId },
      });
    } else {
      push({
        kind: "product_score",
        title: `Scores for ${name}`,
        text: "This product has not been analysed yet; no scores exist.",
        provenance: "missing",
        source: null,
        observedAt: null,
        refs: { productId },
      });
    }

    const kws = await rows(
      db,
      sql`select k.id, k.text from product_keywords pk join keywords k on k.id = pk.keyword_id
          where pk.product_id = ${productId} order by k.text limit 3`,
    );
    for (const k of kws) {
      const series = await rows(
        db,
        sql`select n.id, n.value, n.observed_at, n.unit, d.id as source_id, d.key, d.name
            from normalized_observations n join data_sources d on d.id = n.data_source_id
            where n.keyword_id = ${k.id as string} and n.country_id = ${a.countryId} and n.metric = 'search_interest_index'
            order by n.observed_at asc`,
      );
      if (series.length) {
        const vals = series.map((r) => Number(r.value));
        const first = day(series[0]!.observed_at)!;
        const last = day(series.at(-1)!.observed_at)!;
        dates.push(first, last);
        const stale = Date.now() - new Date(last).getTime() > FRESH_DAYS * 86_400_000;
        push({
          kind: "series",
          title: `Search interest for "${k.text as string}" (${series[0]!.name as string})`,
          text: `${series.length} observations from ${first} to ${last}. Latest value ${fmt(vals.at(-1)!)}; minimum ${fmt(Math.min(...vals))}; maximum ${fmt(Math.max(...vals))}. Unit: ${series[0]!.unit as string} (relative index, not search volume).`,
          provenance: (stale ? "historical" : "verified") as DataProvenance,
          source: { key: series[0]!.key as string, name: series[0]!.name as string },
          observedAt: last,
          refs: {
            productId,
            keywordId: k.id as string,
            dataSourceId: series[0]!.source_id as string,
            observationIds: series.slice(-20).map((r) => r.id as string),
          },
        });
      }
      const [te] = await rows(
        db,
        sql`select status, explanation, detected_at, rules_version from trend_events
            where keyword_id = ${k.id as string} and country_id = ${a.countryId} order by detected_at desc limit 1`,
      );
      if (te)
        push({
          kind: "trend",
          title: `Trend classification for "${k.text as string}": ${te.status as string}`,
          text: `${te.explanation as string} (statistical rules ${te.rules_version as string}).`,
          provenance: "estimated",
          source: null,
          observedAt: day(te.detected_at),
          refs: { productId, keywordId: k.id as string },
        });
    }
    if (!kws.length)
      push({
        kind: "series",
        title: `Search interest for ${name}`,
        text: "No keywords are linked to this product, so no search-interest data is available for it.",
        provenance: "missing",
        source: null,
        observedAt: null,
        refs: { productId },
      });

    const [mk] = await rows(
      db,
      sql`with latest as (
            select l.id, l.seller_id, l.data_source_id, p.price, p.currency, p.observed_at
            from marketplace_listings l
            join lateral (select * from price_observations po where po.listing_id = l.id order by po.observed_at desc limit 1) p on true
            where l.product_id = ${productId})
          select count(*)::int as listings, count(distinct seller_id)::int as sellers, array_agg(distinct currency) as currencies,
                 max(observed_at) as as_of, min(price) as min, max(price) as max,
                 percentile_cont(0.5) within group (order by price) as median,
                 (select d.name from data_sources d where d.id = (select data_source_id from latest limit 1)) as source_name,
                 (select d.key from data_sources d where d.id = (select data_source_id from latest limit 1)) as source_key,
                 (select data_source_id from latest limit 1) as source_id
          from latest`,
    );
    const listings = num(mk?.listings) ?? 0;
    const currencies = ((mk?.currencies as string[] | null) ?? []).filter(Boolean);
    if (listings > 0) dates.push(day(mk!.as_of)!);
    push({
      kind: "market",
      title: `Marketplace listings for ${name}`,
      text:
        listings === 0
          ? "No marketplace listings have been imported for this product."
          : `${listings} listings from ${num(mk!.sellers)} sellers in imported snapshots (as of ${day(mk!.as_of)}). ${
              currencies.length === 1
                ? `Listed prices in ${currencies[0]}: minimum ${fmt(num(mk!.min), 2)}, median ${fmt(num(mk!.median), 2)}, maximum ${fmt(num(mk!.max), 2)}.`
                : "Prices are in more than one currency and are not combined."
            } Listings are not sales.`,
      provenance: listings > 0 ? "verified" : "missing",
      source:
        listings > 0 && mk!.source_key
          ? { key: mk!.source_key as string, name: mk!.source_name as string }
          : null,
      observedAt: listings > 0 ? day(mk!.as_of) : null,
      refs: { productId, ...(listings > 0 ? { dataSourceId: mk!.source_id as string } : {}) },
    });
  }

  const terms = cleanTerms(a.terms);
  if (terms.length || productIds.length) {
    const conds: SQL[] = [
      ...terms.map((t) => sql`r.title ilike ${likeEscape(t)}`),
      ...(productIds.length
        ? [
            sql`r.product_id in (${sql.join(
              productIds.map((id) => sql`${id}`),
              sql`, `,
            )})`,
          ]
        : []),
    ];
    for (const r of await rows(
      db,
      sql`select r.id, r.title, r.completed_at, r.content from ai_reports r
          where r.user_id = ${a.userId} and r.status = 'completed' and r.country_id = ${a.countryId}
            and (${sql.join(conds, sql` or `)})
          order by r.completed_at desc limit 2`,
    )) {
      const summary = (
        (r.content as { executiveSummary?: string } | null)?.executiveSummary ?? ""
      ).slice(0, 800);
      if (!summary) continue;
      push({
        kind: "report",
        title: `Your earlier report: ${r.title as string}`,
        text: `AI-generated summary from ${day(r.completed_at)}: ${summary}`,
        provenance: "ai_generated",
        source: null,
        observedAt: day(r.completed_at),
        refs: { reportId: r.id as string },
      });
    }
  }

  const sorted = dates.filter(Boolean).sort();
  return { items, productIds, period: { start: sorted[0] ?? null, end: sorted.at(-1) ?? null } };
}

/** Text embedded for a product: its names, category and linked keywords (catalogue facts only). */
export async function productEmbeddingDocuments(db: Database, productIds: string[]) {
  if (!productIds.length) return [];
  const rs = await rows(
    db,
    sql`select p.id, p.canonical_name, p.name_bn, p.brand, p.description, c.name_en, c.name_bn as cat_bn,
               coalesce((select string_agg(k.text, ', ' order by k.text) from product_keywords pk
                         join keywords k on k.id = pk.keyword_id where pk.product_id = p.id), '') as kws
        from products p left join categories c on c.id = p.category_id
        where p.is_active and p.id in (${sql.join(
          productIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
  );
  return rs.map((r) => {
    const content = [
      `Product: ${r.canonical_name as string}`,
      r.name_bn ? `Bengali name: ${r.name_bn as string}` : null,
      r.brand ? `Brand: ${r.brand as string}` : null,
      r.name_en
        ? `Category: ${r.name_en as string}${r.cat_bn ? ` / ${r.cat_bn as string}` : ""}`
        : null,
      r.kws ? `Keywords: ${r.kws as string}` : null,
      r.description ? `Description: ${(r.description as string).slice(0, 500)}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    return {
      ownerId: r.id as string,
      content,
      contentHash: createHash("sha256").update(content).digest("hex"),
    };
  });
}

/** Owners whose stored embedding for `model` is missing or stale (content hash differs). */
export async function staleEmbeddings<D extends { ownerId: string; contentHash: string }>(
  db: Database,
  ownerType: string,
  model: string,
  docs: D[],
): Promise<D[]> {
  if (!docs.length) return [];
  const existing = new Map(
    (
      await rows(
        db,
        sql`select owner_id, content_hash from embeddings where owner_type = ${ownerType} and model = ${model}
            and owner_id in (${sql.join(
              docs.map((d) => sql`${d.ownerId}`),
              sql`, `,
            )})`,
      )
    ).map((r) => [r.owner_id as string, r.content_hash as string]),
  );
  return docs.filter((d) => existing.get(d.ownerId) !== d.contentHash);
}

export async function upsertEmbedding(
  db: Database,
  e: {
    ownerType: string;
    ownerId: string;
    model: string;
    content: string;
    contentHash: string;
    vector: number[];
  },
) {
  await db.execute(sql`
    insert into embeddings (owner_type, owner_id, model, content, content_hash, embedding)
    values (${e.ownerType}, ${e.ownerId}, ${e.model}, ${e.content}, ${e.contentHash}, ${JSON.stringify(e.vector)}::vector)
    on conflict (owner_type, owner_id, model)
    do update set content = excluded.content, content_hash = excluded.content_hash, embedding = excluded.embedding,
                  created_at = now()`);
}
