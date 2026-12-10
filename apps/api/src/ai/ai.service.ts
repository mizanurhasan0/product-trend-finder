import { writeXlsx } from "../common/xlsx.js";
import { randomBytes } from "node:crypto";
import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  AiError,
  aiStatus,
  analyzeQuestion,
  answerQuestion,
  addUsage,
  type ChatTurn,
  type EmbeddingProvider,
  type LlmProvider,
} from "@gpi/ai";
import {
  aiConversations,
  aiRecommendations,
  aiReports,
  countries,
  products,
  retrieveEvidence,
  sourceReferences,
  usageRecords,
} from "@gpi/db";
import {
  QUEUE_NAMES,
  type AdvisorAnswerDto,
  type AiReportJobData,
  type AuthUser,
  type EvidenceItem,
} from "@gpi/shared-types";
import type { AskInput, CreateReportInput, PaginationQuery } from "@gpi/validation";
import { and, asc, count, desc, eq } from "drizzle-orm";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { QUEUES, type QueueRegistry } from "../queues/queues.module.js";
import { EMBEDDINGS, LLM } from "./ai.providers.js";

export interface StoredUserMessage {
  role: "user";
  content: string;
  createdAt: string;
}
export interface StoredAssistantMessage {
  role: "assistant";
  answer: AdvisorAnswerDto;
  evidence: EvidenceItem[];
  analysis: { intent: string; language: string; countryCodes: string[] };
  model: string;
  createdAt: string;
}
type StoredMessage = StoredUserMessage | StoredAssistantMessage;

/** Maps provider failures to honest HTTP errors (never a fabricated answer). */
export function aiHttpError(err: unknown): never {
  if (!(err instanceof AiError)) throw err;
  const body = { message: err.message, code: `AI_${err.code.toUpperCase()}` };
  switch (err.code) {
    case "not_configured":
      throw new ServiceUnavailableException(body);
    case "rate_limited":
      throw new HttpException(body, HttpStatus.TOO_MANY_REQUESTS);
    case "refused":
      throw new UnprocessableEntityException(body);
    default:
      throw new BadGatewayException(body);
  }
}

const NOT_CONFIGURED = {
  message:
    "AI is not configured on this server. An administrator must set AI_PROVIDER and its API key.",
  code: "AI_NOT_CONFIGURED",
};

/** Plain-text version of an assistant turn for conversation context. */
function turnText(m: StoredMessage): ChatTurn {
  if (m.role === "user") return { role: "user", content: m.content };
  const a = m.answer;
  return {
    role: "assistant",
    content: [a.summary, ...a.findings.map((f) => `- ${f.statement}`)]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000),
  };
}

