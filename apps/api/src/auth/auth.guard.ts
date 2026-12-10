import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { IS_PUBLIC, PERMISSIONS_KEY, ROLES_KEY } from "./decorators.js";
import { ACCESS_COOKIE } from "./cookies.js";
import type { AuthenticatedRequest } from "./auth.types.js";
import { TokenService } from "./token.service.js";

/** Authenticates every request unless the route is @Public(). Accepts a Bearer token or the access cookie. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractToken(req);

    if (!token) {
      if (isPublic) return true;
      throw new UnauthorizedException("Authentication required");
    }
    const user = await this.tokens.verifyAccess(token);
    if (!user) {
      if (isPublic) return true;
      throw new UnauthorizedException("Invalid or expired token");
    }
    req.user = user;
    return true;
  }

  private extractToken(req: AuthenticatedRequest): string | undefined {
    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) return header.slice(7);
    const cookies = req.cookies as Record<string, string> | undefined;
    return cookies?.[ACCESS_COOKIE];
  }
}

/** Enforces @Roles / @RequirePermissions. Runs after JwtAuthGuard. */
@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const perms = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!roles?.length && !perms?.length) return true;

    const user = ctx.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw new UnauthorizedException("Authentication required");
    if (roles?.length && !roles.some((r) => user.roles.includes(r)))
      throw new ForbiddenException("Insufficient role");
    if (perms?.length && !perms.every((p) => user.permissions.includes(p)))
      throw new ForbiddenException("Insufficient permissions");
    return true;
  }
}
