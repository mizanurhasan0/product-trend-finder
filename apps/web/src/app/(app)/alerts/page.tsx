"use client";

import { cn } from "@gpi/ui";
import { Pause, Play, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { ProductPicker } from "@/components/product-picker";
import {
  Card,
  EmptyState,
  ErrorState,
  Notice,
  PageHeader,
  SectionTitle,
  Skeleton,
  buttonClass,
  inputClass,
} from "@/components/ui";
import { useAlerts, useCountry, useCreateAlert, useDeleteAlert, useUpdateAlert } from "@/lib/hooks";
import { formatDate, useI18n, type MessageKey } from "@/lib/i18n";
import type { Alert, AlertCondition } from "@/lib/types";
import { useParamState } from "@/lib/use-param";

const STATUSES = ["emerging", "trending", "viral", "seasonal", "stable", "declining"] as const;
const SCORES = ["opportunity", "demand", "growth", "competition", "confidence"] as const;

function describe(c: AlertCondition, t: (k: MessageKey) => string) {
  if (c.kind === "trend_status")
    return `${t("alerts_statuses")}: ${c.statuses.map((s) => t(`trend_${s}` as MessageKey)).join(", ")}`;
  if (c.kind === "score_threshold")
    return `${t(c.score as MessageKey)} ${t(`alerts_op_${c.op}` as MessageKey)} ${c.value}`;
  return `${t(`dir_${c.direction}` as MessageKey)} ≥ ${c.pct}%`;
}

function StateBadge({ a }: { a: Alert }) {
  const { t } = useI18n();
  const s = a.lastState;
  const style =
    s === "met"
      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : s === "no_data"
        ? "bg-zinc-500/10 text-zinc-500"
        : "bg-sky-500/10 text-sky-700 dark:text-sky-300";
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", style)}>
      {t(s ? (`alerts_state_${s}` as MessageKey) : "alerts_state_pending")}
    </span>
  );
}

