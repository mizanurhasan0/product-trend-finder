import { HttpError, QuotaExceededError, noopLogger, type Logger } from "./types.js";
import type { QuotaTracker } from "./quota.js";

export interface HttpClientOptions {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Minimum spacing between requests, i.e. a simple rate limit (e.g. 200 ms = 5 req/s). */
  minIntervalMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  logger?: Logger;
}

export interface RequestOptions {
  headers?: Record<string, string>;
  /** Quota units to reserve before the request; refunded behaviour is not attempted (calls cost even when invalid). */
  quota?: { tracker: QuotaTracker; source: string; units: number; limit?: number };
  /** Lets a provider mark a response as terminal (e.g. quotaExceeded) instead of retryable. */
  classify?: (status: number, body: unknown) => "retry" | "fatal" | "quota" | undefined;
}

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Strips secrets (API keys, tokens) from URLs before they reach logs or error messages. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()])
      if (/key|token|secret|signature/i.test(k)) u.searchParams.set(k, "REDACTED");
    return u.toString();
  } catch {
    return "[invalid url]";
  }
}

/** JSON-over-HTTP client with timeout, exponential backoff with jitter, rate limiting and quota accounting. */
export class HttpClient {
  private readonly o: Required<Omit<HttpClientOptions, "logger">> & { logger: Logger };
  private lastRequestAt = 0;

  constructor(options: HttpClientOptions = {}) {
    this.o = {
      timeoutMs: options.timeoutMs ?? 15_000,
      maxRetries: options.maxRetries ?? 3,
      baseDelayMs: options.baseDelayMs ?? 500,
      maxDelayMs: options.maxDelayMs ?? 30_000,
      minIntervalMs: options.minIntervalMs ?? 0,
      fetch: options.fetch ?? fetch,
      sleep: options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      random: options.random ?? Math.random,
      logger: options.logger ?? noopLogger,
    };
  }

  private async throttle(): Promise<void> {
    if (!this.o.minIntervalMs) return;
    const wait = this.lastRequestAt + this.o.minIntervalMs - Date.now();
    this.lastRequestAt = Math.max(Date.now(), this.lastRequestAt + this.o.minIntervalMs);
    if (wait > 0) await this.o.sleep(wait);
  }

  private backoff(attempt: number, retryAfterMs?: number): number {
    const exp = Math.min(this.o.maxDelayMs, this.o.baseDelayMs * 2 ** attempt);
    const jittered = exp / 2 + this.o.random() * (exp / 2); // "equal jitter"
    return Math.max(jittered, retryAfterMs ?? 0);
  }

  async getJson<T = unknown>(url: string, opts: RequestOptions = {}): Promise<T> {
    const safeUrl = redactUrl(url);
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.o.maxRetries; attempt++) {
      if (opts.quota)
        await opts.quota.tracker.consume(opts.quota.source, opts.quota.units, opts.quota.limit);
      await this.throttle();

      let retryAfterMs: number | undefined;
      let terminal: Error | undefined;
      try {
        const res = await this.o.fetch(url, {
          headers: { accept: "application/json", ...opts.headers },
          signal: AbortSignal.timeout(this.o.timeoutMs),
        });
        if (res.ok) return (await res.json()) as T;

        const body: unknown = await res.json().catch(() => undefined);
        const verdict = opts.classify?.(res.status, body);
        const err = new HttpError(`HTTP ${res.status} from ${safeUrl}`, res.status, body);
        if (verdict === "quota") {
          terminal = new QuotaExceededError(`Provider reported quota exhausted for ${safeUrl}`);
        } else if (verdict === "fatal" || (verdict === undefined && !RETRYABLE.has(res.status))) {
          terminal = err;
        } else {
          lastError = err;
          const ra = Number(res.headers.get("retry-after"));
          if (Number.isFinite(ra) && ra > 0) retryAfterMs = ra * 1000;
        }
      } catch (err) {
        // network failure or timeout (AbortError / TimeoutError): retryable
        lastError = err;
      }
      if (terminal) throw terminal;

      if (attempt === this.o.maxRetries) break;
      const delay = this.backoff(attempt, retryAfterMs);
      this.o.logger.warn("request failed, retrying", {
        url: safeUrl,
        attempt: attempt + 1,
        delayMs: Math.round(delay),
      });
      await this.o.sleep(delay);
    }
    this.o.logger.error("request failed permanently", { url: safeUrl });
    throw lastError instanceof Error ? lastError : new Error(`Request to ${safeUrl} failed`);
  }
}
