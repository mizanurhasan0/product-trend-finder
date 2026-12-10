import type { DataProvenance } from "@gpi/shared-types";
import { cn } from "./cn.js";

const LABELS: Record<DataProvenance, string> = {
  verified: "Verified",
  estimated: "Estimated",
  ai_generated: "AI-generated",
  historical: "Historical",
  missing: "Missing data",
};

const STYLES: Record<DataProvenance, string> = {
  verified: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  estimated: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  ai_generated: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  historical: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  missing: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
};

/** Every metric in the product is labelled with how trustworthy it is. */
export function ProvenanceBadge({
  provenance,
  className,
  label,
}: {
  provenance: DataProvenance;
  className?: string;
  /** Translated label; defaults to English. */
  label?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        STYLES[provenance],
        className,
      )}
    >
      {label ?? LABELS[provenance]}
    </span>
  );
}
