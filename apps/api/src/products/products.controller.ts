import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthUser } from "@gpi/shared-types";
import {
  addKeywordsSchema,
  createProductSchema,
  idParamSchema,
  productCountryQuerySchema,
  productKeywordParamSchema,
  productsQuerySchema,
  runAnalysisSchema,
  trendsQuerySchema,
  updateProductSchema,
  type AddKeywordsInput,
  type CreateProductInput,
  type ProductsQuery,
  type RunAnalysisInput,
  type TrendsQuery,
  type UpdateProductInput,
} from "@gpi/validation";
import { CurrentUser, RequirePermissions } from "../auth/decorators.js";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import { ProductsService } from "./products.service.js";

const idPipe = new ZodValidationPipe(idParamSchema);

@ApiTags("products")
@Controller({ version: "1" })
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get("products")
  @ApiOperation({
    summary: "Products with their latest score (null = not computable from available data)",
  })
  list(@Query(new ZodValidationPipe(productsQuerySchema)) q: ProductsQuery) {
    return this.products.list(q);
  }

  @Get("products/:id")
  @ApiOperation({
    summary: "Product with keywords, score breakdown, trend explanations and forecasts",
  })
  detail(
    @Param(idPipe) { id }: { id: string },
    @Query(new ZodValidationPipe(productCountryQuerySchema)) q: { country?: string },
  ) {
    return this.products.detail(id, q.country);
  }

  @Post("products")
  @RequirePermissions("catalog:manage")
  @ApiOperation({ summary: "Create a product, optionally with keywords" })
  @ApiZodBody(createProductSchema)
  create(
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.create(body, user.id);
  }

  @Patch("products/:id")
  @RequirePermissions("catalog:manage")
  @ApiOperation({ summary: "Update or deactivate a product" })
  @ApiZodBody(updateProductSchema)
  update(
    @Param(idPipe) { id }: { id: string },
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.update(id, body, user.id);
  }

  @Put("products/:id/keywords")
  @RequirePermissions("catalog:manage")
  @ApiOperation({
    summary: "Link keywords to a product (adds; existing links are kept) and queue re-analysis",
  })
  @ApiZodBody(addKeywordsSchema)
  addKeywords(
    @Param(idPipe) { id }: { id: string },
    @Body(new ZodValidationPipe(addKeywordsSchema)) body: AddKeywordsInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.addKeywords(id, body, user.id);
  }

  @Delete("products/:id/keywords/:keywordId")
  @HttpCode(204)
  @RequirePermissions("catalog:manage")
  @ApiOperation({ summary: "Unlink a keyword from a product" })
  async removeKeyword(
    @Param(new ZodValidationPipe(productKeywordParamSchema)) p: { id: string; keywordId: string },
    @CurrentUser() user: AuthUser,
  ) {
    await this.products.removeKeyword(p.id, p.keywordId, user.id);
  }

  @Get("trends")
  @ApiOperation({
    summary: "Latest trend classification per keyword with the statistics behind it",
  })
  trends(@Query(new ZodValidationPipe(trendsQuerySchema)) q: TrendsQuery) {
    return this.products.trends(q);
  }

  @Get("trends/emerging")
  @ApiOperation({ summary: "Keywords whose latest classification is emerging" })
  emerging(@Query(new ZodValidationPipe(trendsQuerySchema)) q: TrendsQuery) {
    return this.products.trends({ ...q, status: "emerging" });
  }

  @Get("trends/:id")
  @ApiOperation({ summary: "One trend classification with its statistics and status history" })
  trend(@Param(idPipe) { id }: { id: string }) {
    return this.products.trendEvent(id);
  }

  @Post("products/search")
  @HttpCode(200)
  @ApiOperation({
    summary: "Same as GET /products with the filters in the body (English or Bengali terms)",
  })
  @ApiZodBody(productsQuerySchema)
  search(@Body(new ZodValidationPipe(productsQuerySchema)) body: ProductsQuery) {
    return this.products.list(body);
  }

  @Post("analysis/run")
  @HttpCode(202)
  @RequirePermissions("scoring:manage")
  @ApiOperation({ summary: "Queue trend detection (and scoring) for a country" })
  @ApiZodBody(runAnalysisSchema)
  run(
    @Body(new ZodValidationPipe(runAnalysisSchema)) body: RunAnalysisInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.runAnalysis(body, user.id);
  }
}
