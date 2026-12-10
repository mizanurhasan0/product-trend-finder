"use client";

import Link from "next/link";
import { QueryError } from "@/components/admin-guard";
import { Card, PageHeader, SectionTitle, Skeleton, Stat } from "@/components/ui";
import { useAdminOverview } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n } from "@/lib/i18n";

export default function AdminOverviewPage() {
  const { t, locale } = useI18n();
  const q = useAdminOverview();
  if (q.isError) return <QueryError error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <Skeleton className="h-96" />;
  const d = q.data;
  const n = (v: number) => formatNumber(locale, v);
  return (
    <div className="space-y-6">
      <PageHeader title={t("admin_title")} />
      <section aria-labelledby="adm-users">
        <SectionTitle>
          <span id="adm-users">{t("admin_users")}</span>
        </SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Stat
            label={t("admin_users")}
            value={n(d.users.total)}
            hint={`${n(d.users.active)} ${t("alerts_active").toLowerCase()}`}
          />
          <Stat label={t("admin_active7d")} value={n(d.users.active7d)} />
          <Stat label={t("admin_new7d")} value={n(d.users.new7d)} />
          <Stat
            label={t("admin_suspended")}
            value={n(d.users.suspended)}
            tone={d.users.suspended ? "bad" : "default"}
          />
        </div>
      </section>
      <section>
        <SectionTitle
          aside={
            <Link href="/sources" className="text-xs text-[var(--color-primary)] hover:underline">
              {t("nav_sources")}
            </Link>
          }
        >
          {t("admin_data")}
        </SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Stat label={t("niche_products")} value={n(d.data.products)} />
          <Stat label={t("admin_observations")} value={n(d.data.observations)} />
          <Stat label={t("niche_listings")} value={n(d.data.listings)} />
          <Stat
            label={t("admin_sourcesEnabled")}
            value={`${n(d.data.sourcesEnabled)} / ${n(d.data.sourcesTotal)}`}
          />
        </div>
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <SectionTitle
            aside={
              <Link
                href="/admin/jobs"
                className="text-xs text-[var(--color-primary)] hover:underline"
              >
                {t("viewAll")}
              </Link>
            }
          >
            {t("admin_jobs")}
          </SectionTitle>
          <div className="grid grid-cols-3 gap-4">
            <Stat label={t("admin_activeJobs")} value={n(d.jobs.active)} />
            <Stat label={t("admin_completed24h")} value={n(d.jobs.completed24h)} tone="good" />
            <Stat
              label={t("admin_failed24h")}
              value={n(d.jobs.failed24h)}
              tone={d.jobs.failed24h ? "bad" : "default"}
            />
          </div>
        </section>
        <section>
          <SectionTitle
            aside={
              <Link
                href="/admin/ai"
                className="text-xs text-[var(--color-primary)] hover:underline"
              >
                {t("viewAll")}
              </Link>
            }
          >
            {t("admin_ai")}
          </SectionTitle>
          <div className="grid grid-cols-3 gap-4">
            <Stat
              label={t("admin_tokens")}
              value={n(d.ai.tokens30d)}
              hint={d.ai.llm.enabled ? d.ai.llm.model : t("admin_disabled")}
            />
            <Stat
              label={t("admin_reports")}
              value={n(d.ai.reports30d)}
              hint={
                d.ai.failedReports30d
                  ? `${n(d.ai.failedReports30d)} ${t("admin_failed").toLowerCase()}`
                  : undefined
              }
            />
            <Stat label={t("admin_conversations")} value={n(d.ai.conversations30d)} />
          </div>
        </section>
      </div>
      <Card>
        <SectionTitle
          aside={
            <Link
              href="/admin/monitoring"
              className="text-xs text-[var(--color-primary)] hover:underline"
            >
              {t("viewAll")}
            </Link>
          }
        >
          {t("admin_recentErrors")}
        </SectionTitle>
        {d.recentErrors.length === 0 ? (
          <p className="text-sm text-[var(--color-muted-foreground)]">{t("admin_noErrors")}</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {d.recentErrors.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-3">
                <span className="font-mono text-xs text-[var(--color-muted-foreground)]">
                  {formatDate(locale, e.createdAt)}
                </span>
                <span className="font-medium">{e.source}</span>
                <span className="text-[var(--color-muted-foreground)]">{e.message}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
