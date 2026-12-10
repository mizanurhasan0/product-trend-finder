"use client";

import { calculateProfit, type ProfitField, type ProfitInputs } from "@gpi/scoring-engine";
import { ProvenanceBadge } from "@/components/provenance";
import { cn } from "@gpi/ui";
import { Check, RotateCcw, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ProductPicker } from "@/components/product-picker";
import {
  Card,
  ErrorState,
  SectionTitle,
  PageHeader,
  Skeleton,
  buttonClass,
  inputClass,
} from "@/components/ui";
import { useDeleteProfit, useProfitHistory, useSaveProfit } from "@/lib/hooks";
import { formatDate, formatNumber, useI18n, type MessageKey } from "@/lib/i18n";

type FieldKey = Exclude<ProfitField, never> | "quantity";
const FIELDS: { key: FieldKey; pct?: boolean; optional?: boolean; estimable: boolean }[] = [
  { key: "sellingPrice", estimable: false },
  { key: "purchasePrice", estimable: true },
  { key: "shippingCost", estimable: true },
  { key: "customsCost", estimable: true },
  { key: "packagingCost", estimable: true },
  { key: "deliveryCost", estimable: true },
  { key: "marketingCost", estimable: true },
  { key: "paymentFeePct", pct: true, estimable: true },
  { key: "returnAllowancePct", pct: true, estimable: true },
  { key: "wholesalePrice", optional: true, estimable: true },
  { key: "quantity", optional: true, estimable: false },
];
type Values = Record<FieldKey, string>;
const EMPTY: Values = {
  sellingPrice: "",
  purchasePrice: "",
  shippingCost: "",
  customsCost: "",
  packagingCost: "",
  deliveryCost: "",
  marketingCost: "",
  paymentFeePct: "",
  returnAllowancePct: "",
  wholesalePrice: "",
  quantity: "",
};

function toInputs(v: Values, estimated: Set<ProfitField>): ProfitInputs | null {
  const n = (s: string) => (s.trim() === "" ? 0 : Number(s));
  const values = FIELDS.map((f) => n(v[f.key]));
  if (values.some((x) => !Number.isFinite(x) || x < 0)) return null;
  if (!(n(v.sellingPrice) > 0)) return null;
  if (n(v.paymentFeePct) > 100 || n(v.returnAllowancePct) > 100) return null;
  return {
    currency: "BDT",
    sellingPrice: n(v.sellingPrice),
    purchasePrice: n(v.purchasePrice),
    wholesalePrice: v.wholesalePrice.trim() ? n(v.wholesalePrice) : null,
    shippingCost: n(v.shippingCost),
    customsCost: n(v.customsCost),
    packagingCost: n(v.packagingCost),
    deliveryCost: n(v.deliveryCost),
    marketingCost: n(v.marketingCost),
    paymentFeePct: n(v.paymentFeePct),
    returnAllowancePct: n(v.returnAllowancePct),
    quantity: v.quantity.trim() ? Math.floor(n(v.quantity)) || null : null,
    estimatedFields: [...estimated],
  };
}

