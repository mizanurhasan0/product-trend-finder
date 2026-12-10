"use client";

import { ProvenanceBadge } from "@/components/provenance";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PriceHistoryChart } from "@/components/charts/price-history-chart";
import { ProductPicker } from "@/components/product-picker";
import {
  Card,
  EmptyState,
  ErrorState,
  Notice,
  PageHeader,
  ScoreBar,
  SectionTitle,
  Skeleton,
  Stat,
  TableWrap,
  tdClass,
  thClass,
} from "@/components/ui";
import { useCompetition } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n } from "@/lib/i18n";
import { useParamState } from "@/lib/use-param";

function Competitors() {
  const { t, locale } = useI18n();
  const [productId, setProductId] = useParamState("product");
  const q = useCompetition(productId);
  const d = q.data;
  const money = (v: number | null, c: string | null | undefined) =>
    v === null ? "—" : `${formatNumber(locale, v, 0)}${c ? ` ${c}` : ""}`;

  return (
    <div className="space-y-6">
      <PageHeader title={t("comp_title")} subtitle={t("comp_subtitle")} />
      <Card>
        <ProductPicker value={productId} onChange={setProductId} className="max-w-xl" />
      </Card>
      {!productId && <EmptyState title={t("comp_pick")} />}
      {productId && q.isPending && <Skeleton className="h-80" />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Stat
              label={t("comp_listings")}
              value={formatNumber(locale, d.summary.listings)}
              hint={
                d.summary.asOf
                  ? `${t("lastUpdated")}: ${formatDate(locale, d.summary.asOf)}`
                  : undefined
              }
            />
            <Stat label={t("comp_sellers")} value={formatNumber(locale, d.summary.sellers)} />
            <Stat
              label={t("comp_marketplaces")}
              value={formatNumber(locale, d.summary.marketplaces)}
            />
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-4">
              <div className="mb-2 flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-muted-foreground)]">
                  {t("comp_score")}
                </p>
                <ProvenanceBadge provenance={d.competitionScore ? "estimated" : "missing"} />
              </div>
              <ScoreBar
                label={t("competition")}
                value={d.competitionScore?.value ?? null}
                inverse
                compact
              />
            </div>
          </div>

          {d.summary.listings === 0 ? (
            <EmptyState title={t("comp_noListings")} body={t("comp_noListingsBody")}>
              <Link
                href={`/products/${d.product.id}`}
                className="text-sm text-[var(--color-primary)] hover:underline"
              >
                {t("openProduct")}
              </Link>
            </EmptyState>
          ) : (
            <>
              <div className="grid gap-6 lg:grid-cols-3">
                <Card>
                  <SectionTitle>{t("comp_reviews")}</SectionTitle>
                  <dl className="space-y-2 text-sm">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--color-muted-foreground)]">
                        {t("comp_avgRating")}
                      </dt>
                      <dd className="font-medium tabular-nums">
                        {d.reviews.averageRating === null
                          ? t("noData")
                          : `${formatNumber(locale, d.reviews.averageRating, 2)} / 5`}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--color-muted-foreground)]">
                        {t("comp_ratedListings")}
                      </dt>
                      <dd className="font-medium tabular-nums">
                        {formatNumber(locale, d.reviews.ratedListings)} /{" "}
                        {formatNumber(locale, d.summary.listings)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--color-muted-foreground)]">
                        {t("comp_totalReviews")}
                      </dt>
                      <dd className="font-medium tabular-nums">
                        {d.reviews.totalReviews === null
                          ? t("noData")
                          : formatNumber(locale, d.reviews.totalReviews)}
                      </dd>
                    </div>
                  </dl>
                </Card>
                <Card>
                  <SectionTitle>{t("comp_presence")}</SectionTitle>
                  <ul className="space-y-2 text-sm">
                    {d.presence.map((p) => (
                      <li
                        key={p.source}
                        className="flex flex-wrap justify-between gap-x-3 gap-y-0.5"
                      >
                        <span>{p.name}</span>
                        <span className="whitespace-nowrap tabular-nums text-[var(--color-muted-foreground)]">
                          {formatNumber(locale, p.listings)} · {formatNumber(locale, p.sellers)}{" "}
                          {t("comp_sellers").toLowerCase()}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
                <Card>
                  <SectionTitle>{t("comp_category")}</SectionTitle>
                  {d.category ? (
                    <dl className="space-y-2 text-sm">
                      <div className="flex justify-between gap-2">
                        <dt className="text-[var(--color-muted-foreground)]">{t("category")}</dt>
                        <dd className="font-medium">
                          {locale === "bn" && d.category.nameBn
                            ? d.category.nameBn
                            : d.category.name}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[var(--color-muted-foreground)]">
                          {t("niche_products")}
                        </dt>
                        <dd className="tabular-nums">
                          {formatNumber(locale, d.category.products)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[var(--color-muted-foreground)]">
                          {t("comp_listings")}
                        </dt>
                        <dd className="tabular-nums">
                          {formatNumber(locale, d.category.listings)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[var(--color-muted-foreground)]">
                          {t("comp_sellers")}
                        </dt>
                        <dd className="tabular-nums">{formatNumber(locale, d.category.sellers)}</dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="text-sm text-[var(--color-muted-foreground)]">{t("noData")}</p>
                  )}
                </Card>
              </div>

              <Card>
                <SectionTitle>{t("comp_sellerTable")}</SectionTitle>
                <TableWrap label={t("comp_sellerTable")}>
                  <thead>
                    <tr>
                      <th className={thClass}>{t("comp_sellers")}</th>
                      <th className={thClass}>{t("comp_listings")}</th>
                      <th className={thClass}>{t("comp_priceRange")}</th>
                      <th className={thClass}>{t("comp_rating")}</th>
                      <th className={thClass}>{t("comp_source")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.sellers.map((s, i) => (
                      <tr key={s.id ?? i}>
                        <td className={`${tdClass} font-medium`}>{s.name}</td>
                        <td className={`${tdClass} tabular-nums`}>
                          {formatNumber(locale, s.listings)}
                        </td>
                        <td className={`${tdClass} whitespace-nowrap tabular-nums`}>
                          {s.minPrice === null
                            ? "—"
                            : s.minPrice === s.maxPrice
                              ? money(s.minPrice, s.currencies[0])
                              : `${formatNumber(locale, s.minPrice)}–${money(s.maxPrice, s.currencies.length === 1 ? s.currencies[0] : null)}`}
                        </td>
                        <td className={`${tdClass} tabular-nums`}>
                          {s.rating === null
                            ? "—"
                            : `${formatNumber(locale, s.rating, 1)}${s.ratingCount ? ` (${formatNumber(locale, s.ratingCount)})` : ""}`}
                        </td>
                        <td className={tdClass}>{s.sources.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              </Card>

              <Card>
                <SectionTitle>{t("comp_listingTable")}</SectionTitle>
                <TableWrap label={t("comp_listingTable")}>
                  <thead>
                    <tr>
                      <th className={thClass}>{t("product")}</th>
                      <th className={thClass}>{t("comp_sellers")}</th>
                      <th className={thClass}>{t("comp_price")}</th>
                      <th className={thClass}>{t("comp_rating")}</th>
                      <th className={thClass}>{t("comp_reviewsCol")}</th>
                      <th className={thClass}>{t("comp_seen")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.listings.map((l) => (
                      <tr key={l.id}>
                        <td className={`${tdClass} max-w-xs`}>
                          {l.url ? (
                            <a
                              href={l.url}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="inline-flex items-start gap-1 hover:underline"
                            >
                              <span className="line-clamp-2">{l.title}</span>
                              <ExternalLink className="mt-0.5 size-3 shrink-0" aria-hidden />
                            </a>
                          ) : (
                            <span className="line-clamp-2">{l.title}</span>
                          )}
                          <span className="text-xs text-[var(--color-muted-foreground)]">
                            {l.source}
                          </span>
                        </td>
                        <td className={tdClass}>{l.seller ?? "—"}</td>
                        <td className={`${tdClass} whitespace-nowrap tabular-nums`}>
                          {money(l.price, l.currency)}
                        </td>
                        <td className={`${tdClass} tabular-nums`}>
                          {l.rating === null ? "—" : formatNumber(locale, l.rating, 1)}
                        </td>
                        <td className={`${tdClass} tabular-nums`}>
                          {l.reviewCount === null ? "—" : formatNumber(locale, l.reviewCount)}
                        </td>
                        <td className={`${tdClass} whitespace-nowrap`}>
                          {formatDate(locale, l.observedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              </Card>

              {d.priceHistory.length > 1 && (
                <Card>
                  <SectionTitle aside={<ProvenanceBadge provenance="verified" />}>
                    {t("comp_priceHistory")}
                  </SectionTitle>
                  <PriceHistoryChart data={d.priceHistory} />
                </Card>
              )}
            </>
          )}
          <Notice>{d.note}</Notice>
        </>
      )}
    </div>
  );
}

export default function CompetitorsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Competitors />
    </Suspense>
  );
}
