export type ServiceStatus = "up" | "down" | "disabled";

export interface HealthReport {
  status: "ok" | "degraded";
  service: string;
  version: string;
  timestamp: string;
  checks: Record<string, { status: ServiceStatus; latencyMs?: number; error?: string }>;
}
