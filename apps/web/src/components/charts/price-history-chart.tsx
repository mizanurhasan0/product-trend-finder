"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber, useI18n } from "@/lib/i18n";
import type { PriceMonth } from "@/lib/types";

/** Monthly median listing price; one currency only (mixed currencies are never combined). */
export function PriceHistoryChart({ data, height = 220 }: { data: PriceMonth[]; height?: number }) {
  const { t, locale } = useI18n();
  const currencies = [...new Set(data.map((d) => d.currency))];
  const currency = currencies[0];
  const rows = data.filter((d) => d.currency === currency);
  if (rows.length < 2) return null;
  return (
    <div>
      <div role="img" aria-label={t("comp_priceHistory")} style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} />
            <YAxis
              width={56}
              tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
              tickFormatter={(v: number) => formatNumber(locale, v)}
            />
            <Tooltip
              contentStyle={{
                background: "var(--color-card)",
                border: "1px solid var(--color-border)",
                borderRadius: 8,
                fontSize: 12,
              }}
              formatter={(v) => [
                `${formatNumber(locale, Number(v), 2)} ${currency}`,
                t("price_median"),
              ]}
            />
            <Line
              type="monotone"
              dataKey="median"
              stroke="var(--color-primary)"
              strokeWidth={2}
              dot={{ r: 3 }}
              connectNulls={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {currencies.length > 1 && (
        <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
          {currency} only; other currencies: {currencies.slice(1).join(", ")}.
        </p>
      )}
      <ul className="sr-only">
        {rows.map((r) => (
          <li key={r.month}>
            {r.month}: {r.median} {r.currency}
          </li>
        ))}
      </ul>
    </div>
  );
}
