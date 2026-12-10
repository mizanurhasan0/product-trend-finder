import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module.js";
import { HealthModule } from "../health/health.module.js";
import { AdminInsightsService } from "./insights.service.js";
import { AdminController } from "./admin.controller.js";
import { JobsService } from "./jobs.service.js";
import { SourcesService } from "./sources.service.js";

@Module({
  imports: [HealthModule, AiModule],
  controllers: [AdminController],
  providers: [SourcesService, JobsService, AdminInsightsService],
})
export class AdminModule {}
