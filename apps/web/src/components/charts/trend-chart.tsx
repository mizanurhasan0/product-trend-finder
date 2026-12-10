"use client";

import { useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber, useI18n } from "@/lib/i18n";
import type { KeywordSeries } from "@/lib/types";

interface Row {
  date: string;
  observed?: number;
  forecast?: number;
  band?: [number, number];
}

/** Observed series plus (when the engine produced one) its forecast with the 80% interval. Gaps stay gaps. */
export function TrendChart({ series, height = 260 }: { series: KeywordSeries; height?: number }) {
  const { t, locale } = useI18n();
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = series.points.map((p) => ({ date: p.date, observed: p.value }));
    const last = out.at(-1);
    if (series.forecast && last) {
      // Anchor the forecast line at the last observation so the two lines connect.
      last.forecast = last.observed;
      for (const f of series.forecast.points)
        out.push({ date: f.date, forecast: f.value, band: [f.lower, f.upper] });
    }
    return out;
  }, [series]);

  return (
    <div
      role="img"
      aria-label={`${series.keyword.text}: ${t("chart_observed")}`}
      style={{ height }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11 }}
            minTickGap={32}
            stroke="var(--color-muted-foreground)"
          />
          <YAxis
            tick={{ fontSize: 11 }}
            stroke="var(--color-muted-foreground)"
            domain={[0, "auto"]}
          />
          <Tooltip
            contentStyle={{
              background: "var(--color-card)",
              border: "1px solid var(--color-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(v) =>
              Array.isArray(v)
                ? `${formatNumber(locale, Number(v[0]), 1)} – ${formatNumber(locale, Number(v[1]), 1)}`
                : formatNumber(locale, Number(v), 1)
            }
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area
            dataKey="band"
            name={t("chart_interval")}
            stroke="none"
            fill="var(--color-primary)"
            fillOpacity={0.15}
            connectNulls
            isAnimationActive={false}
          />
          <Line
            dataKey="observed"
            name={t("chart_observed")}
            stroke="var(--color-primary)"
            strokeWidth={2}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="forecast"
            name={t("chart_forecast")}
            stroke="var(--color-primary)"
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
