"use client";

import { cn } from "@gpi/ui";
import { useI18n, type MessageKey } from "@/lib/i18n";
import type { ReportStatus } from "@/lib/types";

const STYLE: Record<ReportStatus, string> = {
  pending: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
  running: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  completed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  failed: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  const { t } = useI18n();
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STYLE[status])}>
      {t(`rep_status_${status}` as MessageKey)}
    </span>
  );
}
