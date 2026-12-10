import type { AuthUser } from "@gpi/shared-types";
import type { Request } from "express";

export type AuthenticatedRequest = Request & { user?: AuthUser };

export interface ClientMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessExpiresInSeconds: number;
}
