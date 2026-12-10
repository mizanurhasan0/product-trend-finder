"use client";

import { ProvenanceBadge } from "@/components/provenance";
import Link from "next/link";
import {
  Card,
  EmptyState,
  ErrorState,
  Notice,
  PageHeader,
  ScoreBar,
  Skeleton,
} from "@/components/ui";
import { useNiches } from "@/lib/hooks";
import { formatNumber, useI18n } from "@/lib/i18n";

export default function NichesPage() {
  const { t, locale } = useI18n();
  const q = useNiches();
  return (
    <div className="space-y-4">
      <PageHeader title={t("niche_title")} subtitle={t("niche_subtitle")} />
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      )}
      {q.data && q.data.items.length === 0 && (
        <EmptyState title={t("niche_empty")} body={t("niche_emptyBody")}>
          <Link href="/products" className="text-sm text-[var(--color-primary)] hover:underline">
            {t("nav_products")}
          </Link>
        </EmptyState>
      )}
      {q.data && q.data.items.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {q.data.items.map((n) => (
              <Link
                key={n.id}
                href={`/niches/${n.id}`}
                className="group rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
              >
                <Card className="h-full transition-shadow group-hover:shadow-md">
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <h2 className="font-semibold leading-snug">
                      {locale === "bn" && n.nameBn ? n.nameBn : n.name}
                    </h2>
                    {n.averages ? (
                      <ProvenanceBadge provenance="estimated" />
                    ) : (
                      <ProvenanceBadge provenance="missing" />
                    )}
                  </div>
                  {n.averages ? (
                    <div className="space-y-3">
                      <ScoreBar label={t("opportunity")} value={n.averages.opportunity} />
                      <div className="grid grid-cols-2 gap-3">
                        <ScoreBar label={t("demand")} value={n.averages.demand} />
                        <ScoreBar label={t("competition")} value={n.averages.competition} inverse />
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--color-muted-foreground)]">
                      {t("niche_noAverages")}
                    </p>
                  )}
                  <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--color-border)] pt-3 text-center text-xs">
                    <div>
                      <dt className="text-[var(--color-muted-foreground)]">
                        {t("niche_products")}
                      </dt>
                      <dd className="text-sm font-semibold tabular-nums">
                        {formatNumber(locale, n.scoredProducts)}/{formatNumber(locale, n.products)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-muted-foreground)]">{t("niche_rising")}</dt>
                      <dd className="text-sm font-semibold tabular-nums">
                        {formatNumber(locale, n.risingKeywords)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-muted-foreground)]">
                        {t("niche_listings")}
                      </dt>
                      <dd className="text-sm font-semibold tabular-nums">
                        {formatNumber(locale, n.listings)}
                      </dd>
                    </div>
                  </dl>
                </Card>
              </Link>
            ))}
          </div>
          <Notice>{q.data.note}</Notice>
        </>
      )}
    </div>
  );
}
