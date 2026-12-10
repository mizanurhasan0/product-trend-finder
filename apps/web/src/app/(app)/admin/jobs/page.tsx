"use client";

import { cn } from "@gpi/ui";
import { RotateCw } from "lucide-react";
import { useState } from "react";
import { QueryError } from "@/components/admin-guard";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Pager,
  Skeleton,
  TableWrap,
  buttonClass,
  tdClass,
  thClass,
} from "@/components/ui";
import { useJobs, useMe, useRetryJob } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n } from "@/lib/i18n";

const STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
const STYLE: Record<string, string> = {
  queued: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
  running: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  succeeded: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  failed: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  cancelled: "bg-zinc-500/10 text-zinc-500",
};

export default function JobsPage() {
  const { t, locale } = useI18n();
  const me = useMe();
  const [status, setStatus] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const q = useJobs(status, page);
  const retry = useRetryJob();
  const canRetry = me.data?.permissions.includes("jobs:manage");
  const pill = (on: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-sm",
      on
        ? "border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]"
        : "border-[var(--color-border)] hover:bg-[var(--color-muted)]",
    );
  return (
    <div className="space-y-4">
      <PageHeader title={t("nav_jobs")} subtitle={t("admin_jobsSubtitle")} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={!status}
          className={pill(!status)}
          onClick={() => {
            setStatus(undefined);
            setPage(1);
          }}
        >
          {t("admin_all")}
        </button>
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            className={pill(status === s)}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {q.isError && <QueryError error={q.error} onRetry={() => void q.refetch()} />}
      {retry.isError && <ErrorState error={retry.error} />}
      {q.isPending && <Skeleton className="h-64" />}
      {q.data?.items.length === 0 && <EmptyState title={t("admin_noJobs")} />}
      {!!q.data?.items.length && (
        <Card>
          <TableWrap label={t("nav_jobs")}>
            <thead>
              <tr>
                <th className={thClass}>{t("comp_source")}</th>
                <th className={thClass}>{t("status")}</th>
                <th className={thClass}>{t("admin_items")}</th>
                <th className={thClass}>{t("admin_created")}</th>
                <th className={thClass}>{t("admin_error")}</th>
                {canRetry && (
                  <th className={thClass}>
                    <span className="sr-only">{t("actions")}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {q.data.items.map((j) => (
                <tr key={j.id}>
                  <td className={tdClass}>
                    <p className="font-medium">{j.source}</p>
                    <p className="text-xs text-[var(--color-muted-foreground)]">{j.queue}</p>
                  </td>
                  <td className={tdClass}>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        STYLE[j.status] ?? STYLE.queued,
                      )}
                    >
                      {j.status}
                    </span>
                  </td>
                  <td className={`${tdClass} tabular-nums`}>
                    {j.itemsCollected === null ? "—" : formatNumber(locale, j.itemsCollected)}
                  </td>
                  <td className={`${tdClass} whitespace-nowrap`}>
                    {formatDate(locale, j.createdAt)}
                  </td>
                  <td
                    className={`${tdClass} max-w-xs text-xs text-[var(--color-muted-foreground)]`}
                  >
                    <span className="line-clamp-2">{j.error ?? ""}</span>
                  </td>
                  {canRetry && (
                    <td className={tdClass}>
                      {j.status === "failed" && (
                        <button
                          type="button"
                          className={buttonClass.secondary}
                          disabled={retry.isPending}
                          onClick={() => retry.mutate(j.id)}
                        >
                          <RotateCw className="size-4" aria-hidden /> {t("admin_retry")}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pager page={page} totalPages={q.data.meta.totalPages} onChange={setPage} />
        </Card>
      )}
    </div>
  );
}
