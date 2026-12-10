import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Patch,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthUser } from "@gpi/shared-types";
import {
  collectSchema,
  credentialsSchema,
  importSchema,
  jobsQuerySchema,
  sourceKeySchema,
  upsertSourceSchema,
  idParamSchema,
  adminUsersQuerySchema,
  auditQuerySchema,
  systemEventsQuerySchema,
  updateUserSchema,
  type AdminUsersQuery,
  type AuditQuery,
  type SystemEventsQuery,
  type UpdateUserInput,
  type CollectInput,
  type CredentialsInput,
  type ImportInput,
  type JobsQuery,
  type UpsertSourceInput,
} from "@gpi/validation";
import type { Request } from "express";
import { CurrentUser, RequirePermissions } from "../auth/decorators.js";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import { JobsService } from "./jobs.service.js";
import { SourcesService } from "./sources.service.js";
import { AdminInsightsService } from "./insights.service.js";

const keyParam = new ZodValidationPipe(sourceKeySchema);

@ApiTags("admin")
@Controller({ path: "admin", version: "1" })
export class AdminController {
  constructor(
    private readonly sources: SourcesService,
    private readonly jobs: JobsService,
    private readonly insights: AdminInsightsService,
  ) {}

  @Get("overview")
  @RequirePermissions("system:read")
  @ApiOperation({ summary: "Users, data, jobs and AI usage at a glance" })
  overview() {
    return this.insights.overview();
  }

  @Get("users")
  @RequirePermissions("users:read")
  @ApiOperation({ summary: "Users with roles (paginated, searchable)" })
  users(@Query(new ZodValidationPipe(adminUsersQuerySchema)) q: AdminUsersQuery) {
    return this.insights.users(q);
  }

  @Patch("users/:id")
  @RequirePermissions("users:manage")
  @ApiOperation({
    summary: "Suspend/reactivate a user (revokes sessions) or replace roles (needs roles:manage)",
  })
  @ApiZodBody(updateUserSchema)
  updateUser(
    @Param(new ZodValidationPipe(idParamSchema)) { id }: { id: string },
    @Body(new ZodValidationPipe(updateUserSchema)) body: UpdateUserInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.insights.updateUser(user, id, body, req.ip);
  }

  @Get("roles")
  @RequirePermissions("users:read")
  @ApiOperation({ summary: "Roles with their permissions and member counts" })
  roles() {
    return this.insights.roles();
  }

  @Get("audit-logs")
  @RequirePermissions("audit:read")
  @ApiOperation({ summary: "Audit history, newest first (filter by action prefix or user)" })
  auditLogs(@Query(new ZodValidationPipe(auditQuerySchema)) q: AuditQuery) {
    return this.insights.auditLogs(q);
  }

  @Get("ai-usage")
  @RequirePermissions("ai:manage")
  @ApiOperation({ summary: "AI provider status and token usage over 30 days (no keys)" })
  aiUsage() {
    return this.insights.aiUsage();
  }

  @Get("scoring")
  @RequirePermissions("scoring:manage")
  @ApiOperation({ summary: "Scoring versions with weights and methodology" })
  scoring() {
    return this.insights.scoring();
  }

  @Get("system-events")
  @RequirePermissions("system:read")
  @ApiOperation({ summary: "System log events (paginated, filter by level)" })
  systemEvents(@Query(new ZodValidationPipe(systemEventsQuerySchema)) q: SystemEventsQuery) {
    return this.insights.systemEvents(q);
  }

  @Get("sources")
  @RequirePermissions("sources:read")
  @ApiOperation({
    summary:
      "All connectors with availability warnings, status, credential presence and quota use (never secrets)",
  })
  listSources() {
    return this.sources.list();
  }

  @Post("sources")
  @RequirePermissions("sources:manage")
  @ApiOperation({ summary: "Enable/disable a source or update its non-secret configuration" })
  @ApiZodBody(upsertSourceSchema)
  upsertSource(
    @Body(new ZodValidationPipe(upsertSourceSchema)) body: UpsertSourceInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sources.upsert(body, user.id);
  }

  @Put("sources/:key/credentials")
  @RequirePermissions("sources:manage")
  @ApiOperation({
    summary: "Store (encrypted) credentials. Write-only: values are never returned.",
  })
  @ApiZodBody(credentialsSchema)
  setCredentials(
    @Param(keyParam) { key }: { key: string },
    @Body(new ZodValidationPipe(credentialsSchema)) body: CredentialsInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sources.setCredentials(key, body, user.id);
  }

  @Delete("sources/:key/credentials")
  @HttpCode(204)
  @RequirePermissions("sources:manage")
  @ApiOperation({ summary: "Delete stored credentials and disable the source" })
  async deleteCredentials(
    @Param(keyParam) { key }: { key: string },
    @CurrentUser() user: AuthUser,
  ) {
    await this.sources.deleteCredentials(key, user.id);
  }

  @Post("sources/:key/health-check")
  @HttpCode(200)
  @RequirePermissions("sources:manage")
  @ApiOperation({
    summary: "Run the connector's health check now (may consume a small amount of provider quota)",
  })
  healthCheck(@Param(keyParam) { key }: { key: string }) {
    return this.sources.healthCheck(key);
  }

  @Post("sources/:key/collect")
  @RequirePermissions("jobs:manage")
  @ApiOperation({
    summary: "Queue a collection job (live connectors only). Identical active jobs are rejected.",
  })
  @ApiZodBody(collectSchema)
  collect(
    @Param(keyParam) { key }: { key: string },
    @Body(new ZodValidationPipe(collectSchema)) body: CollectInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sources.collect(key, body, user.id);
  }

  @Post("sources/:key/import")
  @RequirePermissions("jobs:manage")
  @ApiOperation({
    summary:
      "Import a CSV/JSON dataset using the source's import profile. Valid rows are stored; invalid rows are reported.",
  })
  @ApiZodBody(importSchema)
  importDataset(
    @Param(keyParam) { key }: { key: string },
    @Body(new ZodValidationPipe(importSchema)) body: ImportInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.sources.importDataset(key, body, user.id);
  }

  @Get("jobs")
  @RequirePermissions("jobs:read")
  @ApiOperation({ summary: "Collection jobs, newest first (paginated)" })
  async listJobs(@Query(new ZodValidationPipe(jobsQuerySchema)) query: JobsQuery) {
    return this.jobs.list(query);
  }

  @Post("jobs/:id/retry")
  @RequirePermissions("jobs:manage")
  @ApiOperation({ summary: "Re-queue a failed collection job as a new job" })
  retry(
    @Param(new ZodValidationPipe(idParamSchema)) { id }: { id: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.jobs.retry(id, user.id);
  }

  @Get("system-health")
  @RequirePermissions("system:read")
  @ApiOperation({ summary: "Dependency health, queue depths, workers and API quota use" })
  systemHealth(@Req() _req: Request) {
    return this.jobs.systemHealth();
  }
}
