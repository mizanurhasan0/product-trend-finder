"use client";

import type {
  DataProvenance,
  EvidenceItem,
  GroundedStatementDto,
  StatementKind,
} from "@gpi/shared-types";
import { ProvenanceBadge } from "@/components/provenance";
import { cn } from "@gpi/ui";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { formatDate, useI18n, type MessageKey } from "@/lib/i18n";

export function ProvBadge({ provenance }: { provenance: DataProvenance }) {
  return <ProvenanceBadge provenance={provenance} />;
}

const KIND_STYLE: Record<StatementKind, string> = {
  verified_fact: "border-emerald-500/40 text-emerald-700 dark:text-emerald-300",
  estimate: "border-amber-500/40 text-amber-700 dark:text-amber-300",
  insight: "border-violet-500/40 text-violet-700 dark:text-violet-300",
  recommendation: "border-sky-500/40 text-sky-700 dark:text-sky-300",
};

/** What kind of statement this is (fact / estimate / AI insight / recommendation). */
export function KindBadge({ kind }: { kind: StatementKind }) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium",
        KIND_STYLE[kind],
      )}
    >
      {t(`kind_${kind}` as MessageKey)}
    </span>
  );
}

export function EvidenceCard({ e }: { e: EvidenceItem }) {
  const { locale } = useI18n();
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-muted)]/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-[var(--color-muted-foreground)]">{e.id}</span>
        <span className="font-medium">{e.title}</span>
        <ProvBadge provenance={e.provenance} />
      </div>
      <p className="mt-1 text-[var(--color-muted-foreground)]">{e.text}</p>
      <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
        {e.source?.name ?? "Global Product Intelligence"}
        {e.observedAt ? ` · ${formatDate(locale, e.observedAt)}` : ""}
      </p>
    </div>
  );
}

/** Statements with their label and clickable evidence ids that expand inline. */
export function StatementList({
  items,
  evidence,
  extra,
}: {
  items: (GroundedStatementDto & { extra?: React.ReactNode })[];
  evidence: Map<string, EvidenceItem>;
  extra?: (i: number) => React.ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="space-y-3">
      {items.map((s, i) => (
        <li key={i} className="text-sm">
          <div className="flex flex-wrap items-start gap-2">
            <KindBadge kind={s.kind} />
            <span className="min-w-0 flex-1">{s.statement}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-1">
            {extra?.(i)}
            {s.evidenceIds.map((id) => {
              const key = `${i}-${id}`;
              return (
                <button
                  key={id}
                  type="button"
                  aria-expanded={open === key}
                  onClick={() => setOpen(open === key ? null : key)}
                  className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[11px] hover:bg-[var(--color-border)]"
                >
                  {id}
                </button>
              );
            })}
          </div>
          {s.evidenceIds.map((id) =>
            open === `${i}-${id}` && evidence.get(id) ? (
              <div key={id} className="mt-2">
                <EvidenceCard e={evidence.get(id)!} />
              </div>
            ) : null,
          )}
        </li>
      ))}
    </ul>
  );
}

export function WarningList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-medium">
        <AlertTriangle className="size-4" aria-hidden /> {title}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[var(--color-muted-foreground)]">
        {items.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

export function PlainList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="text-sm">
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[var(--color-muted-foreground)]">
        {items.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
    </div>
  );
}