@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(LLM) private readonly llm: LlmProvider | null,
    @Inject(EMBEDDINGS) private readonly embeddings: EmbeddingProvider | null,
    @Inject(QUEUES) private readonly queues: QueueRegistry,
  ) {}

  status() {
    return aiStatus(this.llm, this.embeddings);
  }

  private requireLlm(): LlmProvider {
    if (!this.llm) throw new ServiceUnavailableException(NOT_CONFIGURED);
    return this.llm;
  }

  private async country(code?: string) {
    const [c] = await this.db
      .select()
      .from(countries)
      .where(code ? eq(countries.code, code) : eq(countries.enabled, true))
      .orderBy(asc(countries.code))
      .limit(1);
    if (!c || !c.enabled)
      throw new BadRequestException(
        code ? `Country ${code} is not enabled` : "No country is enabled",
      );
    return c;
  }

  private async recordUsage(userId: string, tokens: number, metadata: Record<string, unknown>) {
    await this.db
      .insert(usageRecords)
      .values({ userId, metric: "ai_tokens", quantity: tokens, metadata });
  }

  /** AI Advisor: analyse -> retrieve evidence -> answer -> ground. Stores the turn in the user's conversation. */
  async ask(user: AuthUser, input: AskInput) {
    const llm = this.requireLlm();
    const c = await this.country(input.country);
    let conversation: typeof aiConversations.$inferSelect | undefined;
    if (input.conversationId) {
      [conversation] = await this.db
        .select()
        .from(aiConversations)
        .where(
          and(eq(aiConversations.id, input.conversationId), eq(aiConversations.userId, user.id)),
        );
      if (!conversation) throw new NotFoundException("Conversation not found");
    }
    const previous = (conversation?.messages ?? []) as StoredMessage[];
    const history = previous.map(turnText);

    try {
      const analysis = await analyzeQuestion(llm, input.question, history);
      let queryVector: { model: string; vector: number[] } | null = null;
      const retrievalNotes: string[] = [];
      if (this.embeddings) {
        try {
          const e = await this.embeddings.embed([input.question], "query");
          queryVector = { model: e.model, vector: e.vectors[0]! };
        } catch (err) {
          this.log.warn(`query embedding failed: ${(err as Error).message}`);
          retrievalNotes.push(
            "Semantic search was unavailable for this question; keyword matching was used.",
          );
        }
      }
      const retrieved = await retrieveEvidence(this.db, {
        countryId: c.id,
        countryCode: c.code,
        userId: user.id,
        question: input.question,
        terms: analysis.data.productTerms,
        intent: analysis.data.intent,
        queryVector,
      });
      const res = await answerQuestion(llm, {
        question: input.question,
        history,
        evidence: retrieved.items,
        analysis: analysis.data,
        market: { country: c.name, currency: c.currencyCode },
      });
      const otherCountries = analysis.data.countryCodes
        .map((x) => x.toUpperCase())
        .filter((x) => x !== c.code);
      const answer: AdvisorAnswerDto = {
        ...res.answer,
        missingData: [
          ...otherCountries.map(
            (x) => `No data is collected for ${x}; only ${c.code} evidence was used.`,
          ),
          ...res.answer.missingData,
        ],
        warnings: [...retrievalNotes, ...res.answer.warnings],
      };
      const usage = addUsage(analysis.usage, res.usage);
      const now = new Date().toISOString();
      const assistant: StoredAssistantMessage = {
        role: "assistant",
        answer,
        evidence: retrieved.items,
        analysis: {
          intent: analysis.data.intent,
          language: analysis.data.language,
          countryCodes: analysis.data.countryCodes,
        },
        model: res.model,
        createdAt: now,
      };
      const messages: StoredMessage[] = [
        ...previous,
        { role: "user", content: input.question, createdAt: now },
        assistant,
      ];
      let conversationId = conversation?.id;
      if (conversation) {
        await this.db
          .update(aiConversations)
          .set({ messages, updatedAt: new Date() })
          .where(eq(aiConversations.id, conversation.id));
      } else {
        const [row] = await this.db
          .insert(aiConversations)
          .values({
            userId: user.id,
            countryId: c.id,
            title: input.question.slice(0, 120),
            messages,
          })
          .returning({ id: aiConversations.id });
        conversationId = row!.id;
      }
      await this.recordUsage(user.id, usage.inputTokens + usage.outputTokens, {
        purpose: "advisor",
        model: res.model,
        conversationId,
        ...usage,
      });
      return { conversationId, message: assistant };
    } catch (err) {
      aiHttpError(err);
    }
  }

  async conversations(userId: string, q: PaginationQuery) {
    const where = eq(aiConversations.userId, userId);
    const [{ total }] = (await this.db
      .select({ total: count() })
      .from(aiConversations)
      .where(where)) as [{ total: number }];
    const items = await this.db
      .select({
        id: aiConversations.id,
        title: aiConversations.title,
        updatedAt: aiConversations.updatedAt,
      })
      .from(aiConversations)
      .where(where)
      .orderBy(desc(aiConversations.updatedAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return {
      items,
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.ceil(total / q.pageSize),
      },
    };
  }

  async conversation(userId: string, id: string) {
    const [row] = await this.db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, userId)));
    if (!row) throw new NotFoundException("Conversation not found");
    return row;
  }

  async deleteConversation(userId: string, id: string) {
    const res = await this.db
      .delete(aiConversations)
      .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, userId)))
      .returning({ id: aiConversations.id });
    if (!res.length) throw new NotFoundException("Conversation not found");
  }

  /** Queues a report; the data worker generates it (long-running work stays out of the request). */
  async createReport(user: AuthUser, input: CreateReportInput) {
    this.requireLlm();
    const c = await this.country(input.country);
    let title = `Market overview: ${c.name}`;
    if (input.kind === "product") {
      const [p] = await this.db.select().from(products).where(eq(products.id, input.productId!));
      if (!p || !p.isActive) throw new NotFoundException("Product not found");
      title = `Product report: ${p.canonicalName}`;
    }
    const [report] = await this.db
      .insert(aiReports)
      .values({
        userId: user.id,
        countryId: c.id,
        kind: input.kind,
        productId: input.kind === "product" ? input.productId! : null,
        language: input.language,
        title,
      })
      .returning();
    const data: AiReportJobData = { reportId: report!.id };
    await this.queues
      .get(QUEUE_NAMES.aiReportGeneration)!
      .add("generate", data, { jobId: `report-${report!.id}` });
    return this.publicReport(report!);
  }

  private publicReport(r: typeof aiReports.$inferSelect) {
    const { userId: _userId, shareToken, ...rest } = r;
    return { ...rest, shareToken: r.isShared ? shareToken : null };
  }

  async reports(userId: string, q: PaginationQuery) {
    const where = eq(aiReports.userId, userId);
    const [{ total }] = (await this.db.select({ total: count() }).from(aiReports).where(where)) as [
      { total: number },
    ];
    const items = await this.db
      .select({
        id: aiReports.id,
        kind: aiReports.kind,
        title: aiReports.title,
        status: aiReports.status,
        language: aiReports.language,
        productId: aiReports.productId,
        isShared: aiReports.isShared,
        createdAt: aiReports.createdAt,
        completedAt: aiReports.completedAt,
      })
      .from(aiReports)
      .where(where)
      .orderBy(desc(aiReports.createdAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return {
      items,
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages: Math.ceil(total / q.pageSize),
      },
    };
  }

  private async withDetails(r: typeof aiReports.$inferSelect) {
    const [country] = await this.db.select().from(countries).where(eq(countries.id, r.countryId));
    const recommendations = await this.db
      .select()
      .from(aiRecommendations)
      .where(eq(aiRecommendations.reportId, r.id))
      .orderBy(asc(aiRecommendations.createdAt));
    const sources = await this.db
      .select()
      .from(sourceReferences)
      .where(eq(sourceReferences.reportId, r.id))
      .orderBy(asc(sourceReferences.sortOrder));
    return {
      ...this.publicReport(r),
      country: country
        ? { code: country.code, name: country.name, currency: country.currencyCode }
        : null,
      recommendations: recommendations.map((x) => ({
        ...x,
        confidence: x.confidence === null ? null : Number(x.confidence),
      })),
      sources,
    };
  }

  async report(userId: string, id: string) {
    const [r] = await this.db
      .select()
      .from(aiReports)
      .where(and(eq(aiReports.id, id), eq(aiReports.userId, userId)));
    if (!r) throw new NotFoundException("Report not found");
    return this.withDetails(r);
  }

  async deleteReport(userId: string, id: string) {
    const res = await this.db
      .delete(aiReports)
      .where(and(eq(aiReports.id, id), eq(aiReports.userId, userId)))
      .returning({ id: aiReports.id });
    if (!res.length) throw new NotFoundException("Report not found");
  }

  /** Turns the private share link on (new random token) or off (token revoked). */
  async share(userId: string, id: string, shared: boolean) {
    const [r] = await this.db
      .select()
      .from(aiReports)
      .where(and(eq(aiReports.id, id), eq(aiReports.userId, userId)));
    if (!r) throw new NotFoundException("Report not found");
    if (shared && r.status !== "completed")
      throw new BadRequestException("Only completed reports can be shared");
    const [updated] = await this.db
      .update(aiReports)
      .set({
        isShared: shared,
        shareToken: shared ? randomBytes(24).toString("base64url") : null,
        updatedAt: new Date(),
      })
      .where(eq(aiReports.id, id))
      .returning();
    return this.publicReport(updated!);
  }

  async shared(token: string) {
    const [r] = await this.db
      .select()
      .from(aiReports)
      .where(
        and(
          eq(aiReports.shareToken, token),
          eq(aiReports.isShared, true),
          eq(aiReports.status, "completed"),
        ),
      );
    if (!r) throw new NotFoundException("Report not found");
    const { shareToken: _t, ...rest } = await this.withDetails(r);
    return rest;
  }

  /** CSV of every statement with its label, provenance and evidence sources. */
  /** Every statement of a completed report as rows, shared by the CSV and Excel exports. */
  private async reportRows(userId: string, id: string) {
    const r = await this.report(userId, id);
    if (r.status !== "completed") throw new BadRequestException("Report is not completed");
    const content = r.content as {
      executiveSummary: string;
      sections: {
        heading: string;
        findings: { statement: string; kind: string; provenance: string; evidenceIds: string[] }[];
      }[];
      opportunities: {
        statement: string;
        kind: string;
        provenance: string;
        evidenceIds: string[];
      }[];
      risks: { statement: string; kind: string; provenance: string; evidenceIds: string[] }[];
      recommendations: {
        body: string;
        confidence: string;
        provenance: string;
        evidenceIds: string[];
      }[];
      evidence: EvidenceItem[];
    };
    const ev = new Map(content.evidence.map((e) => [e.id, e]));
    const src = (ids: string[]) =>
      ids
        .map((i) => {
          const e = ev.get(i);
          return e
            ? `${i}: ${e.title} (${e.source?.name ?? "platform"}, ${e.observedAt ?? "n/a"})`
            : i;
        })
        .join(" | ");
    const lines = [["section", "label", "provenance", "statement", "confidence", "sources"]];
    lines.push(["Executive summary", "insight", "ai_generated", content.executiveSummary, "", ""]);
    for (const s of content.sections)
      for (const f of s.findings)
        lines.push([s.heading, f.kind, f.provenance, f.statement, "", src(f.evidenceIds)]);
    for (const f of content.opportunities)
      lines.push(["Opportunities", f.kind, f.provenance, f.statement, "", src(f.evidenceIds)]);
    for (const f of content.risks)
      lines.push(["Risks", f.kind, f.provenance, f.statement, "", src(f.evidenceIds)]);
    for (const x of content.recommendations)
      lines.push([
        "Recommendations",
        "recommendation",
        x.provenance,
        x.body,
        x.confidence,
        src(x.evidenceIds),
      ]);
    return { report: r, content, lines };
  }

  async reportCsv(userId: string, id: string): Promise<{ filename: string; csv: string }> {
    const { lines } = await this.reportRows(userId, id);
    const cell = (v: string) => {
      const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // neutralise spreadsheet formulas
      return `"${s.replace(/"/g, '""')}"`;
    };
    return {
      filename: `report-${id}.csv`,
      csv: "﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n",
    };
  }

  /** Excel workbook: overview, statements and sources. Cells are written as text, never as formulas. */
  async reportXlsx(userId: string, id: string): Promise<{ filename: string; buffer: Buffer }> {
    const { report: r, content, lines } = await this.reportRows(userId, id);
    const d = (v: unknown) => (v ? new Date(String(v)).toISOString().slice(0, 10) : "");
    const overview: string[][] = [
      ["Title", String((content as { title?: string }).title ?? r.title)],
      ["Country", r.country ? `${r.country.name} (${r.country.currency})` : ""],
      ["Analysis period", `${d(r.periodStart)} – ${d(r.periodEnd)}`],
      ["Generated", d(r.completedAt)],
      ["Model", String(r.model ?? "")],
      ["Methodology", String(r.methodology ?? "")],
      ["Limitations", (r.limitations as string[]).join("\n")],
      [
        "Labels",
        "verified_fact / estimate / insight / recommendation; provenance is derived from the cited evidence",
      ],
    ];
    const buffer = writeXlsx([
      { name: "Overview", widths: [22, 100], rows: overview, boldFirstColumn: true, wrap: [1] },
      {
        name: "Statements",
        widths: [22, 16, 14, 80, 12, 60],
        rows: [
          ["Section", "Label", "Provenance", "Statement", "Confidence", "Sources"],
          ...lines.slice(1),
        ],
        header: true,
        wrap: [3],
      },
      {
        name: "Sources",
        widths: [6, 40, 14, 14, 22, 12, 80],
        rows: [
          ["Id", "Title", "Kind", "Provenance", "Source", "Observed", "Detail"],
          ...content.evidence.map((e) => [
            e.id,
            e.title,
            e.kind,
            e.provenance,
            e.source?.name ?? "platform",
            e.observedAt ?? "",
            e.text,
          ]),
        ],
        header: true,
        wrap: [6],
      },
    ]);
    return { filename: `report-${id}.xlsx`, buffer };
  }
}
