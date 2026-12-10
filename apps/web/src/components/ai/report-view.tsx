"use client";

import type { ReportDetail } from "@/lib/types";
import { formatDate, useI18n, type MessageKey } from "@/lib/i18n";
import { Card, SectionTitle } from "@/components/ui";
import { EvidenceCard, PlainList, ProvBadge, StatementList, WarningList } from "./evidence";

/** Read-only rendering of a completed report (used by the owner view and the shared link). */
export function ReportView({ r }: { r: ReportDetail }) {
  const { t, locale } = useI18n();
  const c = r.content;
  if (!c) return null;
  const ev = new Map(c.evidence.map((e) => [e.id, e]));
  return (
    <div className="space-y-6">
      <Card>
        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-[var(--color-muted-foreground)]">{t("rep_country")}</dt>
            <dd className="font-medium">
              {r.country ? `${r.country.name} (${r.country.currency})` : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--color-muted-foreground)]">{t("rep_period")}</dt>
            <dd className="font-medium">
              {formatDate(locale, r.periodStart)} – {formatDate(locale, r.periodEnd)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--color-muted-foreground)]">{t("rep_generated")}</dt>
            <dd className="font-medium">{formatDate(locale, r.completedAt)}</dd>
          </div>
          <div>
            <dt className="text-[var(--color-muted-foreground)]">{t("ai_model")}</dt>
            <dd className="font-medium">{r.model ?? "—"}</dd>
          </div>
        </dl>
      </Card>

      <Card>
        <SectionTitle aside={<ProvBadge provenance="ai_generated" />}>
          {t("rep_summary")}
        </SectionTitle>
        <p className="text-sm leading-relaxed">
          {c.executiveSummary || (
            <span className="text-[var(--color-muted-foreground)]">{t("ai_summaryWithheld")}</span>
          )}
        </p>
      </Card>

      {c.sections.map((s) => (
        <Card key={s.heading}>
          <SectionTitle>{s.heading}</SectionTitle>
          <StatementList items={s.findings} evidence={ev} />
        </Card>
      ))}

      {(c.opportunities.length > 0 || c.risks.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {c.opportunities.length > 0 && (
            <Card>
              <SectionTitle>{t("rep_opportunities")}</SectionTitle>
              <StatementList items={c.opportunities} evidence={ev} />
            </Card>
          )}
          {c.risks.length > 0 && (
            <Card>
              <SectionTitle>{t("ai_risks")}</SectionTitle>
              <StatementList items={c.risks} evidence={ev} />
            </Card>
          )}
        </div>
      )}

      {c.recommendations.length > 0 && (
        <Card>
          <SectionTitle>{t("rep_recommendations")}</SectionTitle>
          <StatementList
            items={c.recommendations.map((x) => ({
              statement: x.body,
              kind: "recommendation" as const,
              evidenceIds: x.evidenceIds,
              provenance: x.provenance,
            }))}
            evidence={ev}
            extra={(i) => (
              <span className="text-xs text-[var(--color-muted-foreground)]">
                {t("rep_confidence")}: {t(`conf_${c.recommendations[i]!.confidence}` as MessageKey)}
              </span>
            )}
          />
        </Card>
      )}

      <Card className="space-y-4">
        <PlainList title={t("ai_missing")} items={c.missingData} />
        <PlainList
          title={t("rep_limitations")}
          items={r.limitations.filter((l) => !c.warnings.includes(l))}
        />
        <WarningList title={t("ai_removed")} items={c.warnings} />
        {r.methodology && (
          <div className="text-sm">
            <p className="font-medium">{t("rep_methodology")}</p>
            <p className="mt-1 text-[var(--color-muted-foreground)]">{r.methodology}</p>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>
          {t("rep_sources")} ({c.evidence.length})
        </SectionTitle>
        <div className="space-y-2">
          {c.evidence.map((e) => (
            <EvidenceCard key={e.id} e={e} />
          ))}
        </div>
      </Card>
    </div>
  );
}
