"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, inputClass } from "@/components/ui";
import { ReportStatusBadge } from "@/components/ai/report-status";
import { useAiStatus, useCreateReport, useReports } from "@/lib/hooks";
import { formatDate, useI18n } from "@/lib/i18n";

export default function ReportsPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const status = useAiStatus();
  const reports = useReports();
  const create = useCreateReport();
  const [language, setLanguage] = useState<"en" | "bn">(locale);
  const aiOn = status.data?.llm.enabled === true;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("rep_title")}
        subtitle={t("rep_subtitle")}
        actions={
          aiOn && (
            <div className="flex items-end gap-2">
              <label className="text-sm">
                <span className="mb-1 block text-[var(--color-muted-foreground)]">
                  {t("rep_language")}
                </span>
                <select
                  className={inputClass}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as "en" | "bn")}
                >
                  <option value="en">English</option>
                  <option value="bn">বাংলা</option>
                </select>
              </label>
              <button
                type="button"
                disabled={create.isPending}
                onClick={() =>
                  create.mutate(
                    { kind: "market", language },
                    { onSuccess: (r) => router.push(`/reports/${r.id}`) },
                  )
                }
                className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-[var(--color-primary-foreground)] disabled:opacity-50"
              >
                {t("rep_newMarket")}
              </button>
            </div>
          )
        }
      />
      {status.data && !aiOn && (
        <EmptyState title={t("ai_disabledTitle")} body={t("ai_disabledBody")} />
      )}
      {create.isError && <ErrorState error={create.error} />}
      {reports.isError && (
        <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
      )}
      {reports.isPending && <Skeleton className="h-40" />}
      {reports.data?.items.length === 0 && (
        <EmptyState title={t("rep_empty")} body={t("rep_emptyBody")} />
      )}
      {!!reports.data?.items.length && (
        <Card className="p-0">
          <ul className="divide-y divide-[var(--color-border)]">
            {reports.data.items.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/reports/${r.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-[var(--color-muted)]"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.title}</span>
                    <span className="text-xs text-[var(--color-muted-foreground)]">
                      {formatDate(locale, r.createdAt)} ·{" "}
                      {r.language === "bn" ? "বাংলা" : "English"}
                    </span>
                  </span>
                  <ReportStatusBadge status={r.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
