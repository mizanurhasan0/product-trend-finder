import { z } from "zod";

export const healthReportSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string(),
  version: z.string(),
  timestamp: z.string(),
  checks: z.record(
    z.string(),
    z.object({
      status: z.enum(["up", "down", "disabled"]),
      latencyMs: z.number().optional(),
      error: z.string().optional(),
    }),
  ),
});