function NewAlert({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const country = useCountry();
  const create = useCreateAlert();
  const [productId, setProductId] = useParamState("product");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AlertCondition["kind"]>("trend_status");
  const [statuses, setStatuses] = useState<string[]>(["emerging", "trending", "viral"]);
  const [score, setScore] = useState<(typeof SCORES)[number]>("opportunity");
  const [op, setOp] = useState<"gte" | "lte">("gte");
  const [value, setValue] = useState("70");
  const [direction, setDirection] = useState<"drop" | "rise" | "any">("drop");
  const [pct, setPct] = useState("10");

  const condition: AlertCondition =
    kind === "trend_status"
      ? { kind, statuses }
      : kind === "score_threshold"
        ? { kind, score, op, value: Number(value) }
        : { kind, direction, pct: Number(pct) };
  const valid =
    !!productId && name.trim().length >= 2 && (kind !== "trend_status" || statuses.length > 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid || !productId) return;
    create.mutate(
      { name: name.trim(), productId, country, condition },
      {
        onSuccess: () => {
          setProductId(undefined);
          onDone();
        },
      },
    );
  };

  return (
    <Card>
      <SectionTitle>{t("alerts_new")}</SectionTitle>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <ProductPicker value={productId} onChange={setProductId} />
          <label className="space-y-1 text-sm">
            <span className="font-medium">{t("name")}</span>
            <input
              className={inputClass}
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("alerts_kind")}</legend>
          <div className="flex flex-wrap gap-2">
            {(["trend_status", "score_threshold", "price_change"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-sm",
                  kind === k
                    ? "border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]"
                    : "border-[var(--color-border)] hover:bg-[var(--color-muted)]",
                )}
              >
                {t(`ak_${k}` as MessageKey)}
              </button>
            ))}
          </div>
        </fieldset>
        {kind === "trend_status" && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t("alerts_statuses")}</legend>
            <div className="flex flex-wrap gap-3">
              {STATUSES.map((s) => (
                <label key={s} className="inline-flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    className="accent-[var(--color-primary)]"
                    checked={statuses.includes(s)}
                    onChange={() =>
                      setStatuses((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))
                    }
                  />
                  {t(`trend_${s}` as MessageKey)}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {kind === "score_threshold" && (
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="font-medium">{t("alerts_score")}</span>
              <select
                className={inputClass}
                value={score}
                onChange={(e) => setScore(e.target.value as typeof score)}
              >
                {SCORES.map((s) => (
                  <option key={s} value={s}>
                    {t(s as MessageKey)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">&nbsp;</span>
              <select
                className={inputClass}
                value={op}
                onChange={(e) => setOp(e.target.value as "gte" | "lte")}
              >
                <option value="gte">{t("alerts_op_gte")}</option>
                <option value="lte">{t("alerts_op_lte")}</option>
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">{t("alerts_value")}</span>
              <input
                className={inputClass}
                type="number"
                min={0}
                max={100}
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
          </div>
        )}
        {kind === "price_change" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium">{t("alerts_direction")}</span>
              <select
                className={inputClass}
                value={direction}
                onChange={(e) => setDirection(e.target.value as typeof direction)}
              >
                <option value="drop">{t("dir_drop")}</option>
                <option value="rise">{t("dir_rise")}</option>
                <option value="any">{t("dir_any")}</option>
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">{t("alerts_pct")}</span>
              <input
                className={inputClass}
                type="number"
                min={1}
                max={100}
                required
                value={pct}
                onChange={(e) => setPct(e.target.value)}
              />
            </label>
          </div>
        )}
        {create.isError && <ErrorState error={create.error} />}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className={buttonClass.primary}
            disabled={!valid || create.isPending}
          >
            {t("create")}
          </button>
          <button type="button" className={buttonClass.secondary} onClick={onDone}>
            {t("cancel")}
          </button>
        </div>
        <Notice>{t("alerts_channel")}</Notice>
      </form>
    </Card>
  );
}

function Alerts() {
  const { t, locale } = useI18n();
  const q = useAlerts();
  const update = useUpdateAlert();
  const del = useDeleteAlert();
  const [productParam] = useParamState("product");
  const [creating, setCreating] = useState(!!productParam);
  return (
    <div className="space-y-4">
      <PageHeader
        title={t("alerts_title")}
        subtitle={t("alerts_subtitle")}
        actions={
          !creating && (
            <button type="button" className={buttonClass.primary} onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden /> {t("alerts_new")}
            </button>
          )
        }
      />
      {creating && <NewAlert onDone={() => setCreating(false)} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isPending && <Skeleton className="h-40" />}
      {q.data?.length === 0 && !creating && (
        <EmptyState title={t("alerts_empty")} body={t("alerts_subtitle")} />
      )}
      {!!q.data?.length && (
        <Card className="p-0">
          <ul className="divide-y divide-[var(--color-border)]">
            {q.data.map((a) => (
              <li
                key={a.id}
                className={cn(
                  "flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center",
                  !a.isActive && "opacity-60",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{a.name}</p>
                    <StateBadge a={a} />
                    {!a.isActive && (
                      <span className="text-xs text-[var(--color-muted-foreground)]">
                        {t("alerts_paused")}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-[var(--color-muted-foreground)]">
                    <Link href={`/products/${a.product.id}`} className="hover:underline">
                      {locale === "bn" && a.product.nameBn ? a.product.nameBn : a.product.name}
                    </Link>{" "}
                    · {describe(a.condition, t)}
                  </p>
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    {t("alerts_lastTriggered")}:{" "}
                    {a.lastTriggeredAt ? formatDate(locale, a.lastTriggeredAt) : t("never")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    onClick={() => update.mutate({ id: a.id, isActive: !a.isActive })}
                  >
                    {a.isActive ? (
                      <>
                        <Pause className="size-4" aria-hidden /> {t("alerts_pause")}
                      </>
                    ) : (
                      <>
                        <Play className="size-4" aria-hidden /> {t("alerts_resume")}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className={buttonClass.ghost}
                    aria-label={`${t("delete")}: ${a.name}`}
                    onClick={() => del.mutate(a.id)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export default function AlertsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Alerts />
    </Suspense>
  );
}
