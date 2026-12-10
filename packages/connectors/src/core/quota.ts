import { type Redis } from "ioredis";
import { QuotaExceededError } from "./types.js";

export interface QuotaTracker {
  /** Reserve `units` for `source`; throws QuotaExceededError (and reserves nothing) if it would pass `limit`. */
  consume(source: string, units: number, limit?: number): Promise<number>;
  used(source: string): Promise<number>;
}

/** Calendar-day key in the quota provider's reset timezone (YouTube resets at midnight Pacific). */
export function dayKey(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export class InMemoryQuotaTracker implements QuotaTracker {
  private readonly counts = new Map<string, number>();
  constructor(
    private readonly timeZone = "America/Los_Angeles",
    private readonly now: () => Date = () => new Date(),
  ) {}
  private key(source: string) {
    return `${source}:${dayKey(this.timeZone, this.now())}`;
  }
  async consume(source: string, units: number, limit?: number): Promise<number> {
    const k = this.key(source);
    const next = (this.counts.get(k) ?? 0) + units;
    if (limit !== undefined && next > limit)
      throw new QuotaExceededError(
        `Daily quota for ${source} exhausted (${next - units}/${limit} used)`,
      );
    this.counts.set(k, next);
    return next;
  }
  async used(source: string): Promise<number> {
    return this.counts.get(this.key(source)) ?? 0;
  }
}

/** Shared by API and worker, so the admin panel sees what collection jobs consumed. */
export class RedisQuotaTracker implements QuotaTracker {
  constructor(
    private readonly redis: Redis,
    private readonly timeZone = "America/Los_Angeles",
  ) {}
  private key(source: string) {
    return `gpi:quota:${source}:${dayKey(this.timeZone)}`;
  }
  async consume(source: string, units: number, limit?: number): Promise<number> {
    const k = this.key(source);
    const total = await this.redis.incrby(k, units);
    if (total === units) await this.redis.expire(k, 3 * 86_400);
    if (limit !== undefined && total > limit) {
      await this.redis.decrby(k, units);
      throw new QuotaExceededError(
        `Daily quota for ${source} exhausted (${total - units}/${limit} used)`,
      );
    }
    return total;
  }
  async used(source: string): Promise<number> {
    return Number((await this.redis.get(this.key(source))) ?? 0);
  }
}
