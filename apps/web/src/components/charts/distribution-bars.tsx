"use client";

import type { TrendStatus } from "@gpi/shared-types";
import { formatNumber, useI18n, type MessageKey } from "@/lib/i18n";

const ORDER: TrendStatus[] = [
  "viral",
  "trending",
  "emerging",
  "seasonal",
  "stable",
  "declining",
  "insufficient_data",
];

/** Horizontal bars with the count printed, so the chart never relies on colour alone. */
export function DistributionBars({ data }: { data: Partial<Record<TrendStatus, number>> }) {
  const { t, locale } = useI18n();
  const max = Math.max(1, ...Object.values(data).map((v) => v ?? 0));
  return (
    <ul className="space-y-2">
      {ORDER.filter((s) => (data[s] ?? 0) > 0).map((s) => (
        <li key={s} className="grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3 text-sm">
          <span>{t(`trend_${s}` as MessageKey)}</span>
          <span className="h-2 overflow-hidden rounded-full bg-[var(--color-muted)]">
            <span
              className="block h-full rounded-full bg-[var(--color-primary)]"
              style={{ width: `${((data[s] ?? 0) / max) * 100}%` }}
            />
          </span>
          <span className="text-right tabular-nums">{formatNumber(locale, data[s] ?? 0)}</span>
        </li>
      ))}
    </ul>
  );
}
