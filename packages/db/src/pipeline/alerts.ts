import { sql } from "drizzle-orm";
import type { Database } from "../index.js";

type Row = Record<string, unknown>;

/** Mirrors `alertConditionSchema` in @gpi/validation (kept structural to avoid a dependency cycle). */
export type AlertConditionData =
  | { kind: "trend_status"; statuses: string[] }
  | {
      kind: "score_threshold";
      score: "opportunity" | "demand" | "growth" | "competition" | "confidence";
      op: "gte" | "lte";
      value: number;
    }
  | { kind: "price_change"; direction: "drop" | "rise" | "any"; pct: number };

export interface AlertEvaluation {
  /** `met`, `not_met` or `no_data`; never treats missing data as a match. */
  state: "met" | "not_met" | "no_data";
  detail: string;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Evaluates one alert condition against stored, verified/estimated rows only. */
export async function evaluateCondition(
  db: Database,
  a: { productId: string; countryId: string | null; condition: AlertConditionData },
): Promise<AlertEvaluation> {
  const c = a.condition;
  const countryFilter = a.countryId ? sql`and te.country_id = ${a.countryId}` : sql``;
  if (c.kind === "trend_status") {
    const rows = (
      await db.execute(sql`
        select distinct on (te.keyword_id) k.text, te.status
        from trend_events te
        join product_keywords pk on pk.keyword_id = te.keyword_id and pk.product_id = ${a.productId}
        join keywords k on k.id = te.keyword_id
        where true ${countryFilter}
        order by te.keyword_id, te.detected_at desc`)
    ).rows as Row[];
    const known = rows.filter((r) => r.status !== "insufficient_data");
    if (!known.length) return { state: "no_data", detail: "No trend classification yet" };
    const hit = known.filter((r) => c.statuses.includes(String(r.status)));
    return hit.length
      ? {
          state: "met",
          detail: hit.map((r) => `"${String(r.text)}" is ${String(r.status)}`).join("; "),
        }
      : {
          state: "not_met",
          detail: known.map((r) => `"${String(r.text)}" is ${String(r.status)}`).join("; "),
        };
  }
  if (c.kind === "score_threshold") {
    const scoreCountry = a.countryId ? sql`and ps.country_id = ${a.countryId}` : sql``;
    const [row] = (
      await db.execute(sql`
        select ps.status, ps.opportunity_score, ps.demand_score, ps.growth_score, ps.competition_score, ps.confidence_score
        from product_scores ps where ps.product_id = ${a.productId} ${scoreCountry}
        order by ps.computed_at desc limit 1`)
    ).rows as Row[];
    const v = row ? num(row[`${c.score}_score`]) : null;
    if (v === null) return { state: "no_data", detail: `No ${c.score} score (insufficient data)` };
    const met = c.op === "gte" ? v >= c.value : v <= c.value;
    const detail = `${c.score} score is ${v.toFixed(0)} (alert when ${c.op === "gte" ? "≥" : "≤"} ${c.value})`;
    return { state: met ? "met" : "not_met", detail };
  }
  // price_change: median of the latest day vs the median of the day closest to 30 days earlier, same currency only.
  const days = (
    await db.execute(sql`
      select date_trunc('day', po.observed_at) as day, po.currency,
             percentile_cont(0.5) within group (order by po.price) as median
      from price_observations po join marketplace_listings l on l.id = po.listing_id
      where l.product_id = ${a.productId}
      group by 1, 2 order by 1 desc limit 120`)
  ).rows as Row[];
  if (days.length < 2)
    return { state: "no_data", detail: "Fewer than two days of price observations" };
  const latest = days[0]!;
  const target = new Date(String(latest.day)).getTime() - 30 * 86_400_000;
  const older = days
    .slice(1)
    .filter((d) => d.currency === latest.currency)
    .sort(
      (x, y) =>
        Math.abs(new Date(String(x.day)).getTime() - target) -
        Math.abs(new Date(String(y.day)).getTime() - target),
    )[0];
  if (!older) return { state: "no_data", detail: "No earlier prices in the same currency" };
  const from = Number(older.median);
  const to = Number(latest.median);
  if (!(from > 0)) return { state: "no_data", detail: "Earlier median price is zero" };
  const change = ((to - from) / from) * 100;
  const met =
    c.direction === "drop"
      ? change <= -c.pct
      : c.direction === "rise"
        ? change >= c.pct
        : Math.abs(change) >= c.pct;
  const dayStr = (d: unknown) => new Date(String(d)).toISOString().slice(0, 10);
  return {
    state: met ? "met" : "not_met",
    detail: `Median listing price ${from.toFixed(2)} → ${to.toFixed(2)} ${String(latest.currency)} (${change >= 0 ? "+" : ""}${change.toFixed(1)}%, ${dayStr(older.day)} to ${dayStr(latest.day)})`,
  };
}

export interface AlertRunSummary {
  evaluated: number;
  triggered: number;
  noData: number;
}

/**
 * Evaluates active alerts (all, or the given ids) and creates an in-app notification only when an
 * alert's state changes to `met`, so a condition that stays true does not notify again.
 */
export async function runAlerts(db: Database, alertIds?: string[]): Promise<AlertRunSummary> {
  const filter = alertIds?.length
    ? sql`and a.id in (${sql.join(
        alertIds.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql``;
  const alerts = (
    await db.execute(sql`
      select a.id, a.user_id, a.name, a.product_id, a.country_id, a.condition, a.last_state, p.canonical_name
      from alerts a join products p on p.id = a.product_id
      where a.is_active ${filter}`)
  ).rows as Row[];
  const summary: AlertRunSummary = { evaluated: 0, triggered: 0, noData: 0 };
  for (const a of alerts) {
    const ev = await evaluateCondition(db, {
      productId: String(a.product_id),
      countryId: (a.country_id as string | null) ?? null,
      condition: a.condition as AlertConditionData,
    });
    summary.evaluated++;
    if (ev.state === "no_data") summary.noData++;
    const fire = ev.state === "met" && a.last_state !== "met";
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        update alerts set last_state = ${ev.state}, last_evaluated_at = now()
          ${fire ? sql`, last_triggered_at = now()` : sql``}
        where id = ${String(a.id)}`);
      if (!fire) return;
      await tx.execute(sql`
        insert into notifications (user_id, alert_id, kind, title, body, data)
        values (${String(a.user_id)}, ${String(a.id)}, 'alert', ${`${String(a.name)}: ${String(a.canonical_name)}`},
                ${ev.detail}, ${JSON.stringify({ productId: a.product_id, state: ev.state })}::jsonb)`);
      await tx.execute(
        sql`update alert_subscriptions set last_triggered_at = now() where alert_id = ${String(a.id)}`,
      );
    });
    if (fire) summary.triggered++;
  }
  return summary;
}
