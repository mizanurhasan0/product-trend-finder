import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthUser } from "@gpi/shared-types";
import {
  createCategorySchema,
  idParamSchema,
  updateCategorySchema,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from "@gpi/validation";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import { CurrentUser, Public, RequirePermissions } from "../auth/decorators.js";
import { CategoriesService } from "./categories.service.js";

@ApiTags("categories")
@Controller({ path: "categories", version: "1" })
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary:
      "Category tree (English and Bengali names). Admins may pass ?all=true for inactive ones.",
  })
  tree(@Query("all") all: string | undefined, @CurrentUser() user?: AuthUser) {
    return this.categories.tree(all === "true" && !!user?.permissions.includes("catalog:manage"));
  }

  @Post()
  @RequirePermissions("catalog:manage")
  @ApiOperation({ summary: "Create a category" })
  @ApiZodBody(createCategorySchema)
  create(@Body(new ZodValidationPipe(createCategorySchema)) body: CreateCategoryInput) {
    return this.categories.create(body);
  }

  @Patch(":id")
  @RequirePermissions("catalog:manage")
  @ApiOperation({ summary: "Update, move or deactivate a category" })
  @ApiZodBody(updateCategorySchema)
  update(
    @Param(new ZodValidationPipe(idParamSchema)) { id }: { id: string },
    @Body(new ZodValidationPipe(updateCategorySchema)) body: UpdateCategoryInput,
  ) {
    return this.categories.update(id, body);
  }
}
