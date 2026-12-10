import { AiError, draftReport, type EmbeddingProvider, type LlmProvider } from "@gpi/ai";
import type { Logger } from "@gpi/connectors";
import {
  aiRecommendations,
  aiReports,
  countries,
  productEmbeddingDocuments,
  productKeywords,
  keywords,
  products,
  retrieveEvidence,
  sourceReferences,
  staleEmbeddings,
  upsertEmbedding,
  usageRecords,
  type Database,
} from "@gpi/db";
import type { AiReportJobData, EmbeddingJobData, EvidenceItem } from "@gpi/shared-types";
import { eq } from "drizzle-orm";
import type { JobLike } from "./processors.js";

export interface AiDeps {
  db: Database;
  logger: Logger;
  llm: LlmProvider | null;
  embeddings: EmbeddingProvider | null;
}

/** Failures worth another attempt; everything else fails the report immediately with a readable reason. */
const RETRYABLE = new Set(["rate_limited", "provider_error"]);

function methodology(country: string, model: string, removed: number): string {
  return [
    `Evidence was retrieved from this platform's database for ${country}: catalogue, normalized observations, trend classifications, scores and marketplace snapshots.`,
    `The AI model (${model}) received only that evidence, rendered as text by the platform, and had to cite it by id.`,
    `Statements citing unknown evidence, facts without evidence, and statements containing numbers not present in their cited evidence were removed automatically (${removed} removed).`,
    "Labels: verified facts come from observed data; estimates come from documented formulas (scores, trend rules); insights and recommendations are AI-generated and are not facts.",
  ].join(" ");
}

