"use client";

import { useParams } from "next/navigation";
import { ReportView } from "@/components/ai/report-view";
import { ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { useSharedReport } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n";

/** Public read-only view of a report whose owner created a share link. No login required. */
export default function SharedReportPage() {
  const { token } = useParams<{ token: string }>();
  const { t } = useI18n();
  const report = useSharedReport(token);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
        {t("appName")} · {t("rep_sharedNote")}
      </p>
      {report.isPending && <Skeleton className="h-96" />}
      {report.isError && <ErrorState error={report.error} />}
      {report.data && (
        <>
          <PageHeader title={report.data.content?.title ?? report.data.title} />
          <ReportView r={report.data} />
        </>
      )}
    </main>
  );
}
