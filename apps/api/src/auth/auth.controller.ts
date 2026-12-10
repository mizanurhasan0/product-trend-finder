import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthUser } from "@gpi/shared-types";
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  type LoginInput,
  type RefreshInput,
  type RegisterInput,
} from "@gpi/validation";
import type { Request, Response } from "express";
import { ApiZodBody, ZodValidationPipe } from "../common/zod.js";
import type { Env } from "../config/env.js";
import type { ClientMeta, TokenPair } from "./auth.types.js";
import { AuthService } from "./auth.service.js";
import { clearAuthCookies, REFRESH_COOKIE, setAuthCookies, type CookieConfig } from "./cookies.js";
import { CurrentUser, Public } from "./decorators.js";
import { TokenService } from "./token.service.js";

// Credential endpoints: 10/min per client by default (AUTH_RATE_LIMIT_MAX overrides, read lazily).
const STRICT = {
  default: { limit: () => Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10), ttl: 60_000 },
};

@ApiTags("auth")
@Controller({ path: "auth", version: "1" })
export class AuthController {
  private readonly cookieCfg: CookieConfig;

  constructor(
    private readonly auth: AuthService,
    tokens: TokenService,
    config: ConfigService<Env, true>,
  ) {
    this.cookieCfg = {
      secure: config.get("COOKIE_SECURE", { infer: true }),
      domain: config.get("COOKIE_DOMAIN", { infer: true }),
      refreshTtlMs: tokens.refreshTtl,
    };
  }

  private meta(req: Request): ClientMeta {
    return { ip: req.ip, userAgent: req.headers["user-agent"] };
  }

  private respond(res: Response, user: AuthUser, tokens: TokenPair) {
    setAuthCookies(res, tokens, this.cookieCfg);
    return { user, ...tokens };
  }

  @Public()
  @Throttle(STRICT)
  @Post("register")
  @ApiOperation({ summary: "Create an account (role: user). Sets httpOnly auth cookies." })
  @ApiZodBody(registerSchema)
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, tokens } = await this.auth.register(body, this.meta(req));
    res.status(201);
    return this.respond(res, user, tokens);
  }

  @Public()
  @Throttle(STRICT)
  @Post("login")
  @HttpCode(200)
  @ApiOperation({ summary: "Log in with email and password" })
  @ApiZodBody(loginSchema)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, tokens } = await this.auth.login(body, this.meta(req));
    return this.respond(res, user, tokens);
  }

  @Public()
  @Throttle(STRICT)
  @Post("refresh")
  @HttpCode(200)
  @ApiOperation({
    summary: "Rotate the refresh token (cookie or body) and issue a new access token",
  })
  @ApiZodBody(refreshSchema)
  async refresh(
    @Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, string> | undefined;
    const presented = body.refreshToken ?? cookies?.[REFRESH_COOKIE];
    if (!presented) throw new UnauthorizedException("Refresh token required");
    try {
      const { user, tokens } = await this.auth.refresh(presented, this.meta(req));
      return this.respond(res, user, tokens);
    } catch (err) {
      clearAuthCookies(res, this.cookieCfg);
      throw err;
    }
  }

  @Public()
  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ summary: "Revoke the current session and clear cookies (idempotent)" })
  @ApiZodBody(refreshSchema)
  async logout(
    @Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, string> | undefined;
    await this.auth.logout(body.refreshToken ?? cookies?.[REFRESH_COOKIE], this.meta(req));
    clearAuthCookies(res, this.cookieCfg);
  }

  @Public()
  @Throttle(STRICT)
  @Post("forgot-password")
  @HttpCode(202)
  @ApiOperation({
    summary: "Request a password reset. Always answers the same, whether or not the email exists.",
  })
  @ApiZodBody(forgotPasswordSchema)
  async forgot(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) body: { email: string },
    @Req() req: Request,
  ) {
    await this.auth.requestPasswordReset(body.email, this.meta(req));
    return { message: "If an account exists for that email, a reset link has been sent." };
  }

  @Public()
  @Throttle(STRICT)
  @Post("reset-password")
  @HttpCode(200)
  @ApiOperation({ summary: "Set a new password using a reset token; signs out all sessions" })
  @ApiZodBody(resetPasswordSchema)
  async reset(
    @Body(new ZodValidationPipe(resetPasswordSchema)) body: { token: string; password: string },
    @Req() req: Request,
  ) {
    await this.auth.resetPassword(body.token, body.password, this.meta(req));
    return { message: "Password updated. Please log in again." };
  }

  @Get("me")
  @ApiOperation({ summary: "Current user, roles and permissions" })
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
