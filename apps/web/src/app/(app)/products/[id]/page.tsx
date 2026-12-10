"use client";

import { ProvenanceBadge } from "@/components/provenance";
import { Bell, Calculator, Star, Swords, Tags } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { TrendChart } from "@/components/charts/trend-chart";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  ScoreBar,
  SectionTitle,
  Skeleton,
  TrendBadge,
  buttonClass,
} from "@/components/ui";
import {
  useAiStatus,
  useCreateReport,
  useKeywordSeries,
  useProduct,
  useProductMarket,
  useSavedIds,
  useToggleSaved,
} from "@/lib/hooks";
import { formatDate, formatNumber, useI18n, type MessageKey } from "@/lib/i18n";

function SaveButton({ productId }: { productId: string }) {
  const { t } = useI18n();
  const ids = useSavedIds();
  const toggle = useToggleSaved();
  const saved = ids.data?.includes(productId) ?? false;
  return (
    <button
      type="button"
      aria-pressed={saved}
      disabled={ids.isPending || toggle.isPending}
      onClick={() => toggle.mutate({ productId, saved })}
      className={buttonClass.secondary}
    >
      <Star className={saved ? "size-4 fill-amber-400 text-amber-500" : "size-4"} aria-hidden />
      {saved ? t("saved") : t("save_product")}
    </button>
  );
}