/** Generates one queued report (ai-report-generation queue). Idempotent: a completed report is left untouched. */
export async function processReport(deps: AiDeps, job: JobLike<AiReportJobData>) {
  const [report] = await deps.db
    .select()
    .from(aiReports)
    .where(eq(aiReports.id, job.data.reportId));
  if (!report) return { skipped: "report deleted" };
  if (report.status === "completed") return { skipped: "already completed" };
  const fail = async (error: string) => {
    await deps.db
      .update(aiReports)
      .set({ status: "failed", error, updatedAt: new Date() })
      .where(eq(aiReports.id, report.id));
    return { failed: error };
  };
  if (!deps.llm) return fail("AI is not configured on the data worker (AI_PROVIDER=none).");

  await deps.db
    .update(aiReports)
    .set({ status: "running", error: null, updatedAt: new Date() })
    .where(eq(aiReports.id, report.id));
  const [country] = await deps.db
    .select()
    .from(countries)
    .where(eq(countries.id, report.countryId));
  if (!country) return fail("The report's country no longer exists.");

  let subject = `Market overview for ${country.name}`;
  let terms: string[] = [];
  if (report.kind === "product") {
    if (!report.productId) return fail("The product for this report was deleted.");
    const [p] = await deps.db.select().from(products).where(eq(products.id, report.productId));
    if (!p) return fail("The product for this report was deleted.");
    subject = `${p.canonicalName}${p.nameBn ? ` (${p.nameBn})` : ""} in ${country.name}`;
    terms = (
      await deps.db
        .select({ text: keywords.text })
        .from(productKeywords)
        .innerJoin(keywords, eq(keywords.id, productKeywords.keywordId))
        .where(eq(productKeywords.productId, p.id))
    ).map((k) => k.text);
  }
  const retrieved = await retrieveEvidence(deps.db, {
    countryId: country.id,
    countryCode: country.code,
    userId: report.userId,
    terms,
    intent: report.kind === "product" ? "product_lookup" : "opportunity",
    productIds: report.productId ? [report.productId] : [],
    maxProducts: report.kind === "product" ? 1 : 6,
  });

  let res;
  try {
    res = await draftReport(deps.llm, {
      subject,
      language: report.language === "bn" ? "bn" : "en",
      evidence: retrieved.items,
      market: { country: country.name, currency: country.currencyCode },
      period: retrieved.period,
    });
  } catch (err) {
    if (err instanceof AiError) {
      const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      if (RETRYABLE.has(err.code) && !lastAttempt) throw err;
      return fail(err.message);
    }
    throw err;
  }
  const { report: draft, usage, model } = res;

  const ev = new Map(retrieved.items.map((e) => [e.id, e]));
  const cited = new Set<string>([
    ...draft.sections.flatMap((s) => s.findings.flatMap((f) => f.evidenceIds)),
    ...draft.opportunities.flatMap((f) => f.evidenceIds),
    ...draft.risks.flatMap((f) => f.evidenceIds),
    ...draft.recommendations.flatMap((r) => r.evidenceIds),
  ]);
  const limitations = [
    ...retrieved.items
      .filter((e) => e.provenance === "missing")
      .map((e) => `${e.title}: ${e.text}`),
    ...draft.missingData,
    ...draft.warnings,
  ];

  await deps.db.transaction(async (tx) => {
    await tx.delete(aiRecommendations).where(eq(aiRecommendations.reportId, report.id));
    await tx.delete(sourceReferences).where(eq(sourceReferences.reportId, report.id));
    if (draft.recommendations.length)
      await tx.insert(aiRecommendations).values(
        draft.recommendations.map((r) => ({
          reportId: report.id,
          kind: r.kind,
          body: r.body,
          provenance: r.provenance,
          confidenceLevel: r.confidence,
        })),
      );
    const refs = [...cited].map((id) => ev.get(id)!).filter(Boolean) as EvidenceItem[];
    if (refs.length)
      await tx.insert(sourceReferences).values(
        refs.map((e, i) => ({
          reportId: report.id,
          dataSourceId: e.refs.dataSourceId ?? null,
          observationId: e.refs.observationIds?.at(-1) ?? null,
          title: `${e.id}: ${e.title}`,
          excerpt: e.text,
          observedAt: e.observedAt ? new Date(e.observedAt) : null,
          sortOrder: i,
        })),
      );
    await tx
      .update(aiReports)
      .set({
        status: "completed",
        title: draft.title || report.title,
        content: { ...draft, evidence: retrieved.items },
        methodology: methodology(country.name, model, draft.warnings.length),
        limitations,
        periodStart: retrieved.period.start ? new Date(retrieved.period.start) : null,
        periodEnd: retrieved.period.end ? new Date(retrieved.period.end) : null,
        model,
        error: null,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(aiReports.id, report.id));
    await tx.insert(usageRecords).values({
      userId: report.userId,
      metric: "ai_tokens",
      quantity: usage.inputTokens + usage.outputTokens,
      metadata: { purpose: "report", reportId: report.id, model, ...usage },
    });
  });
  deps.logger.info("report completed", {
    reportId: report.id,
    cited: cited.size,
    removed: draft.warnings.length,
  });
  return { completed: report.id, cited: cited.size, removedStatements: draft.warnings.length };
}

/** Embeds product documents whose content changed (embedding-generation queue). No-op when embeddings are off. */
export async function processEmbeddings(deps: AiDeps, job: JobLike<EmbeddingJobData>) {
  if (!deps.embeddings) return { skipped: "embeddings disabled" };
  const docs = await productEmbeddingDocuments(deps.db, job.data.ownerIds);
  const stale = await staleEmbeddings(deps.db, "product", deps.embeddings.model, docs);
  if (!stale.length) return { embedded: 0, unchanged: docs.length };
  const res = await deps.embeddings.embed(
    stale.map((d) => d.content),
    "document",
  );
  for (const [i, d] of stale.entries())
    await upsertEmbedding(deps.db, {
      ownerType: "product",
      ownerId: d.ownerId,
      model: res.model,
      content: d.content,
      contentHash: d.contentHash,
      vector: res.vectors[i]!,
    });
  deps.logger.info("embeddings updated", { embedded: stale.length, tokens: res.tokens });
  return { embedded: stale.length, unchanged: docs.length - stale.length, tokens: res.tokens };
}
