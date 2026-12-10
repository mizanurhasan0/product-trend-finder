import type { ServiceStatus } from "@gpi/shared-types";
import { cn } from "@gpi/ui";

const LABEL: Record<ServiceStatus | "loading", string> = {
  up: "Operational",
  down: "Unreachable",
  disabled: "Disabled",
  loading: "Checking…",
};

const DOT: Record<ServiceStatus | "loading", string> = {
  up: "bg-[var(--color-success)]",
  down: "bg-[var(--color-danger)]",
  disabled: "bg-[var(--color-muted-foreground)]",
  loading: "bg-[var(--color-muted-foreground)] animate-pulse",
};

export interface StatusCardProps {
  name: string;
  status: ServiceStatus | "loading";
  latencyMs?: number;
  error?: string;
}

export function StatusCard({ name, status, latencyMs, error }: StatusCardProps) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{name}</h3>
        <span
          className="flex items-center gap-2 text-xs text-[var(--color-muted-foreground)]"
          role="status"
        >
          <span aria-hidden className={cn("size-2 rounded-full", DOT[status])} />
          {LABEL[status]}
        </span>
      </div>
      {latencyMs !== undefined && (
        <p className="mt-2 text-xs text-[var(--color-muted-foreground)]">{latencyMs} ms</p>
      )}
      {error && <p className="mt-2 text-xs text-[var(--color-danger)]">{error}</p>}
    </div>
  );
}
