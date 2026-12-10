"use client";

import { cn } from "@gpi/ui";
import { useState } from "react";
import { QueryError } from "@/components/admin-guard";
import {
  Card,
  PageHeader,
  Pager,
  SectionTitle,
  Skeleton,
  TableWrap,
  tdClass,
  thClass,
} from "@/components/ui";
import { useSystemEvents, useSystemHealth } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n } from "@/lib/i18n";

const LEVEL: Record<string, string> = {
  info: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  warn: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  error: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

export default function MonitoringPage() {
  const { t, locale } = useI18n();
  const health = useSystemHealth();
  const [level, setLevel] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const events = useSystemEvents(level, page);
  const n = (v: number) => formatNumber(locale, v);
  return (
    <div className="space-y-6">
      <PageHeader title={t("nav_monitoring")} subtitle={t("admin_monitorSubtitle")} />
      {health.isError && <QueryError error={health.error} onRetry={() => void health.refetch()} />}
      {health.isPending && <Skeleton className="h-48" />}
      {health.data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {Object.entries(health.data.checks).map(([k, c]) => (
              <Card key={k}>
                <div className="flex items-center justify-between">
                  <p className="font-medium capitalize">{k}</p>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs font-medium",
                      c.status === "up"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[var(--color-danger)]",
                    )}
                  >
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        c.status === "up" ? "bg-emerald-500" : "bg-[var(--color-danger)]",
                      )}
                      aria-hidden
                    />
                    {c.status}
                  </span>
                </div>
                {c.latencyMs !== undefined && (
                  <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
                    {n(c.latencyMs)} ms
                  </p>
                )}
                {c.error && <p className="mt-1 text-xs text-[var(--color-danger)]">{c.error}</p>}
              </Card>
            ))}
          </div>
          <Card>
            <SectionTitle>{t("admin_queues")}</SectionTitle>
            <TableWrap label={t("admin_queues")}>
              <thead>
                <tr>
                  <th className={thClass}>{t("admin_queue")}</th>
                  <th className={thClass}>{t("admin_waiting")}</th>
                  <th className={thClass}>{t("admin_activeQ")}</th>
                  <th className={thClass}>{t("admin_failed")}</th>
                  <th className={thClass}>{t("admin_workers")}</th>
                </tr>
              </thead>
              <tbody>
                {health.data.queues.map((q) => (
                  <tr key={q.name}>
                    <td className={`${tdClass} font-mono text-xs`}>{q.name}</td>
                    <td className={`${tdClass} tabular-nums`}>{n(q.waiting + q.delayed)}</td>
                    <td className={`${tdClass} tabular-nums`}>{n(q.active)}</td>
                    <td
                      className={cn(
                        tdClass,
                        "tabular-nums",
                        q.failed > 0 && "font-medium text-[var(--color-danger)]",
                      )}
                    >
                      {n(q.failed)}
                    </td>
                    <td
                      className={cn(
                        tdClass,
                        "tabular-nums",
                        q.workers === 0 && "text-[var(--color-muted-foreground)]",
                      )}
                    >
                      {n(q.workers)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            {health.data.sources.length > 0 && (
              <p className="mt-3 text-sm text-[var(--color-muted-foreground)]">
                {t("admin_quota")}:{" "}
                {health.data.sources.map((s) => `${s.key} ${n(s.quotaUsedToday)}`).join(" · ")}
              </p>
            )}
          </Card>
        </>
      )}
      <Card>
        <SectionTitle
          aside={
            <select
              aria-label={t("admin_level")}
              className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2 text-sm"
              value={level ?? ""}
              onChange={(e) => {
                setLevel(e.target.value || undefined);
                setPage(1);
              }}
            >
              <option value="">{t("admin_all")}</option>
              <option value="info">info</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
            </select>
          }
        >
          {t("admin_events")}
        </SectionTitle>
        {events.isError && <QueryError error={events.error} />}
        {events.data?.items.length === 0 && (
          <p className="text-sm text-[var(--color-muted-foreground)]">{t("admin_noEvents")}</p>
        )}
        <ul className="divide-y divide-[var(--color-border)]">
          {events.data?.items.map((e) => (
            <li key={e.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5 text-sm">
              <span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", LEVEL[e.level])}>
                {e.level}
              </span>
              <span className="font-medium">{e.source}</span>
              <span className="min-w-0 flex-1 text-[var(--color-muted-foreground)]">
                {e.message}
              </span>
              <span className="text-xs text-[var(--color-muted-foreground)]">
                {formatDate(locale, e.createdAt)}
              </span>
            </li>
          ))}
        </ul>
        {events.data && (
          <Pager page={page} totalPages={events.data.meta.totalPages} onChange={setPage} />
        )}
      </Card>
    </div>
  );
}
