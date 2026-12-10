import type { TrendAnalysis } from "@gpi/db";

export interface AnalyticsClient {
  analyze(args: {
    metric: string;
    series: { date: string; value: number }[];
    asOf?: Date;
  }): Promise<TrendAnalysis>;
}

/** Thin HTTP client for the Python analytics engine. Failures throw so BullMQ retries the (idempotent) job. */
export function createAnalyticsClient(
  baseUrl: string,
  token: string | undefined,
  timeoutMs = 60_000,
): AnalyticsClient {
  return {
    async analyze({ metric, series, asOf }) {
      const res = await fetch(new URL("/v1/trends/analyze", baseUrl), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { "x-internal-token": token } : {}),
        },
        body: JSON.stringify({ metric, series, ...(asOf ? { as_of: asOf.toISOString() } : {}) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(
          `analytics engine responded ${res.status}: ${(await res.text()).slice(0, 200)}`,
        );
      }
      const body = (await res.json()) as { result?: TrendAnalysis };
      if (!body.result?.status) throw new Error("analytics engine returned an unexpected response");
      return body.result;
    },
  };
}
