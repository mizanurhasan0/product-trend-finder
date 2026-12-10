import type { DataProvenance } from "@gpi/shared-types";
import { extractNumbers, groundStatements, type GroundedStatement } from "./grounding.js";
import { ADVISOR_SYSTEM, QUERY_ANALYSIS_SYSTEM, REPORT_SYSTEM } from "./prompts.js";
import {
  advisorAnswerSchema,
  queryAnalysisSchema,
  reportDraftSchema,
  type QueryAnalysis,
  type UNAVAILABLE_DATA,
} from "./schemas.js";
import type { ChatTurn, EvidenceItem, LlmProvider, LlmUsage } from "./types.js";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Evidence as tagged blocks; text is escaped so stored data cannot close the tags. */
export function formatEvidence(items: EvidenceItem[]): string {
  if (!items.length) return "<evidence_set>(no evidence found)</evidence_set>";
  return `<evidence_set>\n${items
    .map(
      (e) =>
        `<evidence id="${e.id}" kind="${e.kind}" provenance="${e.provenance}" source="${escape(e.source?.name ?? "platform")}" observed="${e.observedAt ?? "n/a"}">\n${escape(e.title)}\n${escape(e.text)}\n</evidence>`,
    )
    .join("\n")}\n</evidence_set>`;
}

const addUsage = (a: LlmUsage, b: LlmUsage): LlmUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

export const UNAVAILABLE_TEXT: Record<(typeof UNAVAILABLE_DATA)[number], string> = {
  sales_volume: "Sales volume: no connected source provides sales data.",
  absolute_search_volume:
    "Absolute search volume: Google Trends only provides a relative 0-100 index.",
  supplier_prices: "Supplier prices: no supplier data source is connected yet.",
  market_size: "Market size: not measured by any connected source.",
  profit_margin: "Profit margin: needs your own unit cost; the platform does not estimate costs.",
  foreign_market_data: "Data for countries other than the enabled market(s) is not collected.",
};

/** Step 1: understand the question (intent, countries, product terms, budget, data it needs). */
export async function analyzeQuestion(
  llm: LlmProvider,
  question: string,
  history: ChatTurn[] = [],
) {
  const context = history.length
    ? `Earlier in this conversation:\n${history
        .slice(-4)
        .map((t) => `${t.role}: ${t.content.slice(0, 500)}`)
        .join("\n")}\n\n`
    : "";
  const res = await llm.generate({
    purpose: "query-analysis",
    system: QUERY_ANALYSIS_SYSTEM,
    messages: [{ role: "user", content: `${context}<question>${escape(question)}</question>` }],
    schema: queryAnalysisSchema,
    maxTokens: 4_000,
  });
  return res;
}

export interface GroundedAnswer {
  summary: string;
  findings: GroundedStatement[];
  risks: GroundedStatement[];
  missingData: string[];
  followUpQuestions: string[];
  warnings: string[];
}

function checkSummary(
  summary: string,
  allowedText: string,
  label: string,
  warnings: string[],
): string {
  const allowed = extractNumbers(allowedText);
  const bad = extractNumbers(summary).filter(
    (n) => !allowed.some((e) => e === n || Math.round(e) === n || Math.round(e * 10) / 10 === n),
  );
  if (!bad.length) return summary;
  warnings.push(
    `${label}: the summary contained number(s) not found in the evidence (${bad.join(", ")}) and was withheld.`,
  );
  return "";
}

