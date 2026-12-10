"use client";

import { TREND_STATUSES } from "@gpi/shared-types";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Pager,
  ScoreBar,
  Skeleton,
  TrendBadge,
  inputClass,
} from "@/components/ui";
import { useCategoryNames } from "@/components/trending-products";
import { cn } from "@gpi/ui";
import { useNiches, useProducts, type ProductFilters } from "@/lib/hooks";
import { useParamState } from "@/lib/use-param";
import type { ProductListItem } from "@/lib/types";
import { formatNumber, useI18n, type MessageKey } from "@/lib/i18n";
import { ProvenanceBadge } from "@/components/provenance";

/** A stored score row with every value null is "analysed but nothing computable", not a scored product. */
const hasScores = (s: ProductListItem["score"]): s is NonNullable<ProductListItem["score"]> =>
  !!s && [s.opportunity, s.demand, s.growth, s.competition, s.confidence].some((v) => v !== null);

function Products() {
  const { t, locale } = useI18n();
  const urlQ = useSearchParams().get("q") ?? "";
  const [search, setSearch] = useState(urlQ);
  const [debounced, setDebounced] = useState(urlQ.trim());
  const [filters, setFilters] = useState<ProductFilters>({ sort: "opportunity", page: 1 });
  // The global search box navigates here with ?q=; follow it when it changes.
  const [seenQ, setSeenQ] = useState(urlQ);
  if (seenQ !== urlQ) {
    setSeenQ(urlQ);
    setSearch(urlQ);
    setFilters((f) => ({ ...f, page: 1 }));
  }

  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);

  // Category and trend live in the URL so links such as /products?trend=rising&category=… can be shared.
  const [category, setCategory] = useParamState("category");
  const [trend, setTrend] = useParamState("trend");
  const niches = useNiches();
  const categoryNames = useCategoryNames();

  const set = (patch: Partial<ProductFilters>) => setFilters((f) => ({ ...f, ...patch, page: 1 }));
  const q = useProducts({
    ...filters,
    ...(debounced ? { q: debounced } : {}),
    ...(category ? { categoryId: category } : {}),
    ...(trend ? { trend } : {}),
  });
  const chip = (active: boolean) =>
    cn(
      "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]",
      active
        ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]"
        : "border-[var(--color-border)] bg-[var(--color-card)] hover:border-[var(--color-primary)]",
    );

  return (
    <div>
      <PageHeader title={t("products_title")} subtitle={t("estimatedNote")} />
      <nav aria-label={t("category")} className="-mx-1 mb-4 overflow-x-auto px-1 pb-1">
        <ul className="flex w-max gap-2">
          <li>
            <button
              type="button"
              aria-pressed={!category}
              className={chip(!category)}
              onClick={() => {
                setCategory(undefined);
                setFilters((f) => ({ ...f, page: 1 }));
              }}
            >
              {t("products_allCategories")}
            </button>
          </li>
          {(niches.data?.items ?? []).map((n) => (
            <li key={n.id}>
              <button
                type="button"
                aria-pressed={category === n.id}
                className={chip(category === n.id)}
                onClick={() => {
                  setCategory(n.id);
                  setFilters((f) => ({ ...f, page: 1 }));
                }}
              >
                {locale === "bn" && n.nameBn ? n.nameBn : n.name}
                <span className="ml-1.5 tabular-nums opacity-70">
                  {formatNumber(locale, n.products)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t("search")}</span>
            <input
              className={inputClass}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setFilters((f) => ({ ...f, page: 1 }));
              }}
              type="search"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t("sortBy")}</span>
            <select
              className={inputClass}
              value={filters.sort}
              onChange={(e) => set({ sort: e.target.value })}
            >
              {(["opportunity", "demand", "growth", "name"] as const).map((s) => (
                <option key={s} value={s}>
                  {t(`sort_${s}` as MessageKey)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t("filter_scored")}</span>
            <select
              className={inputClass}
              value={filters.scored ?? ""}
              onChange={(e) => set({ scored: e.target.value || undefined })}
            >
              <option value="">{t("filter_all")}</option>
              <option value="true">{t("filter_scoredOnly")}</option>
              <option value="false">{t("filter_unscored")}</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t("filter_trend")}</span>
            <select
              className={inputClass}
              value={trend ?? ""}
              onChange={(e) => {
                setTrend(e.target.value || undefined);
                setFilters((f) => ({ ...f, page: 1 }));
              }}
            >
              <option value="">{t("filter_all")}</option>
              <option value="rising">{t("filter_rising")}</option>
              {TREND_STATUSES.filter((s) => s !== "insufficient_data").map((s) => (
                <option key={s} value={s}>
                  {t(`trend_${s}` as MessageKey)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <Skeleton className="h-64" />}
      {q.data && q.data.items.length === 0 && <EmptyState title={t("products_empty")} />}
      {q.data && q.data.items.length > 0 && (
        <>
          <ul className="space-y-3" aria-busy={q.isPlaceholderData}>
            {q.data.items.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/products/${p.id}`}
                  className="block rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-sm outline-none hover:border-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>
                      <span className="font-medium">
                        {locale === "bn" && p.nameBn ? p.nameBn : p.canonicalName}
                      </span>
                      {p.categoryId && categoryNames.get(p.categoryId) && (
                        <span className="ml-2 text-xs text-[var(--color-muted-foreground)]">
                          {categoryNames.get(p.categoryId)}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-2">
                      {p.trendStatus && p.trendStatus !== "insufficient_data" && (
                        <TrendBadge status={p.trendStatus} />
                      )}
                      {hasScores(p.score) ? (
                        <ProvenanceBadge provenance="estimated" />
                      ) : (
                        <ProvenanceBadge provenance="missing" />
                      )}
                    </span>
                  </div>
                  {hasScores(p.score) ? (
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
                      <ScoreBar label={t("opportunity")} value={p.score.opportunity} />
                      <ScoreBar label={t("demand")} value={p.score.demand} />
                      <ScoreBar label={t("growth")} value={p.score.growth} />
                      <ScoreBar label={t("competition")} value={p.score.competition} inverse />
                      <ScoreBar label={t("confidence")} value={p.score.confidence} />
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-[var(--color-muted-foreground)]">
                      {t("notAnalysed")}
                    </p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <Pager
            page={q.data.meta.page}
            totalPages={q.data.meta.totalPages}
            onChange={(page) => setFilters((f) => ({ ...f, page }))}
          />
        </>
      )}
    </div>
  );
}

export default function ProductsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Products />
    </Suspense>
  );
}
