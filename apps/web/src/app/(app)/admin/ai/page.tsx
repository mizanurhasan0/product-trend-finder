"use client";

import { cn } from "@gpi/ui";
import { QueryError } from "@/components/admin-guard";
import {
  Card,
  Notice,
  PageHeader,
  SectionTitle,
  Skeleton,
  Stat,
  TableWrap,
  tdClass,
  thClass,
} from "@/components/ui";
import { useAiUsage } from "@/lib/hooks";
import { formatNumber, useI18n } from "@/lib/i18n";

export default function AdminAiPage() {
  const { t, locale } = useI18n();
  const q = useAiUsage();
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <Skeleton className="h-96" />;
  const d = q.data;
  const total = d.daily.reduce((s, x) => s + x.tokens, 0);
  const max = Math.max(1, ...d.daily.map((x) => x.tokens));
  const provider = (label: string, s: { enabled: boolean; provider?: string; model?: string }) => (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">{label}</p>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-medium",
            s.enabled
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "bg-zinc-500/10 text-zinc-500",
          )}
        >
          {s.enabled ? t("admin_enabled") : t("admin_disabled")}
        </span>
      </div>
      <p className="mt-2 text-sm text-[var(--color-muted-foreground)]">
        {s.enabled ? `${s.provider} · ${s.model}` : "AI_PROVIDER / EMBEDDING_PROVIDER = none"}
      </p>
    </Card>
  );
  return (
    <div className="space-y-6">
      <PageHeader title={t("nav_aiModels")} subtitle={t("admin_aiSubtitle")} />
      <div className="grid gap-4 md:grid-cols-2">
        {provider(t("admin_llm"), d.status.llm)}
        {provider(t("admin_embeddings"), d.status.embeddings)}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label={`${t("admin_tokens")} (30d)`} value={formatNumber(locale, total)} />
        {(["completed", "failed", "pending", "running"] as const).map((s) => (
          <Stat
            key={s}
            label={`${t("admin_reports")} · ${t(`rep_status_${s}`)}`}
            value={formatNumber(locale, d.reports[s] ?? 0)}
          />
        ))}
      </div>
      <Card>
        <SectionTitle>{t("admin_tokens")}</SectionTitle>
        {d.daily.length === 0 ? (
          <p className="text-sm text-[var(--color-muted-foreground)]">{t("admin_noUsage")}</p>
        ) : (
          <ul className="flex h-40 items-end gap-1" aria-label={t("admin_tokens")}>
            {d.daily.map((x) => (
              <li key={x.day} className="flex-1" title={`${x.day}: ${x.tokens}`}>
                <span
                  className="block rounded-t bg-[var(--color-primary)]/70"
                  style={{ height: `${Math.max(2, (x.tokens / max) * 150)}px` }}
                />
                <span className="sr-only">
                  {x.day}: {x.tokens}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionTitle>{t("admin_byModel")}</SectionTitle>
          {d.byModel.length === 0 ? (
            <p className="text-sm text-[var(--color-muted-foreground)]">{t("admin_noUsage")}</p>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th className={thClass}>Model</th>
                  <th className={thClass}>Purpose</th>
                  <th className={thClass}>{t("admin_tokens")}</th>
                  <th className={thClass}>{t("admin_calls")}</th>
                </tr>
              </thead>
              <tbody>
                {d.byModel.map((m) => (
                  <tr key={`${m.model}-${m.purpose}`}>
                    <td className={tdClass}>{m.model}</td>
                    <td className={tdClass}>{m.purpose}</td>
                    <td className={`${tdClass} tabular-nums`}>{formatNumber(locale, m.tokens)}</td>
                    <td className={`${tdClass} tabular-nums`}>{formatNumber(locale, m.calls)}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
        <Card>
          <SectionTitle>{t("admin_topUsers")}</SectionTitle>
          {d.topUsers.length === 0 ? (
            <p className="text-sm text-[var(--color-muted-foreground)]">{t("admin_noUsage")}</p>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th className={thClass}>{t("email")}</th>
                  <th className={thClass}>{t("admin_tokens")}</th>
                  <th className={thClass}>{t("admin_calls")}</th>
                </tr>
              </thead>
              <tbody>
                {d.topUsers.map((u) => (
                  <tr key={u.email}>
                    <td className={tdClass}>{u.email}</td>
                    <td className={`${tdClass} tabular-nums`}>{formatNumber(locale, u.tokens)}</td>
                    <td className={`${tdClass} tabular-nums`}>{formatNumber(locale, u.calls)}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>
      <Notice>{d.note}</Notice>
    </div>
  );
}
