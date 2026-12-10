"use client";

import Link from "next/link";
import { DistributionBars } from "@/components/charts/distribution-bars";
import { SystemStatus } from "@/components/system-status";
import { TrendingProducts } from "@/components/trending-products";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  ScoreBar,
  SectionTitle,
  Skeleton,
  TrendBadge,
} from "@/components/ui";
import { useDashboard } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n } from "@/lib/i18n";
import { ProvenanceBadge } from "@/components/provenance";

export default function DashboardPage() {
  const { t, locale } = useI18n();
  const q = useDashboard();

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) {
    return (
      <div className="space-y-4" aria-busy>
        <Skeleton className="h-8 w-56" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }
  const d = q.data;
  const hasData = d.dataCoverage.some((s) => s.observations > 0) || d.products.tracked > 0;
  const kpis = [
    { label: t("dash_tracked"), value: d.products.tracked },
    { label: t("dash_scored"), value: d.products.scored },
    { label: t("dash_insufficient"), value: d.products.insufficientData },
    { label: t("dash_notAnalysed"), value: d.products.notAnalysed },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("dash_title")} subtitle={t("estimatedNote")} />
      {!hasData && (
        <EmptyState title={t("dash_emptyTitle")} body={t("dash_emptyBody")}>
          <Link
            href="/sources"
            className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-sm text-[var(--color-primary-foreground)]"
          >
            {t("dash_goSources")}
          </Link>
          <Link
            href="/products"
            className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm"
          >
            {t("dash_goProducts")}
          </Link>
        </EmptyState>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <p className="text-sm text-[var(--color-muted-foreground)]">{k.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums sm:text-3xl">
              {formatNumber(locale, k.value)}
            </p>
          </Card>
        ))}
      </div>

      {hasData && <TrendingProducts />}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle aside={<ProvenanceBadge provenance="estimated" />}>
            {t("dash_topOpportunities")}
          </SectionTitle>
          {d.topOpportunities.length === 0 ? (
            <p className="text-sm text-[var(--color-muted-foreground)]">{t("notEnoughData")}</p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {d.topOpportunities.map((p) => (
                <li key={p.id} className="py-3">
                  <Link
                    href={`/products/${p.id}`}
                    className="flex items-baseline justify-between gap-3 font-medium hover:underline"
                  >
                    <span>{locale === "bn" && p.nameBn ? p.nameBn : p.name}</span>
                    <span className="tabular-nums">{formatNumber(locale, p.opportunity, 0)}</span>
                  </Link>
                  <div className="mt-2 grid grid-cols-3 gap-3">
                    <ScoreBar label={t("demand")} value={p.demand} />
                    <ScoreBar label={t("growth")} value={p.growth} />
                    <ScoreBar label={t("competition")} value={p.competition} inverse />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <SectionTitle>{t("dash_spotlight")}</SectionTitle>
          {d.spotlight.length === 0 ? (
            <p className="text-sm text-[var(--color-muted-foreground)]">{t("trends_empty")}</p>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {d.spotlight.map((s) => (
                <li
                  key={s.keywordId}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <Link
                    href={s.productId ? `/products/${s.productId}` : "/trends"}
                    className="font-medium hover:underline"
                  >
                    {s.keyword}
                  </Link>
                  <span className="flex items-center gap-2">
                    {s.growthPct !== null && (
                      <span className="tabular-nums text-[var(--color-muted-foreground)]">
                        {s.growthPct > 0 ? "+" : ""}
                        {formatNumber(locale, s.growthPct, 0)}%
                      </span>
                    )}
                    <TrendBadge status={s.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <SectionTitle>{t("dash_distribution")}</SectionTitle>
          {Object.keys(d.trendDistribution).length === 0 ? (
            <p className="text-sm text-[var(--color-muted-foreground)]">{t("trends_empty")}</p>
          ) : (
            <DistributionBars data={d.trendDistribution} />
          )}
        </Card>

        <Card>
          <SectionTitle>{t("dash_coverage")}</SectionTitle>
          <ul className="divide-y divide-[var(--color-border)] text-sm">
            {d.dataCoverage.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-medium">{s.name}</span>
                  <span className="ml-2 text-xs text-[var(--color-muted-foreground)]">
                    {t(s.status === "enabled" ? "status_enabled" : "status_disabled")}
                  </span>
                </span>
                <span className="text-right text-xs text-[var(--color-muted-foreground)]">
                  {s.observations > 0 ? (
                    <>
                      {formatNumber(locale, s.observations)} {t("observations")} ·{" "}
                      {t("lastObserved")} {formatDate(locale, s.lastObserved)}
                    </>
                  ) : (
                    <ProvenanceBadge provenance="missing" />
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-[var(--color-muted-foreground)]">
            {formatNumber(locale, d.listings.count)} {t("listings")}
          </p>
        </Card>
      </div>
      <SystemStatus />
    </div>
  );
}
