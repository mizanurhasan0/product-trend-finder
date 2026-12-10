import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthUser } from "@gpi/shared-types";
import {
  analyzeCompetitionSchema,
  analyzePricingSchema,
  idParamSchema,
  nichesQuerySchema,
  paginationQuerySchema,
  profitCalculateSchema,
  type AnalyzeCompetitionInput,
  type AnalyzePricingInput,
  type PaginationQuery,
  type ProfitCalculateInput,
} from "@gpi/validation";
import { CurrentUser } from "../auth/decorators.js";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import { MarketService } from "./market.service.js";

const idPipe = new ZodValidationPipe(idParamSchema);

@ApiTags("market")
@Controller({ version: "1" })
export class MarketController {
  constructor(private readonly market: MarketService) {}

  @Post("competitors/analyze")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Listing, seller, price, review and marketplace-presence comparison for a product (imported listings only; no sales or revenue)",
  })
  @ApiZodBody(analyzeCompetitionSchema)
  competition(
    @Body(new ZodValidationPipe(analyzeCompetitionSchema)) body: AnalyzeCompetitionInput,
  ) {
    return this.market.competition(body);
  }

  @Post("pricing/analyze")
  @HttpCode(200)
  @ApiOperation({
    summary: "Observed listing price distribution, history and where a target price sits",
  })
  @ApiZodBody(analyzePricingSchema)
  pricing(@Body(new ZodValidationPipe(analyzePricingSchema)) body: AnalyzePricingInput) {
    return this.market.pricing(body);
  }

  @Get("niches")
  @ApiOperation({
    summary: "Categories with product counts and average scores over scored products",
  })
  niches(@Query(new ZodValidationPipe(nichesQuerySchema)) q: { country?: string }) {
    return this.market.niches(q.country);
  }

  @Get("niches/:id")
  @ApiOperation({ summary: "One niche (category) with its products and scores" })
  niche(
    @Param(idPipe) { id }: { id: string },
    @Query(new ZodValidationPipe(nichesQuerySchema)) q: { country?: string },
  ) {
    return this.market.niche(id, q.country);
  }

  @Post("profit/calculate")
  @HttpCode(200)
  @ApiOperation({
    summary: "Per-unit profit, margin and break-even; optionally saved to your history",
  })
  @ApiZodBody(profitCalculateSchema)
  profit(
    @Body(new ZodValidationPipe(profitCalculateSchema)) body: ProfitCalculateInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.market.calculateProfit(user.id, body);
  }

  @Get("profit/history")
  @ApiOperation({ summary: "Your saved profit calculations" })
  profitHistory(
    @Query(new ZodValidationPipe(paginationQuerySchema)) q: PaginationQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.market.profitHistory(user.id, q);
  }

  @Delete("profit/:id")
  @HttpCode(204)
  async deleteProfit(@Param(idPipe) { id }: { id: string }, @CurrentUser() user: AuthUser) {
    await this.market.deleteProfit(user.id, id);
  }
}
