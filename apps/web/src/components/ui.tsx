"use client";

import type { TrendStatus } from "@gpi/shared-types";
import { cn } from "@gpi/ui";
import type { ReactNode } from "react";
import { formatNumber, useI18n, type MessageKey } from "@/lib/i18n";

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section
      className={cn(
        "rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-sm",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
        {children}
      </h2>
      {aside}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && (
          <p className="mt-1 max-w-3xl text-sm text-[var(--color-muted-foreground)]">{subtitle}</p>
        )}
      </div>
      {actions}
    </header>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("animate-pulse rounded-md bg-[var(--color-muted)]", className)}
    />
  );
}

export function EmptyState({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--color-border)] p-8 text-center">
      <p className="font-medium">{title}</p>
      {body && (
        <p className="mx-auto mt-2 max-w-xl text-sm text-[var(--color-muted-foreground)]">{body}</p>
      )}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/5 p-4 text-sm"
    >
      <p className="font-medium">{t("error")}</p>
      <p className="mt-1 text-[var(--color-muted-foreground)]">
        {error instanceof Error ? error.message : String(error)}
      </p>
      {onRetry && (
        <button
          className="mt-3 rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-[var(--color-muted)]"
          onClick={onRetry}
        >
          {t("retry")}
        </button>
      )}
    </div>
  );
}

const TREND_STYLES: Record<TrendStatus, string> = {
  emerging: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  trending: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  viral: "bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300",
  seasonal: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  stable: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
  declining: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  insufficient_data: "bg-zinc-500/10 text-zinc-500",
};
export function TrendBadge({ status }: { status: TrendStatus }) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
        TREND_STYLES[status],
      )}
    >
      {t(`trend_${status}` as MessageKey)}
    </span>
  );
}

/** A score is a bar plus a number. `null` renders as an explicit "not enough data", never as an empty or zero bar. */
export function ScoreBar({
  label,
  value,
  inverse = false,
  compact = false,
}: {
  label: string;
  value: number | null;
  inverse?: boolean;
  /** Hide the visible label (table cells); it stays available to screen readers. */
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
        <span className={cn("text-[var(--color-muted-foreground)]", compact && "sr-only")}>
          {label}
        </span>
        <span
          className={cn(
            "tabular-nums",
            value === null ? "text-[var(--color-muted-foreground)]" : "font-medium",
          )}
        >
          {value === null ? t("noData") : formatNumber(locale, value, 0)}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-[var(--color-muted)]"
        role={value === null ? undefined : "meter"}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        {...(value !== null ? { "aria-valuenow": Math.round(value) } : {})}
      >
        {value !== null && (
          <div
            className={cn(
              "h-full rounded-full",
              inverse ? "bg-amber-500" : "bg-[var(--color-primary)]",
            )}
            style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
          />
        )}
      </div>
    </div>
  );
}

export function Pager({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  const { t, locale } = useI18n();
  if (totalPages <= 1) return null;
  const btn =
    "rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-[var(--color-muted)] disabled:opacity-40";
  return (
    <nav className="mt-4 flex items-center justify-between" aria-label="Pagination">
      <button className={btn} disabled={page <= 1} onClick={() => onChange(page - 1)}>
        {t("prev")}
      </button>
      <span className="text-sm text-[var(--color-muted-foreground)]">
        {t("page")} {formatNumber(locale, page)} {t("of")} {formatNumber(locale, totalPages)}
      </span>
      <button className={btn} disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        {t("next")}
      </button>
    </nav>
  );
}

export const inputClass =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]";

export const buttonClass = {
  primary:
    "inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--color-primary)] px-3.5 py-2 text-sm font-medium text-[var(--color-primary-foreground)] shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:ring-offset-2",
  secondary:
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-3.5 py-2 text-sm font-medium transition-colors hover:bg-[var(--color-muted)] disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]",
  ghost:
    "inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors hover:bg-[var(--color-muted)] disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]",
  danger:
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--color-danger)]/40 px-3 py-1.5 text-sm font-medium text-[var(--color-danger)] transition-colors hover:bg-[var(--color-danger)]/10 disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)]",
} as const;

/** One headline number with a label; `value === null` renders "—" (never a fabricated zero). */
export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "good" | "bad";
}) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-muted-foreground)]">
        {label}
      </p>
      <p
        className={cn(
          "mt-1.5 text-xl font-semibold tabular-nums sm:text-2xl",
          tone === "good" && "text-emerald-600 dark:text-emerald-400",
          tone === "bad" && "text-[var(--color-danger)]",
        )}
      >
        {value ?? "—"}
      </p>
      {hint && <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">{hint}</p>}
    </div>
  );
}

/** Horizontal-scrolling table wrapper so wide tables never break small screens. */
export function TableWrap({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div
      className="-mx-5 overflow-x-auto px-5"
      role="region"
      aria-label={label}
      tabIndex={label ? 0 : undefined}
    >
      <table className="w-full min-w-[36rem] text-left text-sm">{children}</table>
    </div>
  );
}
export const thClass =
  "border-b border-[var(--color-border)] px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)] first:pl-0";
export const tdClass = "border-b border-[var(--color-border)] px-3 py-2.5 align-top first:pl-0";

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-muted)]/50 px-3 py-2 text-xs text-[var(--color-muted-foreground)]">
      {children}
    </p>
  );
}

/** Shown when the API answers 403 so a page never looks broken. */
export function Forbidden() {
  const { t } = useI18n();
  return <EmptyState title={t("admin_forbidden")} />;
}
