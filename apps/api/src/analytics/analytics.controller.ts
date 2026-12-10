import { Controller, Get, Param, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  dashboardQuerySchema,
  idParamSchema,
  keywordIdParamSchema,
  productCountryQuerySchema,
  seriesQuerySchema,
} from "@gpi/validation";
import { ZodValidationPipe } from "../common/zod.js";
import { AnalyticsService } from "./analytics.service.js";

@ApiTags("analytics")
@Controller({ version: "1" })
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get("meta/data-status")
  @ApiOperation({ summary: "Whether synthetic demo data is present (the web app shows a banner)" })
  dataStatus() {
    return this.analytics.dataStatus();
  }

  @Get("dashboard/overview")
  @ApiOperation({ summary: "Alias of /dashboard/summary" })
  overview(@Query(new ZodValidationPipe(dashboardQuerySchema)) q: { country?: string }) {
    return this.analytics.summary(q.country);
  }

  @Get("dashboard/summary")
  @ApiOperation({
    summary:
      "Dashboard aggregates: product/score counts, trend distribution, spotlight, top opportunities, data coverage",
  })
  summary(@Query(new ZodValidationPipe(dashboardQuerySchema)) q: { country?: string }) {
    return this.analytics.summary(q.country);
  }

  @Get("keywords/:keywordId/series")
  @ApiOperation({
    summary: "Observation series for a keyword with its latest trend classification and forecast",
  })
  series(
    @Param(new ZodValidationPipe(keywordIdParamSchema)) p: { keywordId: string },
    @Query(new ZodValidationPipe(seriesQuerySchema)) q: { country?: string; metric: string },
  ) {
    return this.analytics.keywordSeries(p.keywordId, q.country, q.metric);
  }

  @Get("products/:id/market")
  @ApiOperation({
    summary:
      "Marketplace snapshot analytics: listing/seller counts, price distribution, price history",
  })
  market(
    @Param(new ZodValidationPipe(idParamSchema)) p: { id: string },
    @Query(new ZodValidationPipe(productCountryQuerySchema)) q: { country?: string },
  ) {
    return this.analytics.productMarket(p.id, q.country);
  }
}
