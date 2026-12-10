import { Global, Inject, Injectable, Logger, Module } from "@nestjs/common";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { auditLogs } from "@gpi/db";

export interface AuditEntry {
  action: string;
  userId?: string | null;
  entityType?: string;
  entityId?: string;
  ip?: string | undefined;
  userAgent?: string | undefined;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Never throws: an audit failure must not break the audited operation, but it is logged loudly. */
  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.db.insert(auditLogs).values({
        action: entry.action,
        userId: entry.userId ?? null,
        entityType: entry.entityType ?? null,
        entityId: entry.entityId ?? null,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent?.slice(0, 500) ?? null,
        metadata: entry.metadata ?? {},
      });
    } catch (err) {
      this.logger.error(
        `Failed to write audit log "${entry.action}": ${err instanceof Error ? err.message : err}`,
      );
    }
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
