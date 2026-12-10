import { Body, Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthUser } from "@gpi/shared-types";
import {
  idParamSchema,
  researchMarketSchema,
  researchProductSchema,
  type ResearchMarketInput,
  type ResearchProductInput,
} from "@gpi/validation";
import { CurrentUser } from "../auth/decorators.js";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import { AiService } from "./ai.service.js";

/** Research tasks run as background report jobs; these routes are the spec's names for them. */
@ApiTags("research")
@Controller({ path: "research", version: "1" })
export class ResearchController {
  constructor(private readonly ai: AiService) {}

  @Post("product")
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Queue product research (an AI report grounded in stored evidence)" })
  @ApiZodBody(researchProductSchema)
  product(
    @Body(new ZodValidationPipe(researchProductSchema)) body: ResearchProductInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ai.createReport(user, { kind: "product", ...body });
  }

  @Post("market")
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Queue market research for a country" })
  @ApiZodBody(researchMarketSchema)
  market(
    @Body(new ZodValidationPipe(researchMarketSchema)) body: ResearchMarketInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ai.createReport(user, { kind: "market", ...body });
  }

  @Get(":id")
  @ApiOperation({ summary: "Research result (same as GET /ai/reports/:id)" })
  get(
    @Param(new ZodValidationPipe(idParamSchema)) { id }: { id: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.ai.report(user.id, id);
  }
}
