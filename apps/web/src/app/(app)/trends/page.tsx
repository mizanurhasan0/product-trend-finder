"use client";

import { TREND_STATUSES, type TrendStatus } from "@gpi/shared-types";
import Link from "next/link";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Pager,
  Skeleton,
  TrendBadge,
} from "@/components/ui";
import { useTrends } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n, type MessageKey } from "@/lib/i18n";

function Trends() {
  const { t, locale } = useI18n();
  const params = useSearchParams();
  const router = useRouter();
  const statusParam = params.get("status");
  const status = TREND_STATUSES.includes(statusParam as TrendStatus)
    ? (statusParam as TrendStatus)
    : undefined;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const go = (s: TrendStatus | undefined, p: number) => {
    const q = new URLSearchParams();
    if (s) q.set("status", s);
    if (p > 1) q.set("page", String(p));
    router.replace(q.size ? `/trends?${q}` : "/trends", { scroll: false });
  };
  const setPage = (p: number) => go(status, p);
  const q = useTrends(status, page);
  const pill = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${active ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]" : "border-[var(--color-border)]"}`;

  return (
    <div>
      <PageHeader title={t("trends_title")} subtitle={t("estimatedNote")} />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t("filter_trend")}>
        <button
          className={pill(!status)}
          aria-pressed={!status}
          onClick={() => {
            go(undefined, 1);
          }}
        >
          {t("filter_all")}
        </button>
        {TREND_STATUSES.map((s) => (
          <button
            key={s}
            className={pill(status === s)}
            aria-pressed={status === s}
            onClick={() => {
              go(s, 1);
            }}
          >
            {t(`trend_${s}` as MessageKey)}
          </button>
        ))}
      </div>
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <Skeleton className="h-64" />}
      {q.data && q.data.items.length === 0 && <EmptyState title={t("trends_empty")} />}
      {q.data && q.data.items.length > 0 && (
        <>
          <div className="space-y-3">
            {q.data.items.map((i) => (
              <Card key={`${i.keywordId}-${i.metric}`} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {i.productId ? (
                      <Link className="hover:underline" href={`/products/${i.productId}`}>
                        {i.keyword}
                      </Link>
                    ) : (
                      i.keyword
                    )}
                  </span>
                  <TrendBadge status={i.status} />
                </div>
                <p className="text-sm">{i.explanation}</p>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {i.statistics.source} · {i.metric} · n=
                  {formatNumber(locale, Number(i.statistics.metrics?.n ?? 0))} ·{" "}
                  {formatDate(locale, i.detectedAt)}
                </p>
              </Card>
            ))}
          </div>
          <Pager page={q.data.meta.page} totalPages={q.data.meta.totalPages} onChange={setPage} />
        </>
      )}
    </div>
  );
}

export default function TrendsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Trends />
    </Suspense>
  );
}
