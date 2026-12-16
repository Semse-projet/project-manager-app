import { applyDecorators, Injectable, ServiceUnavailableException, SetMetadata, UseGuards, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { resolveRequestContext } from "../../common/request-context.js";
import { isRestrictedTenant } from "../../common/tenant-capability.js";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";

const PILOT_CHAT_SURFACE = "semse:prometeo-pilot-chat-surface";
type Surface = "local-chat" | "general-model";

export function allowsPilotChat(input: {
  enrolled: boolean;
  restricted: boolean;
  enabledOrgId?: string;
  orgId: string;
  surface?: Surface;
}): boolean {
  if (!input.surface) return false;
  if (!input.enrolled && !input.restricted) return true;
  return input.enrolled && input.restricted
    && input.surface === "local-chat"
    && input.enabledOrgId === input.orgId;
}

@Injectable()
export class PrometeoPilotChatGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const actor = resolveRequestContext(context.switchToHttp().getRequest());
    const surface = this.reflector.get<Surface>(PILOT_CHAT_SURFACE, context.getHandler());
    const unavailable = () => new ServiceUnavailableException({
      code: "pilot_chat_unavailable",
      message: "Prometeo chat is unavailable in this organization.",
    });
    // The enrollment is stored on the organization, not its tenant or the
    // rollout config. An outdated session or inaccessible policy fails closed.
    const org = await this.prisma.org.findFirst({
      where: { id: actor.orgId, tenantId: actor.tenantId },
      select: { prometeoPilotEnrolled: true },
    }).catch(() => { throw unavailable(); });
    if (!org || !allowsPilotChat({
      enrolled: org.prometeoPilotEnrolled,
      restricted: isRestrictedTenant(actor.tenantId),
      enabledOrgId: process.env.SEMSE_PROMETEO_LOCAL_CHAT_ENABLED_ORG_ID,
      orgId: actor.orgId,
      surface,
    })) throw unavailable();
    return true;
  }
}

export function PrometeoPilotChatBoundary(surface: Surface): MethodDecorator {
  return applyDecorators(SetMetadata(PILOT_CHAT_SURFACE, surface), UseGuards(PrometeoPilotChatGuard));
}