const COMPONENT_LABEL: Record<string, MessageKey> = {
  demand: "demand",
  growth: "growth",
  competition: "competition",
  confidence: "confidence",
};

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const product = useProduct(id);
  const market = useProductMarket(id);
  const [picked, setKwId] = useState<string | undefined>();
  const keywords = product.data?.keywords ?? [];
  const kwId = picked ?? keywords[0]?.id;
  const series = useKeywordSeries(kwId);
  const router = useRouter();
  const ai = useAiStatus();
  const createReport = useCreateReport();

  if (product.isError)
    return <ErrorState error={product.error} onRetry={() => void product.refetch()} />;
  if (product.isPending) return <Skeleton className="h-96" aria-busy />;
  const d = product.data;
  const score = d.score;
  const trend =
    d.trends.find((x) => x.keywordId === kwId) ??
    d.trends.find((x) => x.keyword === series.data?.keyword.text);

  return (
    <div className="space-y-6">
      <PageHeader
        title={locale === "bn" && d.product.nameBn ? d.product.nameBn : d.product.canonicalName}
        subtitle={d.product.description ?? d.scoreNote}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {score ? (
              <ProvenanceBadge provenance="estimated" />
            ) : (
              <ProvenanceBadge provenance="missing" />
            )}
            <SaveButton productId={id} />
            <Link href={`/alerts?product=${id}`} className={buttonClass.secondary}>
              <Bell className="size-4" aria-hidden /> {t("detail_createAlert")}
            </Link>
            {ai.data?.llm.enabled && (
              <button
                type="button"
                disabled={createReport.isPending}
                onClick={() =>
                  createReport.mutate(
                    { kind: "product", productId: id, language: locale },
                    { onSuccess: (r) => router.push(`/reports/${r.id}`) },
                  )
                }
                className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-sm font-medium text-[var(--color-primary-foreground)] disabled:opacity-50"
              >
                {t("rep_generate")}
              </button>
            )}
          </div>
        }
      />
      {createReport.isError && <ErrorState error={createReport.error} />}
      <nav aria-label={t("detail_analyse")} className="flex flex-wrap gap-2">
        <Link href={`/competitors?product=${id}`} className={buttonClass.secondary}>
          <Swords className="size-4" aria-hidden /> {t("nav_competitors")}
        </Link>
        <Link href={`/pricing?product=${id}`} className={buttonClass.secondary}>
          <Tags className="size-4" aria-hidden /> {t("nav_pricing")}
        </Link>
        <Link href={`/profit?product=${id}`} className={buttonClass.secondary}>
          <Calculator className="size-4" aria-hidden /> {t("nav_profit")}
        </Link>
      </nav>

      <Card>
        <SectionTitle>{t("detail_scoreBreakdown")}</SectionTitle>
        {!score ? (
          <p className="text-sm text-[var(--color-muted-foreground)]">{t("notAnalysed")}</p>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <ScoreBar label={t("opportunity")} value={score.opportunity} />
              <ScoreBar label={t("demand")} value={score.demand} />
              <ScoreBar label={t("growth")} value={score.growth} />
              <ScoreBar label={t("competition")} value={score.competition} inverse />
              <ScoreBar label={t("confidence")} value={score.confidence} />
            </div>
            <p className="text-sm text-[var(--color-muted-foreground)]">
              {t("detail_weightCoverage")}:{" "}
              <strong>{formatNumber(locale, score.methodology.weightCoverage * 100, 0)}%</strong> ·{" "}
              {formatDate(locale, score.computedAt)} · v{score.scoreVersion}
            </p>
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">{t("detail_evidence")}</summary>
              <ul className="mt-3 space-y-2">
                {score.methodology.components.map((c) => (
                  <li key={c.name} className="rounded-md bg-[var(--color-muted)] p-3">
                    <span className="font-medium">
                      {COMPONENT_LABEL[c.name] ? t(COMPONENT_LABEL[c.name]!) : c.name}
                    </span>{" "}
                    <ProvenanceBadge provenance={c.provenance} />
                    <p className="mt-1 text-[var(--color-muted-foreground)]">{c.explanation}</p>
                  </li>
                ))}
              </ul>
            </details>
            {score.methodology.missing.length > 0 && (
              <p className="text-sm">
                <strong>{t("detail_missing")}:</strong> {score.methodology.missing.join(", ")}
              </p>
            )}
            {score.methodology.warnings.length > 0 && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                <strong>{t("detail_warnings")}</strong>
                <ul className="mt-1 list-disc pl-5">
                  {score.methodology.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>{t("detail_trends")}</SectionTitle>
        {keywords.length === 0 ? (
          <EmptyState title={t("detail_noSeries")} />
        ) : (
          <>
            <div
              className="mb-4 flex flex-wrap gap-2"
              role="tablist"
              aria-label={t("detail_keywords")}
            >
              {keywords.map((k) => (
                <button
                  key={k.id}
                  role="tab"
                  aria-selected={k.id === kwId}
                  onClick={() => setKwId(k.id)}
                  className={`rounded-full border px-3 py-1 text-sm ${k.id === kwId ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground)]" : "border-[var(--color-border)]"}`}
                >
                  {k.text}
                </button>
              ))}
            </div>
            {series.isPending && <Skeleton className="h-64" />}
            {series.isError && <ErrorState error={series.error} />}
            {series.data && series.data.points.length === 0 && (
              <EmptyState title={t("detail_noSeries")} />
            )}
            {series.data && series.data.points.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {series.data.trend && <TrendBadge status={series.data.trend.status} />}
                  <ProvenanceBadge provenance="verified" />
                  <span className="text-[var(--color-muted-foreground)]">
                    {series.data.sources.join(", ")} · {series.data.unit}
                  </span>
                </div>
                <TrendChart series={series.data} />
                {series.data.trend && <p className="text-sm">{series.data.trend.explanation}</p>}
                {series.data.methodology && (
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    {series.data.methodology}
                  </p>
                )}
                {series.data.forecast && (
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    {series.data.forecast.note}
                  </p>
                )}
                {trend?.statistics.dataIssues?.length ? (
                  <p className="text-xs text-amber-600">{trend.statistics.dataIssues.join("; ")}</p>
                ) : null}
              </div>
            )}
          </>
        )}
      </Card>

      <Card>
        <SectionTitle
          aside={market.data && <ProvenanceBadge provenance={market.data.provenance} />}
        >
          {t("detail_market")}
        </SectionTitle>
        {market.isPending && <Skeleton className="h-24" />}
        {market.isError && <ErrorState error={market.error} />}
        {market.data && market.data.listingCount === 0 && (
          <p className="text-sm text-[var(--color-muted-foreground)]">{t("detail_noMarket")}</p>
        )}
        {market.data && market.data.listingCount > 0 && (
          <div className="space-y-2 text-sm">
            <p>
              <strong>{formatNumber(locale, market.data.listingCount)}</strong> {t("listings")} ·{" "}
              <strong>{formatNumber(locale, market.data.sellerCount)}</strong> {t("detail_sellers")}{" "}
              · {formatDate(locale, market.data.asOf)}
            </p>
            {market.data.price ? (
              <p>
                {t("detail_priceRange")}: {market.data.price.currency}{" "}
                {formatNumber(locale, market.data.price.min, 0)} /{" "}
                {formatNumber(locale, market.data.price.median, 0)} /{" "}
                {formatNumber(locale, market.data.price.max, 0)}
              </p>
            ) : (
              <p className="text-amber-600">
                Prices are in several currencies and are not combined.
              </p>
            )}
            <p className="text-xs text-[var(--color-muted-foreground)]">{market.data.note}</p>
          </div>
        )}
      </Card>
    </div>
  );
}
