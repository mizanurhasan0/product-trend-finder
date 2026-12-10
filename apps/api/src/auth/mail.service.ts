import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.js";

/**
 * No email transport is configured yet (planned with the notification work in Phase 7).
 * In development the reset link is logged so the flow can be exercised end-to-end.
 * In production nothing is sent and the token is never logged: a warning is emitted instead.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  constructor(private readonly config: ConfigService<Env, true>) {}

  async sendPasswordReset(email: string, resetUrl: string): Promise<void> {
    if (this.config.get("NODE_ENV", { infer: true }) === "production") {
      this.logger.warn(
        `Password reset requested for ${email} but no mail transport is configured; nothing sent.`,
      );
      return;
    }
    this.logger.log(`[dev only] password reset link for ${email}: ${resetUrl}`);
  }
}