function Profit() {
  const { t, locale } = useI18n();
  const params = useSearchParams();
  const [values, setValues] = useState<Values>(() => ({
    ...EMPTY,
    sellingPrice: params.get("price") ?? "",
  }));
  const [estimated, setEstimated] = useState<Set<ProfitField>>(new Set());
  const [productId, setProductId] = useState<string | undefined>(
    params.get("product") ?? undefined,
  );
  const [label, setLabel] = useState("");
  const save = useSaveProfit();
  const history = useProfitHistory();
  const del = useDeleteProfit();

  const inputs = useMemo(() => toInputs(values, estimated), [values, estimated]);
  const r = useMemo(() => (inputs ? calculateProfit(inputs) : null), [inputs]);
  const bdt = (v: number | null) => (v === null ? null : `৳ ${formatNumber(locale, v, 2)}`);
  const touched = Object.values(values).some((v) => v !== "");

  const set = (k: FieldKey, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    save.reset();
  };
  const toggleEstimate = (k: ProfitField) =>
    setEstimated((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className="space-y-6 pb-20 xl:pb-0">
      <PageHeader title={t("profit_title")} subtitle={t("profit_subtitle")} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card>
          <SectionTitle
            aside={
              <button
                type="button"
                className={buttonClass.ghost}
                onClick={() => {
                  setValues(EMPTY);
                  setEstimated(new Set());
                  save.reset();
                }}
              >
                <RotateCcw className="size-4" aria-hidden /> {t("profit_reset")}
              </button>
            }
          >
            {t("profit_inputs")}
          </SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((f) => {
              const id = `pf-${f.key}`;
              const isEst = f.estimable && estimated.has(f.key as ProfitField);
              return (
                <div key={f.key} className="space-y-1 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={id} className="font-medium">
                      {t(`pf_${f.key}` as MessageKey)}
                    </label>
                    {f.estimable && (
                      <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-[var(--color-muted-foreground)]">
                        <input
                          type="checkbox"
                          className="size-3.5 accent-amber-500"
                          checked={isEst}
                          onChange={() => toggleEstimate(f.key as ProfitField)}
                        />
                        {t("profit_estimate")}
                      </label>
                    )}
                  </div>
                  <div className="relative">
                    <span
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-muted-foreground)]"
                      aria-hidden
                    >
                      {f.pct ? "%" : f.key === "quantity" ? "#" : "৳"}
                    </span>
                    <input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={f.pct ? 100 : undefined}
                      step="any"
                      value={values[f.key]}
                      onChange={(e) => set(f.key, e.target.value)}
                      className={cn(
                        inputClass,
                        "pl-8",
                        isEst && "border-amber-500/60 bg-amber-500/5",
                      )}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5 grid gap-4 border-t border-[var(--color-border)] pt-5 sm:grid-cols-2">
            <ProductPicker
              value={productId}
              onChange={setProductId}
              label={t("profit_linkProduct")}
            />
            <label className="space-y-1 text-sm">
              <span className="font-medium">{t("profit_label")}</span>
              <input
                className={inputClass}
                maxLength={120}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
          </div>
        </Card>

        <div
          id="profit-results"
          className="scroll-mt-20 space-y-4 xl:sticky xl:top-20 xl:self-start"
        >
          <Card>
            <SectionTitle
              aside={
                estimated.size ? (
                  <ProvenanceBadge provenance="estimated" />
                ) : (
                  <span className="rounded-full bg-[var(--color-muted)] px-2 py-0.5 text-xs font-medium text-[var(--color-muted-foreground)]">
                    {t("profit_userProvided")}
                  </span>
                )
              }
            >
              {t("profit_results")}
            </SectionTitle>
            {!r ? (
              <p className="text-sm text-[var(--color-muted-foreground)]">
                {touched ? t("profit_invalid") : t("profit_subtitle")}
              </p>
            ) : (
              <div className="space-y-4" aria-live="polite">
                <div className="rounded-lg bg-[var(--color-muted)]/60 p-4">
                  <p className="text-xs uppercase tracking-wide text-[var(--color-muted-foreground)]">
                    {t("pr_net")}
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-3xl font-semibold tabular-nums",
                      r.netProfitPerUnit !== null && r.netProfitPerUnit < 0
                        ? "text-[var(--color-danger)]"
                        : "text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    {bdt(r.netProfitPerUnit) ?? t("pr_needQty")}
                  </p>
                  <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
                    {t("pr_margin")}:{" "}
                    <strong className="tabular-nums">
                      {r.profitMarginPct === null
                        ? "—"
                        : `${formatNumber(locale, r.profitMarginPct, 1)}%`}
                    </strong>
                  </p>
                </div>
                <dl className="space-y-2 text-sm">
                  {(
                    [
                      ["pr_landed", bdt(r.landedCostPerUnit)],
                      ["pr_totalCost", bdt(r.totalCostPerUnit) ?? t("pr_needQty")],
                      ["pr_gross", bdt(r.grossProfitPerUnit)],
                      ["pr_breakEvenPrice", bdt(r.breakEvenPrice) ?? "—"],
                      [
                        "pr_breakEvenQty",
                        r.breakEvenQuantity === null
                          ? "—"
                          : r.breakEvenQuantity === 0
                            ? t("pr_breakEvenQtyZero")
                            : `${formatNumber(locale, r.breakEvenQuantity)} ${t("pr_units")}`,
                      ],
                      ...(r.wholesale
                        ? [
                            [
                              "pr_wholesale",
                              `${bdt(r.wholesale.profitPerUnit)} (${formatNumber(locale, r.wholesale.marginPct, 1)}%)`,
                            ] as const,
                          ]
                        : []),
                    ] as const
                  ).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex justify-between gap-3 border-b border-[var(--color-border)] pb-2 last:border-0"
                    >
                      <dt className="text-[var(--color-muted-foreground)]">{t(k as MessageKey)}</dt>
                      <dd className="text-right font-medium tabular-nums">{v}</dd>
                    </div>
                  ))}
                </dl>
                {r.totals && (
                  <div>
                    <p className="mb-2 text-sm font-medium">
                      {t("pr_totals")} ({formatNumber(locale, r.totals.quantity)} {t("pr_units")})
                    </p>
                    <dl className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-lg bg-[var(--color-muted)]/60 p-2">
                        <dt className="text-[var(--color-muted-foreground)]">{t("pr_revenue")}</dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">
                          {formatNumber(locale, r.totals.revenue)}
                        </dd>
                      </div>
                      <div className="rounded-lg bg-[var(--color-muted)]/60 p-2">
                        <dt className="text-[var(--color-muted-foreground)]">
                          {t("pr_batchCost")}
                        </dt>
                        <dd className="mt-0.5 text-sm font-semibold tabular-nums">
                          {formatNumber(locale, r.totals.totalCost)}
                        </dd>
                      </div>
                      <div className="rounded-lg bg-[var(--color-muted)]/60 p-2">
                        <dt className="text-[var(--color-muted-foreground)]">
                          {t("pr_batchProfit")}
                        </dt>
                        <dd
                          className={cn(
                            "mt-0.5 text-sm font-semibold tabular-nums",
                            r.totals.netProfit < 0 && "text-[var(--color-danger)]",
                          )}
                        >
                          {formatNumber(locale, r.totals.netProfit)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
                {r.warnings.length > 0 && (
                  <ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-[var(--color-muted-foreground)]">
                    {r.warnings.map((w) => (
                      <li key={w}>• {w}</li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className={cn(buttonClass.primary, "w-full")}
                  disabled={save.isPending || save.isSuccess}
                  onClick={() =>
                    inputs && save.mutate({ ...inputs, productId, label: label || undefined })
                  }
                >
                  {save.isSuccess ? (
                    <>
                      <Check className="size-4" aria-hidden /> {t("profit_saved")}
                    </>
                  ) : (
                    t("profit_save")
                  )}
                </button>
                {save.isError && <ErrorState error={save.error} />}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Phones and tablets: the results card is below the form, so keep the key numbers in view. */}
      {r && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--color-border)] bg-[var(--color-card)]/95 px-4 py-3 backdrop-blur xl:hidden print:hidden">
          <a
            href="#profit-results"
            className="mx-auto flex max-w-3xl items-center justify-between gap-3"
          >
            <span className="text-xs text-[var(--color-muted-foreground)]">{t("pr_net")}</span>
            <span className="flex items-baseline gap-3">
              <strong
                className={cn(
                  "text-lg tabular-nums",
                  r.netProfitPerUnit !== null && r.netProfitPerUnit < 0
                    ? "text-[var(--color-danger)]"
                    : "text-emerald-600 dark:text-emerald-400",
                )}
              >
                {bdt(r.netProfitPerUnit) ?? "—"}
              </strong>
              <span className="text-sm tabular-nums text-[var(--color-muted-foreground)]">
                {r.profitMarginPct === null ? "" : `${formatNumber(locale, r.profitMarginPct, 1)}%`}
              </span>
            </span>
          </a>
        </div>
      )}

      <Card>
        <SectionTitle>{t("profit_history")}</SectionTitle>
        {history.isPending && <Skeleton className="h-20" />}
        {history.data?.items.length === 0 && (
          <p className="text-sm text-[var(--color-muted-foreground)]">{t("profit_noHistory")}</p>
        )}
        <ul className="divide-y divide-[var(--color-border)]">
          {history.data?.items.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {h.inputs.label || h.productName || formatDate(locale, h.createdAt)}
                </p>
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {formatDate(locale, h.createdAt)}
                  {h.productName ? ` · ${h.productName}` : ""} · {t("pr_net")}:{" "}
                  {h.outputs.netProfitPerUnit === null
                    ? "—"
                    : `৳ ${formatNumber(locale, h.outputs.netProfitPerUnit, 2)}`}{" "}
                  · {t("pr_margin")}:{" "}
                  {h.outputs.profitMarginPct === null
                    ? "—"
                    : `${formatNumber(locale, h.outputs.profitMarginPct, 1)}%`}
                </p>
              </div>
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => {
                  const next = { ...EMPTY };
                  for (const f of FIELDS) {
                    const v = h.inputs[f.key];
                    next[f.key] = v === null || v === undefined ? "" : String(v);
                  }
                  setValues(next);
                  setEstimated(
                    new Set((h.inputs.estimatedFields as ProfitField[] | undefined) ?? []),
                  );
                  setProductId(h.productId ?? undefined);
                  setLabel(String(h.inputs.label ?? ""));
                  save.reset();
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                {t("profit_load")}
              </button>
              <button
                type="button"
                className={buttonClass.ghost}
                aria-label={`${t("delete")}: ${h.inputs.label ?? h.id}`}
                onClick={() => del.mutate(h.id)}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export default function ProfitPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Profit />
    </Suspense>
  );
}
