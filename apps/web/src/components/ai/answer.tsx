"use client";

import type { AssistantMessage } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { EvidenceCard, PlainList, ProvBadge, StatementList, WarningList } from "./evidence";

export function AnswerView({
  m,
  onFollowUp,
}: {
  m: AssistantMessage;
  onFollowUp?: (q: string) => void;
}) {
  const { t } = useI18n();
  const ev = new Map(m.evidence.map((e) => [e.id, e]));
  const a = m.answer;
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <ProvBadge provenance="ai_generated" />
        <p className="text-sm leading-relaxed">
          {a.summary || (
            <span className="text-[var(--color-muted-foreground)]">{t("ai_summaryWithheld")}</span>
          )}
        </p>
      </div>
      {a.findings.length > 0 ? (
        <div>
          <p className="mb-2 text-sm font-medium">{t("ai_findings")}</p>
          <StatementList items={a.findings} evidence={ev} />
        </div>
      ) : (
        <p className="text-sm text-[var(--color-muted-foreground)]">{t("ai_noFindings")}</p>
      )}
      {a.risks.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">{t("ai_risks")}</p>
          <StatementList items={a.risks} evidence={ev} />
        </div>
      )}
      <PlainList title={t("ai_missing")} items={a.missingData} />
      <WarningList title={t("ai_removed")} items={a.warnings} />
      {a.followUpQuestions.length > 0 && onFollowUp && (
        <div>
          <p className="mb-2 text-sm font-medium">{t("ai_followUps")}</p>
          <div className="flex flex-wrap gap-2">
            {a.followUpQuestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onFollowUp(q)}
                className="rounded-full border border-[var(--color-border)] px-3 py-1 text-xs hover:bg-[var(--color-muted)]"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">
          {t("ai_evidence")} ({m.evidence.length}) · {t("ai_model")}: {m.model}
        </summary>
        <div className="mt-3 space-y-2">
          {m.evidence.map((e) => (
            <EvidenceCard key={e.id} e={e} />
          ))}
        </div>
      </details>
    </div>
  );
}
