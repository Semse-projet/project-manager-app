import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Req } from "@nestjs/common";
import { ApiBody, ApiOperation } from "@nestjs/swagger";
import { RateLimitTier } from "../../common/rate-limit-tiers.js";
import {
  authPasswordChangeSchema,
  authPasswordResetConfirmSchema,
  authPasswordResetRequestSchema,
  authRefreshBodySchema,
  authRegisterBodySchema,
  authTokenBodySchema
} from "@semse/schemas";
import { ok } from "../../common/api-response.js";
import { expectedBootstrapToken, hasValidBootstrapToken } from "../../common/bootstrap-token.js";
import { AuthenticatedAccess } from "../../common/permissions.decorator.js";
import { Public } from "../../common/public.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { parseWithSchema } from "../../common/zod-validation.js";
import { AuthService } from "./auth.service.js";
import { TenantCapability } from "../../common/tenant-capability.decorator.js";

type AuthenticatedRequest = {
  headers?: Record<string, unknown>;
  authContext?: {
    userId: string;
    tenantId: string;
    orgId: string;
    roles: string[];
    sessionId?: string;
  };
};

function requireBootstrapToken(headers: Record<string, unknown> | undefined): void {
  if (!expectedBootstrapToken()) {
    if (process.env.NODE_ENV === "production") {
      // Fail closed, not open: an unset token used to mean "mint a session
      // for any userId/tenantId/orgId/roles the caller asks for" in prod.
      throw new ForbiddenException("Server misconfiguration: bootstrap token is not set");
    }
    return;
  }

  if (!hasValidBootstrapToken(headers)) {
    throw new ForbiddenException("Bootstrap token required");
  }
}

@Controller("v1/auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @TenantCapability("auth.self")
  @Get("me")
  @AuthenticatedAccess("Authenticated users may read their own auth session context.")
  me(@Req() req: { headers?: Record<string, unknown> }) {
    const actor = resolveRequestContext(req);

    return ok(resolveRequestId(req.headers ?? {}), {
      userId: actor.userId,
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      roles: actor.roles
    });
  }

  @Post("token")
  @Public()
  @RateLimitTier("auth", { limit: 5 })
  async issueToken(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: unknown
  ) {
    requireBootstrapToken(req.headers);
    const parsed = parseWithSchema(authTokenBodySchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.issueSession({
      userId: parsed.userId,
      tenantId: parsed.tenantId,
      orgId: parsed.orgId,
      roles: parsed.roles ?? [],
      ttlSeconds: parsed.ttlSeconds,
      requestId
    });
    return ok(requestId, data);
  }

  @Post("refresh")
  @Public()
  @RateLimitTier("auth", { limit: 10 })
  async refresh(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const parsed = parseWithSchema(authRefreshBodySchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.refreshSession({
      refreshToken: parsed.refreshToken,
      requestId
    });
    return ok(requestId, data);
  }

  @Post("register")
  @Public()
  @ApiOperation({ security: [] })
  @ApiBody({
    required: true,
    schema: {
      type: "object",
      required: ["email", "password", "name"],
      properties: {
        email: { type: "string", format: "email" },
        password: { type: "string", format: "password", minLength: 15, maxLength: 128, writeOnly: true },
        name: {
          type: "string",
          pattern: "^\\s*\\S(?:[\\s\\S]{0,78}\\S)?\\s*$",
          description: "Leading and trailing whitespace is trimmed; the trimmed name must contain 1 to 80 characters."
        },
        role: { type: "string", enum: ["CLIENT", "PRO"], default: "CLIENT" }
      }
    }
  })
  @RateLimitTier("auth", { limit: 3 })
  async register(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: unknown
  ) {
    const parsed = parseWithSchema(authRegisterBodySchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.register({
      email: parsed.email,
      password: parsed.password,
      name: parsed.name,
      role: parsed.role ?? "CLIENT",
      requestId,
    });
    return ok(requestId, data);
  }

  @Post("login")
  @Public()
  @RateLimitTier("auth", { limit: 5 })
  async login(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: unknown
  ) {
    // validate body
    const parsed = body as { email?: string; password?: string };
    if (!parsed.email || !parsed.password) {
      throw new BadRequestException("email and password are required");
    }
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.loginWithPassword({
      email: parsed.email,
      password: parsed.password,
      requestId,
    });
    return ok(requestId, data);
  }

  @TenantCapability("auth.self")
  @Post("logout")
  @AuthenticatedAccess("Authenticated users may terminate their own session.")
  async logout(@Req() req: AuthenticatedRequest) {
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.logout({
      ...actor,
      requestId
    });
    return ok(requestId, data);
  }

  @TenantCapability("auth.self")
  @Post("password-change")
  @AuthenticatedAccess("Authenticated users may change only their own password.")
  @RateLimitTier("auth", { limit: 5 })
  async changePassword(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = parseWithSchema(authPasswordChangeSchema, body);
    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.changePassword({
      ...actor,
      currentPassword: parsed.currentPassword,
      newPassword: parsed.newPassword,
      requestId
    });
    return ok(requestId, data);
  }

  @Post("password-reset/request")
  @Public()
  @RateLimitTier("auth", { limit: 5 })
  async requestPasswordReset(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const parsed = parseWithSchema(authPasswordResetRequestSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.requestPasswordReset({
      email: parsed.email,
      requestId
    });
    return ok(requestId, data);
  }

  @Post("password-reset/confirm")
  @Public()
  @RateLimitTier("auth", { limit: 5 })
  async confirmPasswordReset(@Req() req: { headers?: Record<string, unknown> }, @Body() body: unknown) {
    const parsed = parseWithSchema(authPasswordResetConfirmSchema, body);
    const requestId = resolveRequestId(req.headers ?? {});
    const data = await this.authService.confirmPasswordReset({
      token: parsed.token,
      newPassword: parsed.newPassword,
      requestId
    });
    return ok(requestId, data);
  }
}
