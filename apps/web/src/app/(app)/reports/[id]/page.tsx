"use client";

import { Check, Copy, Download, FileSpreadsheet, Link2, Printer, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ReportStatusBadge } from "@/components/ai/report-status";
import { ReportView } from "@/components/ai/report-view";
import { Card, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { API_URL } from "@/lib/env";
import { useDeleteReport, useReport, useShareReport } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n";

const btn =
  "inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-[var(--color-muted)] disabled:opacity-50";

/** Downloads through fetch so an expired access cookie is refreshed first (a plain link could 401). */
async function download(id: string, ext: "csv" | "xlsx") {
  await api.request("GET", "/auth/me");
  const res = await fetch(`${API_URL}/ai/reports/${id}/export.${ext}`, { credentials: "include" });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `report-${id}.${ext}`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const router = useRouter();
  const report = useReport(id);
  const share = useShareReport(id);
  const del = useDeleteReport();
  const [copied, setCopied] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);

  if (report.isError)
    return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  if (report.isPending) return <Skeleton className="h-96" />;
  const r = report.data;
  const shareUrl =
    r.shareToken && typeof window !== "undefined"
      ? `${window.location.origin}/shared/${r.shareToken}`
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={r.content?.title ?? r.title}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ReportStatusBadge status={r.status} />
            {r.status === "completed" && (
              <>
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    setExportError(null);
                    download(id, "csv").catch(setExportError);
                  }}
                >
                  <Download className="size-4" aria-hidden /> {t("rep_exportCsv")}
                </button>
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    setExportError(null);
                    download(id, "xlsx").catch(setExportError);
                  }}
                >
                  <FileSpreadsheet className="size-4" aria-hidden /> {t("rep_exportXlsx")}
                </button>
                <button type="button" className={btn} onClick={() => window.print()}>
                  <Printer className="size-4" aria-hidden /> {t("rep_print")}
                </button>
                <button
                  type="button"
                  className={btn}
                  disabled={share.isPending}
                  onClick={() => share.mutate(!r.isShared)}
                >
                  <Link2 className="size-4" aria-hidden />{" "}
                  {r.isShared ? t("rep_unshare") : t("rep_share")}
                </button>
              </>
            )}
            <button
              type="button"
              className={btn}
              disabled={del.isPending}
              onClick={() => {
                if (window.confirm(t("rep_deleteConfirm")))
                  del.mutate(id, { onSuccess: () => router.push("/reports") });
              }}
            >
              <Trash2 className="size-4" aria-hidden /> {t("ai_delete")}
            </button>
          </div>
        }
      />
      {shareUrl && (
        <Card className="flex flex-wrap items-center gap-2 text-sm">
          <code className="min-w-0 flex-1 truncate">{shareUrl}</code>
          <button
            type="button"
            className={btn}
            onClick={() =>
              void navigator.clipboard.writeText(shareUrl).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              })
            }
          >
            {copied ? (
              <Check className="size-4" aria-hidden />
            ) : (
              <Copy className="size-4" aria-hidden />
            )}
            {copied ? t("rep_copied") : t("rep_copy")}
          </button>
        </Card>
      )}
      {(exportError || share.isError) && <ErrorState error={exportError ?? share.error} />}
      {(r.status === "pending" || r.status === "running") && (
        <Card>
          <p role="status" className="text-sm text-[var(--color-muted-foreground)]">
            {t("rep_inProgress")}
          </p>
          <Skeleton className="mt-3 h-24" />
        </Card>
      )}
      {r.status === "failed" && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/5 p-4 text-sm"
        >
          <p className="font-medium">{t("rep_failed")}</p>
          <p className="mt-1 text-[var(--color-muted-foreground)]">{r.error}</p>
        </div>
      )}
      {r.status === "completed" && <ReportView r={r} />}
    </div>
  );
}
