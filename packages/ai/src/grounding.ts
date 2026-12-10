import type { DataProvenance } from "@gpi/shared-types";
import type { EvidenceItem } from "./types.js";
import type { StatementKind } from "./schemas.js";

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const EVIDENCE_REF = /\bE\d+\b/g;
const NUMBER = /[0-9০-৯]+(?:[.,][0-9০-৯]+)*/g;

/** Every number written in a text, with Bengali digits normalised and digit-grouping commas removed. */
export function extractNumbers(text: string): number[] {
  const out: number[] = [];
  for (const raw of text.replace(EVIDENCE_REF, " ").match(NUMBER) ?? []) {
    const ascii = [...raw]
      .map((ch) => (BN_DIGITS.includes(ch) ? String(BN_DIGITS.indexOf(ch)) : ch))
      .join("");
    // "50,000" / "1,00,000" are grouping; a single "," followed by 1-2 digits at the end is treated as a decimal comma
    const normalised = /^\d+,\d{1,2}$/.test(ascii)
      ? ascii.replace(",", ".")
      : ascii.replace(/,/g, "");
    const n = Number(normalised);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** True if `n` is a faithful (possibly rounded) copy of one of `allowed`. */
function supported(n: number, allowed: number[]): boolean {
  return allowed.some(
    (e) =>
      Math.abs(n - e) < 1e-9 ||
      Math.round(e) === n ||
      Math.round(e * 10) / 10 === n ||
      Math.round(e * 100) / 100 === n ||
      Math.abs(n) === Math.abs(e),
  );
}

const FACTUAL: DataProvenance[] = ["verified", "historical"];

export interface GroundingContext {
  evidence: Map<string, EvidenceItem>;
  /** Text the user supplied (their question); numbers in it may be repeated. */
  userText: string;
}

export interface GroundedStatement {
  statement: string;
  kind: StatementKind;
  evidenceIds: string[];
  /** Provenance label shown to the user, derived from kind + cited evidence (never chosen by the model). */
  provenance: DataProvenance;
}

export interface GroundingOutcome<T> {
  kept: T[];
  warnings: string[];
}

/**
 * Enforces the evidence rules on model statements:
 *  - every cited ID must exist in the retrieved evidence;
 *  - verified facts and estimates must cite evidence; a "verified fact" citing anything but verified/historical
 *    evidence is relabelled as an estimate;
 *  - every number in a statement must appear in its cited evidence or the user's own text.
 * Rejected statements are dropped and reported in `warnings` - nothing is silently rewritten.
 */
export function groundStatements(
  items: { statement: string; kind: StatementKind; evidenceIds: string[] }[],
  ctx: GroundingContext,
  label: string,
): GroundingOutcome<GroundedStatement> {
  const kept: GroundedStatement[] = [];
  const warnings: string[] = [];
  const userNumbers = extractNumbers(ctx.userText);
  for (const item of items) {
    const ids = [...new Set(item.evidenceIds.map((s) => s.trim()))];
    const unknown = ids.filter((id) => !ctx.evidence.has(id));
    if (unknown.length) {
      warnings.push(`${label}: removed a statement citing unknown evidence ${unknown.join(", ")}.`);
      continue;
    }
    const cited = ids.map((id) => ctx.evidence.get(id)!);
    let kind = item.kind;
    if ((kind === "verified_fact" || kind === "estimate") && cited.length === 0) {
      warnings.push(`${label}: removed a ${kind.replace("_", " ")} that cited no evidence.`);
      continue;
    }
    if (kind === "verified_fact" && cited.some((e) => !FACTUAL.includes(e.provenance))) {
      kind = "estimate";
      warnings.push(
        `${label}: a statement presented as a verified fact relies on estimated data and is labelled as an estimate.`,
      );
    }
    const allowed = [
      ...userNumbers,
      ...cited.flatMap((e) => extractNumbers(`${e.title} ${e.text} ${e.observedAt ?? ""}`)),
    ];
    const unsupported = extractNumbers(item.statement).filter((n) => !supported(n, allowed));
    if (unsupported.length) {
      warnings.push(
        `${label}: removed a statement containing number(s) not found in its cited evidence (${unsupported.join(", ")}).`,
      );
      continue;
    }
    const provenance: DataProvenance =
      kind === "verified_fact"
        ? cited.some((e) => e.provenance === "historical")
          ? "historical"
          : "verified"
        : kind === "estimate"
          ? "estimated"
          : "ai_generated";
    kept.push({ statement: item.statement, kind, evidenceIds: ids, provenance });
  }
  return { kept, warnings };
}