/** Step 2: answer from retrieved evidence; output is grounded before it is returned. */
export async function answerQuestion(
  llm: LlmProvider,
  args: {
    question: string;
    history: ChatTurn[];
    evidence: EvidenceItem[];
    analysis: QueryAnalysis;
    market: { country: string; currency: string };
  },
) {
  const res = await llm.generate({
    purpose: "advisor-answer",
    system: ADVISOR_SYSTEM,
    messages: [
      ...args.history.slice(-6),
      {
        role: "user",
        content: `Market: ${args.market.country} (currency ${args.market.currency}). Today: ${new Date().toISOString().slice(0, 10)}.\n${formatEvidence(args.evidence)}\n<question>${escape(args.question)}</question>`,
      },
    ],
    schema: advisorAnswerSchema,
  });
  const ctx = { evidence: new Map(args.evidence.map((e) => [e.id, e])), userText: args.question };
  const f = groundStatements(res.data.findings, ctx, "Findings");
  const r = groundStatements(res.data.risks, ctx, "Risks");
  const warnings = [...f.warnings, ...r.warnings];
  const evidenceText = args.evidence
    .map((e) => `${e.title} ${e.text} ${e.observedAt ?? ""}`)
    .join(" ");
  const summary = checkSummary(
    res.data.summary,
    `${evidenceText} ${args.question}`,
    "Summary",
    warnings,
  );
  const missing = [
    ...args.analysis.needsData.map((k) => UNAVAILABLE_TEXT[k]),
    ...res.data.missingData,
  ];
  const answer: GroundedAnswer = {
    summary,
    findings: f.kept,
    risks: r.kept,
    missingData: [...new Set(missing)],
    followUpQuestions: res.data.followUpQuestions.slice(0, 4),
    warnings,
  };
  return { answer, usage: res.usage, model: res.model };
}

export interface GroundedRecommendation {
  body: string;
  kind: "opportunity" | "risk" | "action";
  confidence: "low" | "medium" | "high";
  evidenceIds: string[];
  provenance: DataProvenance;
}

export interface GroundedReport {
  title: string;
  executiveSummary: string;
  sections: { heading: string; findings: GroundedStatement[] }[];
  opportunities: GroundedStatement[];
  risks: GroundedStatement[];
  recommendations: GroundedRecommendation[];
  missingData: string[];
  warnings: string[];
}

/** Report Generator: one structured draft from the evidence, grounded the same way as advisor answers. */
export async function draftReport(
  llm: LlmProvider,
  args: {
    subject: string;
    language: "en" | "bn";
    evidence: EvidenceItem[];
    market: { country: string; currency: string };
    period: { start: string | null; end: string | null };
  },
) {
  const res = await llm.generate({
    purpose: "report",
    system: REPORT_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Subject: ${escape(args.subject)}\nLanguage: ${args.language === "bn" ? "Bengali" : "English"}\nMarket: ${args.market.country} (currency ${args.market.currency})\nAnalysis period: ${args.period.start ?? "n/a"} to ${args.period.end ?? "n/a"}\n${formatEvidence(args.evidence)}`,
      },
    ],
    schema: reportDraftSchema,
  });
  const ctx = { evidence: new Map(args.evidence.map((e) => [e.id, e])), userText: args.subject };
  const warnings: string[] = [];
  const sections = res.data.sections
    .map((s) => {
      const g = groundStatements(s.findings, ctx, s.heading);
      warnings.push(...g.warnings);
      return { heading: s.heading, findings: g.kept };
    })
    .filter((s) => s.findings.length > 0);
  const o = groundStatements(res.data.opportunities, ctx, "Opportunities");
  const r = groundStatements(res.data.risks, ctx, "Risks");
  const rec = groundStatements(
    res.data.recommendations.map((x) => ({
      statement: x.body,
      kind: "recommendation" as const,
      evidenceIds: x.evidenceIds,
    })),
    ctx,
    "Recommendations",
  );
  warnings.push(...o.warnings, ...r.warnings, ...rec.warnings);
  const recommendations = rec.kept.map((k) => {
    const src = res.data.recommendations.find((x) => x.body === k.statement)!;
    return {
      body: k.statement,
      kind: src.kind,
      confidence: src.confidence,
      evidenceIds: k.evidenceIds,
      provenance: k.provenance,
    };
  });
  const evidenceText = args.evidence
    .map((e) => `${e.title} ${e.text} ${e.observedAt ?? ""}`)
    .join(" ");
  const report: GroundedReport = {
    title: res.data.title,
    executiveSummary: checkSummary(
      res.data.executiveSummary,
      `${evidenceText} ${args.subject}`,
      "Executive summary",
      warnings,
    ),
    sections,
    opportunities: o.kept,
    risks: r.kept,
    recommendations,
    missingData: [...new Set(res.data.missingData)],
    warnings,
  };
  return { report, usage: res.usage, model: res.model };
}

export { addUsage };
