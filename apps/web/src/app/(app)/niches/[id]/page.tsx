"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Card,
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
import { useNiche } from "@/lib/hooks";
import { formatNumber, useI18n } from "@/lib/i18n";

export default function NichePage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const q = useNiche(id);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <Skeleton className="h-96" />;
  const n = q.data;
  return (
    <div className="space-y-6">
      <PageHeader title={locale === "bn" && n.nameBn ? n.nameBn : n.name} subtitle={n.note} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat
          label={t("niche_products")}
          value={formatNumber(locale, n.products)}
          hint={`${t("niche_scored")}: ${formatNumber(locale, n.scoredProducts)}`}
        />
        <Stat
          label={t("opportunity")}
          value={n.averages ? formatNumber(locale, n.averages.opportunity) : null}
          hint={t("prov_estimated")}
        />
        <Stat label={t("niche_rising")} value={formatNumber(locale, n.risingKeywords)} />
        <Stat label={t("niche_listings")} value={formatNumber(locale, n.listings)} />
      </div>
      <Card>
        <SectionTitle>{t("niche_products")}</SectionTitle>
        <TableWrap label={t("niche_products")}>
          <thead>
            <tr>
              <th className={thClass}>{t("product")}</th>
              <th className={thClass}>{t("opportunity")}</th>
              <th className={thClass}>{t("demand")}</th>
              <th className={thClass}>{t("growth")}</th>
              <th className={thClass}>{t("competition")}</th>
            </tr>
          </thead>
          <tbody>
            {n.productList.map((p) => (
              <tr key={p.id}>
                <td className={tdClass}>
                  <Link href={`/products/${p.id}`} className="font-medium hover:underline">
                    {locale === "bn" && p.nameBn ? p.nameBn : p.name}
                  </Link>
                </td>
                <td className={`${tdClass} w-36`}>
                  <ScoreBar label={t("opportunity")} value={p.opportunity} compact />
                </td>
                <td className={`${tdClass} w-28 tabular-nums`}>{formatNumber(locale, p.demand)}</td>
                <td className={`${tdClass} w-28 tabular-nums`}>{formatNumber(locale, p.growth)}</td>
                <td className={`${tdClass} w-28 tabular-nums`}>
                  {formatNumber(locale, p.competition)}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
      <Notice>{t("estimatedNote")}</Notice>
    </div>
  );
}
