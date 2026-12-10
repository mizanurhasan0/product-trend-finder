"use client";

import { QueryError } from "@/components/admin-guard";
import { Card, EmptyState, Notice, PageHeader, Skeleton } from "@/components/ui";
import { useScoringConfig } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n } from "@/lib/i18n";

export default function ScoringPage() {
  const { t, locale } = useI18n();
  const q = useScoringConfig();
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-4">
      <PageHeader title={t("nav_scoring")} subtitle={t("admin_scoringSubtitle")} />
      {q.data.versions.length === 0 && <EmptyState title={t("admin_noVersions")} />}
      {q.data.versions.map((v) => (
        <Card key={v.id}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">
              {t("admin_version")} {v.version}
            </h2>
            {v.isActive && (
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {t("admin_activeVersion")}
              </span>
            )}
            <span className="ml-auto text-xs text-[var(--color-muted-foreground)]">
              {t("admin_scoresStored")}: {formatNumber(locale, v.scores)} ·{" "}
              {formatDate(locale, v.createdAt)}
            </span>
          </div>
          <p className="mt-2 whitespace-pre-line text-sm text-[var(--color-muted-foreground)]">
            {v.methodology}
          </p>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("admin_weights")}</summary>
            <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-[var(--color-muted)] p-3 text-xs">
              {JSON.stringify(v.config, null, 2)}
            </pre>
          </details>
        </Card>
      ))}
      <Notice>{q.data.note}</Notice>
    </div>
  );
}
