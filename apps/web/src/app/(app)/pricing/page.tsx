"use client";

import { ProvenanceBadge } from "@/components/provenance";
import { cn } from "@gpi/ui";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { PriceHistoryChart } from "@/components/charts/price-history-chart";
import { ProductPicker } from "@/components/product-picker";
import {
  Card,
  EmptyState,
  ErrorState,
  Notice,
  PageHeader,
  SectionTitle,
  Skeleton,
  Stat,
  buttonClass,
  inputClass,
} from "@/components/ui";
import { usePricing } from "@/lib/hooks";
import { formatNumber, useI18n, type MessageKey } from "@/lib/i18n";
import { useParamState } from "@/lib/use-param";

function Pricing() {
  const { t, locale } = useI18n();
  const [productId, setProductId] = useParamState("product");
  const [targetText, setTargetText] = useState("");
  const [target, setTarget] = useState<number | undefined>();
  useEffect(() => {
    const h = setTimeout(() => {
      const v = Number(targetText);
      setTarget(targetText && Number.isFinite(v) && v > 0 ? v : undefined);
    }, 400);
    return () => clearTimeout(h);
  }, [targetText]);
  const q = usePricing(productId, target);
  const d = q.data;
  const fmt = (v: number) => `${formatNumber(locale, v, 0)} ${d?.currency ?? ""}`;
  const maxBucket = Math.max(1, ...(d?.buckets.map((b) => b.listings) ?? [1]));

  return (
    <div className="space-y-6">
      <PageHeader title={t("price_title")} subtitle={t("price_subtitle")} />
      <Card>
        <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
          <ProductPicker value={productId} onChange={setProductId} />
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t("price_target")}</span>
            <input
              className={inputClass}
              inputMode="decimal"
              type="number"
              min={0}
              step="any"
              value={targetText}
              onChange={(e) => setTargetText(e.target.value)}
            />
          </label>
        </div>
      </Card>
      {!productId && <EmptyState title={t("comp_pick")} />}
      {productId && q.isPending && <Skeleton className="h-80" />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {d && !d.stats && (
        <EmptyState
          title={d.warning ?? t("price_noData")}
          body={d.warning ? undefined : t("comp_noListingsBody")}
        />
      )}
      {d?.stats && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
            <Stat label={t("price_min")} value={fmt(d.stats.min)} />
            <Stat label={t("price_p25")} value={fmt(d.stats.p25)} />
            <Stat label={t("price_median")} value={fmt(d.stats.median)} />
            <Stat label={t("price_p75")} value={fmt(d.stats.p75)} />
            <Stat label={t("price_max")} value={fmt(d.stats.max)} />
            <Stat
              label={t("price_mean")}
              value={fmt(d.stats.mean)}
              hint={`n = ${formatNumber(locale, d.listings)}`}
            />
          </div>
          {d.target && (
            <Card
              className={cn(
                "border-l-4",
                d.target.position === "within_typical"
                  ? "border-l-emerald-500"
                  : "border-l-amber-500",
              )}
            >
              <p className="font-medium">{t(`price_${d.target.position}` as MessageKey)}</p>
              <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
                {formatNumber(locale, d.target.percentile)}% {t("price_percentile")}{" "}
                {fmt(d.target.price)} · {formatNumber(locale, d.target.listingsBelow)} ↓ ·{" "}
                {formatNumber(locale, d.target.listingsAbove)} ↑
              </p>
              <Link
                href={`/profit?product=${productId}&price=${d.target.price}`}
                className={`${buttonClass.secondary} mt-3`}
              >
                {t("price_toProfit")}
              </Link>
            </Card>
          )}
          <Card>
            <SectionTitle aside={<ProvenanceBadge provenance="verified" />}>
              {t("price_distribution")}
            </SectionTitle>
            <ul className="space-y-2" aria-label={t("price_distribution")}>
              {d.buckets.map((b) => {
                const hit = d.target && d.target.price >= b.from && d.target.price <= b.to;
                return (
                  <li
                    key={b.from}
                    className="grid grid-cols-[9rem_1fr_2.5rem] items-center gap-3 text-sm sm:grid-cols-[11rem_1fr_3rem]"
                  >
                    <span className="tabular-nums text-[var(--color-muted-foreground)]">
                      {formatNumber(locale, b.from)}–{formatNumber(locale, b.to)}
                    </span>
                    <span className="h-5 overflow-hidden rounded bg-[var(--color-muted)]">
                      <span
                        className={cn(
                          "block h-full rounded",
                          hit ? "bg-amber-500" : "bg-[var(--color-primary)]/70",
                        )}
                        style={{ width: `${(b.listings / maxBucket) * 100}%` }}
                      />
                    </span>
                    <span className="text-right tabular-nums">
                      {formatNumber(locale, b.listings)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </>
      )}
      {d && d.history.length > 1 && (
        <Card>
          <SectionTitle>{t("comp_priceHistory")}</SectionTitle>
          <PriceHistoryChart data={d.history} />
        </Card>
      )}
      {d && <Notice>{d.note}</Notice>}
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Pricing />
    </Suspense>
  );
}
