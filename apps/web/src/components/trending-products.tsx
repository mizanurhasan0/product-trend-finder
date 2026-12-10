"use client";

import Link from "next/link";
import { ProvenanceBadge } from "@/components/provenance";
import { ScoreBar, SectionTitle, Skeleton, TrendBadge } from "@/components/ui";
import { useNiches, useProducts } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n";
import type { ProductListItem } from "@/lib/types";

/** Category id → display name, from the niche list (categories that have products). */
export function useCategoryNames(): Map<string, string> {
  const { locale } = useI18n();
  const niches = useNiches();
  return new Map(
    (niches.data?.items ?? []).map((n) => [n.id, locale === "bn" && n.nameBn ? n.nameBn : n.name]),
  );
}

/** Compact product card: name, category, latest trend, opportunity and growth. Missing scores are shown as missing. */
export function ProductCard({ p, category }: { p: ProductListItem; category?: string }) {
  const { t, locale } = useI18n();
  const s = p.score;
  const scored = !!s && (s.opportunity !== null || s.growth !== null);
  return (
    <Link
      href={`/products/${p.id}`}
      className="flex h-full flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-sm outline-none transition-colors hover:border-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium leading-snug">
          {locale === "bn" && p.nameBn ? p.nameBn : p.canonicalName}
        </span>
        {p.trendStatus && <TrendBadge status={p.trendStatus} />}
      </div>
      {category && (
        <span className="mt-1 text-xs text-[var(--color-muted-foreground)]">{category}</span>
      )}
      <div className="mt-auto pt-3">
        {scored ? (
          <div className="grid grid-cols-2 gap-3">
            <ScoreBar label={t("opportunity")} value={s!.opportunity} />
            <ScoreBar label={t("growth")} value={s!.growth} />
          </div>
        ) : (
          <p className="text-sm text-[var(--color-muted-foreground)]">{t("notAnalysed")}</p>
        )}
      </div>
    </Link>
  );
}

/** Dashboard section: products whose keywords are emerging, trending or viral now. Real classifications only. */
export function TrendingProducts() {
  const { t } = useI18n();
  const q = useProducts({ trend: "rising", sort: "growth", page: 1 }, 8);
  const categories = useCategoryNames();
  return (
    <section aria-labelledby="trending-products">
      <SectionTitle
        aside={
          <span className="flex items-center gap-3">
            <ProvenanceBadge provenance="estimated" />
            <Link
              href="/products?trend=rising"
              className="text-sm text-[var(--color-primary)] hover:underline"
            >
              {t("viewAll")}
            </Link>
          </span>
        }
      >
        <span id="trending-products">{t("dash_trendingProducts")}</span>
      </SectionTitle>
      <p className="-mt-1 mb-3 text-sm text-[var(--color-muted-foreground)]">
        {t("dash_trendingNote")}
      </p>
      {q.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : !q.data || q.data.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--color-border)] p-4 text-sm text-[var(--color-muted-foreground)]">
          {t("dash_trendingEmpty")}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {q.data.items.map((p) => (
            <li key={p.id}>
              <ProductCard
                p={p}
                category={p.categoryId ? categories.get(p.categoryId) : undefined}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
