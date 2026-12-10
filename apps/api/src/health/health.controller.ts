import { Controller, Get, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { Public } from "../auth/decorators.js";
import type { Response } from "express";
import { HealthService } from "./health.service.js";

@ApiTags("health")
@SkipThrottle()
@Public()
@Controller({ path: "health", version: "1" })
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get("live")
  @ApiOperation({ summary: "Liveness probe (process is up; no dependency checks)" })
  live() {
    return { status: "ok" };
  }

  @Get()
  @ApiOperation({ summary: "Readiness probe: PostgreSQL and Redis connectivity" })
  async ready(@Res({ passthrough: true }) res: Response) {
    const report = await this.health.check();
    if (report.status !== "ok") res.status(503);
    return report;
  }
}
