import { Body, Controller, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthUser } from "@gpi/shared-types";
import {
  createCountrySchema,
  idParamSchema,
  updateCountrySchema,
  type CreateCountryInput,
  type UpdateCountryInput,
} from "@gpi/validation";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import { CurrentUser, Public, RequirePermissions } from "../auth/decorators.js";
import { CountriesService } from "./countries.service.js";

@ApiTags("countries")
@Controller({ path: "countries", version: "1" })
export class CountriesController {
  constructor(private readonly countries: CountriesService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: "Enabled countries (admins may pass ?all=true to include disabled ones)",
  })
  list(@Query("all") all: string | undefined, @CurrentUser() user?: AuthUser) {
    const wantsAll = all === "true" && !!user?.permissions.includes("countries:manage");
    return this.countries.list(wantsAll);
  }

  @Post()
  @RequirePermissions("countries:manage")
  @ApiOperation({ summary: "Add a country (market)" })
  @ApiZodBody(createCountrySchema)
  create(@Body(new ZodValidationPipe(createCountrySchema)) body: CreateCountryInput) {
    return this.countries.create(body);
  }

  @Patch(":id")
  @RequirePermissions("countries:manage")
  @ApiOperation({ summary: "Update or enable/disable a country" })
  @ApiZodBody(updateCountrySchema)
  update(
    @Param(new ZodValidationPipe(idParamSchema)) { id }: { id: string },
    @Body(new ZodValidationPipe(updateCountrySchema)) body: UpdateCountryInput,
  ) {
    return this.countries.update(id, body);
  }
}
