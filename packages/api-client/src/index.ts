import type { HealthReport } from "@gpi/shared-types";
import { healthReportSchema } from "@gpi/validation";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ApiClientOptions {
  baseUrl: string; // e.g. http://localhost:4000/api/v1
  fetch?: typeof fetch;
}

/** Minimal typed client. Endpoint methods are added alongside their API modules. */
export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    // Browsers throw "Illegal invocation" when window.fetch is called with another `this`, so wrap it.
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  private refreshing: Promise<boolean> | null = null;

  /**
   * Typed JSON request against the `{success, data}` envelope. Sends cookies (httpOnly auth), and on a 401 from a
   * non-auth route tries one single-flight refresh before retrying once. Throws ApiError with the server's message.
   */
  async request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options: {
      query?: Record<string, string | number | boolean | undefined | null>;
      body?: unknown;
    } = {},
  ): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(options.query ?? {})) {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    }
    const url = `${this.baseUrl}${path}${qs.size ? `?${qs}` : ""}`;
    const send = () =>
      this.fetchImpl(url, {
        method,
        credentials: "include",
        headers: {
          accept: "application/json",
          ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    let res = await send();
    if (res.status === 401 && !path.startsWith("/auth/") && (await this.refresh()))
      res = await send();
    if (res.status === 204) return undefined as T;
    const body = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: T;
      error?: { message?: string };
    } | null;
    if (!res.ok || body?.success === false) {
      throw new ApiError(body?.error?.message ?? `${method} ${path} failed`, res.status);
    }
    return body?.data as T;
  }

  private refresh(): Promise<boolean> {
    this.refreshing ??= this.fetchImpl(`${this.baseUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  private async get(path: string): Promise<unknown> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      headers: { accept: "application/json" },
    });
    // Health returns 503 with a valid body when degraded; any other failure is an error.
    if (!res.ok && res.status !== 503) throw new ApiError(`GET ${path} failed`, res.status);
    return res.json();
  }

  async health(): Promise<HealthReport> {
    const body = (await this.get("/health")) as { data?: unknown };
    return healthReportSchema.parse(body.data ?? body);
  }
}
