import type { CookieOptions, Response } from "express";
import type { TokenPair } from "./auth.types.js";

export const ACCESS_COOKIE = "gpi_at";
export const REFRESH_COOKIE = "gpi_rt";
const REFRESH_PATH = "/api/v1/auth"; // refresh cookie is only ever sent to auth endpoints

export interface CookieConfig {
  secure: boolean;
  domain?: string | undefined;
  refreshTtlMs: number;
}

function base(cfg: CookieConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: cfg.secure,
    sameSite: "lax",
    ...(cfg.domain ? { domain: cfg.domain } : {}),
  };
}

export function setAuthCookies(res: Response, tokens: TokenPair, cfg: CookieConfig): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, {
    ...base(cfg),
    path: "/",
    maxAge: tokens.accessExpiresInSeconds * 1000,
  });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...base(cfg),
    path: REFRESH_PATH,
    maxAge: cfg.refreshTtlMs,
  });
}

export function clearAuthCookies(res: Response, cfg: CookieConfig): void {
  res.clearCookie(ACCESS_COOKIE, { ...base(cfg), path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...base(cfg), path: REFRESH_PATH });
}
