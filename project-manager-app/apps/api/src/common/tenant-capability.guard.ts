import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, Optional } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuditService } from "../infrastructure/audit/audit.service.js";
import { IS_PUBLIC_KEY } from "./public.decorator.js";
import { resolveRequestContext } from "./request-context.js";
import { resolveRequestId } from "./request-id.js";
import { TENANT_CAPABILITY_KEY } from "./tenant-capability.decorator.js";
import {
  evaluateTenantCapability,
  TENANT_CAPABILITY_DENIED_ACTION,
  TENANT_CAPABILITY_DENY_POLICY
} from "./tenant-capability.js";

/**
 * Guard global que corre DESPUÉS de RbacGuard (T-02). Solo puede denegar.
 * Con SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS vacía no cambia nada.
 */
@Injectable()
export class TenantCapabilityGuard implements CanActivate {
  private readonly logger = new Logger(TenantCapabilityGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly audit?: AuditService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const actor = resolveRequestContext(request);
    const capability = this.reflector.getAllAndOverride<string>(TENANT_CAPABILITY_KEY, targets);
    const decision = evaluateTenantCapability({ tenantIds: [actor.tenantId], capability });
    if (decision.allowed) {
      return true;
    }

    const route = `${String(request?.method ?? "")} ${String(request?.routeOptions?.url ?? request?.url ?? "")}`.trim();
    await this.recordDenial({
      tenantId: decision.restrictedTenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      capability: capability ?? null,
      route,
      requestId: resolveRequestId(request?.headers ?? {})
    });

    throw new ForbiddenException({
      message: "Capability not enabled for this tenant",
      policy: TENANT_CAPABILITY_DENY_POLICY
    });
  }

  private async recordDenial(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    capability: string | null;
    route: string;
    requestId: string;
  }): Promise<void> {
    if (!this.audit) {
      this.logger.warn(`tenant capability denied without audit sink: ${input.route}`);
      return;
    }
    try {
      await this.audit.append({
        tenantId: input.tenantId,
        orgId: input.orgId,
        actorUserId: input.userId,
        action: TENANT_CAPABILITY_DENIED_ACTION,
        entityType: "route",
        entityId: input.route.slice(0, 190),
        requestId: input.requestId,
        timestamp: new Date().toISOString(),
        afterJson: {
          surface: "http",
          capability: input.capability,
          roles: input.roles
        }
      });
    } catch (error) {
      // La denegación se mantiene aunque falle la auditoría; el fallo queda en logs.
      this.logger.error(`tenant capability denial audit failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
