import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthUser } from "@gpi/shared-types";
import {
  createAlertSchema,
  idParamSchema,
  notificationsQuerySchema,
  paginationQuerySchema,
  savedProductSchema,
  updateAlertSchema,
  updateSavedProductSchema,
  type CreateAlertInput,
  type NotificationsQuery,
  type PaginationQuery,
  type SavedProductInput,
  type UpdateAlertInput,
} from "@gpi/validation";
import { CurrentUser } from "../auth/decorators.js";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import { MeService } from "./me.service.js";

const idPipe = new ZodValidationPipe(idParamSchema);
const pagePipe = new ZodValidationPipe(paginationQuerySchema);

@ApiTags("saved products, alerts, notifications")
@Controller({ version: "1" })
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get("saved-products")
  @ApiOperation({ summary: "Your saved products with their latest score" })
  saved(@Query(pagePipe) q: PaginationQuery, @CurrentUser() u: AuthUser) {
    return this.me.saved(u.id, q);
  }

  @Get("saved-products/ids")
  @ApiOperation({ summary: "Ids of your saved products (for save toggles)" })
  savedIds(@CurrentUser() u: AuthUser) {
    return this.me.savedIds(u.id);
  }

  @Post("saved-products")
  @ApiZodBody(savedProductSchema)
  save(
    @Body(new ZodValidationPipe(savedProductSchema)) body: SavedProductInput,
    @CurrentUser() u: AuthUser,
  ) {
    return this.me.save(u.id, body);
  }

  @Patch("saved-products/:id")
  @ApiZodBody(updateSavedProductSchema)
  updateSaved(
    @Param(idPipe) { id }: { id: string },
    @Body(new ZodValidationPipe(updateSavedProductSchema)) body: { note: string | null },
    @CurrentUser() u: AuthUser,
  ) {
    return this.me.updateSaved(u.id, id, body.note);
  }

  @Delete("saved-products/:id")
  @HttpCode(204)
  @ApiOperation({ summary: "Remove a product (by product id) from your saved list" })
  async unsave(@Param(idPipe) { id }: { id: string }, @CurrentUser() u: AuthUser) {
    await this.me.unsave(u.id, id);
  }

  @Get("alerts")
  @ApiOperation({ summary: "Your alerts with their last evaluated state" })
  alerts(@CurrentUser() u: AuthUser) {
    return this.me.alerts(u.id);
  }

  @Post("alerts")
  @ApiOperation({ summary: "Create a trend, score or price alert (in-app notifications)" })
  @ApiZodBody(createAlertSchema)
  createAlert(
    @Body(new ZodValidationPipe(createAlertSchema)) body: CreateAlertInput,
    @CurrentUser() u: AuthUser,
  ) {
    return this.me.createAlert(u, body);
  }

  @Patch("alerts/:id")
  @ApiZodBody(updateAlertSchema)
  updateAlert(
    @Param(idPipe) { id }: { id: string },
    @Body(new ZodValidationPipe(updateAlertSchema)) body: UpdateAlertInput,
    @CurrentUser() u: AuthUser,
  ) {
    return this.me.updateAlert(u.id, id, body);
  }

  @Delete("alerts/:id")
  @HttpCode(204)
  async deleteAlert(@Param(idPipe) { id }: { id: string }, @CurrentUser() u: AuthUser) {
    await this.me.deleteAlert(u.id, id);
  }

  @Get("notifications")
  @ApiOperation({ summary: "Your notifications, newest first, with the unread count" })
  notifications(
    @Query(new ZodValidationPipe(notificationsQuerySchema)) q: NotificationsQuery,
    @CurrentUser() u: AuthUser,
  ) {
    return this.me.notifications(u.id, q);
  }

  @Post("notifications/read-all")
  @HttpCode(200)
  readAll(@CurrentUser() u: AuthUser) {
    return this.me.markAllRead(u.id);
  }

  @Post("notifications/:id/read")
  @HttpCode(204)
  async read(@Param(idPipe) { id }: { id: string }, @CurrentUser() u: AuthUser) {
    await this.me.markRead(u.id, id);
  }
}
