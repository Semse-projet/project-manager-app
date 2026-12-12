import { Injectable, Logger, Optional } from "@nestjs/common";
import type { PrometeoProposedAction } from "@semse/schemas";
import { hasPermission } from "../../../common/rbac.js";
import type { RequestContext } from "../../../common/request-context.js";
import { AuditService } from "../../../infrastructure/audit/audit.service.js";
import { CHAT_ACTIONS_VOCABULARY_VERSION, classifyChatAction } from "./intent.js";
import { classifyInlineAction } from "./inline-actions.js";
import { resolveChatRoute, resolveJobCreationRoute } from "./route-catalog.js";

/** `off` (por defecto): sin acciones. `shadow`: calcula y audita lo que HABRÍA propuesto, sin cambiar la respuesta. `live`: las añade. */
export type ChatActionsMode = "off" | "shadow" | "live";

export function resolveChatActionsMode(env: Record<string, string | undefined> = process.env): ChatActionsMode {
  const raw = env.SEMSE_CHAT_ACTIONS_MODE?.trim().toLowerCase();
  return raw === "shadow" || raw === "live" ? raw : "off";
}

type Proposal = { action: PrometeoProposedAction; audit: Record<string, unknown> } | { suppressed: string; audit: Record<string, unknown> } | null;

/**
 * Prometeo actúa desde el chat (spec `prometeo.chat-actions`). Decide, con el clasificador cerrado, si el mensaje merece
 * proponer una acción y la devuelve en la forma existente de `proposedActions`. NO ejecuta nada y NO tiene efectos
 * secundarios más allá de la auditoría: crear el trabajo ocurre solo cuando el usuario pulsa el botón y confirma el
 * borrador por el flujo ya existente (`publish-job` → `confirm-draft`); navegar ocurre solo con el clic.
 *
 * La auditoría NUNCA incluye el texto del mensaje.
 */
@Injectable()
export class ChatActionsService {
  private readonly logger = new Logger(ChatActionsService.name);

  constructor(@Optional() private readonly auditService?: AuditService) {}

  async propose(input: {
    actor: RequestContext;
    message: string;
    requestId: string;
    mode?: ChatActionsMode;
  }): Promise<PrometeoProposedAction[]> {
    const mode = input.mode ?? resolveChatActionsMode();
    if (mode === "off") return [];

    const proposal = this.evaluate(input.actor, input.message);
    if (!proposal) return [];

    const event = "suppressed" in proposal ? "suppressed" : mode === "shadow" ? "shadow" : "proposed";
    await this.audit(input.actor, input.requestId, `prometeo.chat_action.${event}`, {
      mode,
      vocabularyVersion: CHAT_ACTIONS_VOCABULARY_VERSION,
      ...proposal.audit,
      ...("suppressed" in proposal ? { reason: proposal.suppressed } : {}),
    });

    if ("suppressed" in proposal || mode === "shadow") return [];
    return [proposal.action];
  }

  /**
   * Botones dentro de la respuesta. La navegación no pide permiso extra.
   * Aprobar, enviar y proponer un pago no se ejecutan aquí: exigen el permiso
   * del actor y una confirmación en el cliente antes de invocar el Tool Registry.
   * No depende de SEMSE_CHAT_ACTIONS_MODE. Crear un trabajo sigue en `propose`.
   */
  async proposeInline(input: {
    actor: RequestContext;
    message: string;
    requestId: string;
    projectId?: string | null;
  }): Promise<PrometeoProposedAction[]> {
    const intent = classifyInlineAction(input.message);
    if (!intent) return [];
    const es = !intent.english;
    const projectId = input.projectId ?? null;

    if (intent.kind === "open_evidence" || intent.kind === "upload_evidence") {
      const route = resolveChatRoute("evidence", input.actor.roles);
      if (!route) return [];
      return [inlineAction({
        id: `chat-${intent.kind}`,
        tool: "navigate",
        label: intent.kind === "upload_evidence" ? (es ? "Subir evidencia" : "Upload evidence") : (es ? "Abrir evidencias" : "Open evidence"),
        approvalPolicy: "none",
        requiresApproval: false,
        riskLevel: "low",
        input: { route: route.path, ...(projectId ? { jobId: projectId } : {}), purpose: intent.kind },
      })];
    }

    if (intent.kind === "approve_milestone") {
      if (!hasPermission(input.actor.roles, "milestones:approve")) return [];
      return [inlineAction({
        id: "chat-approve_milestone",
        tool: "approve_milestone",
        label: es ? "Aprobar hito" : "Approve milestone",
        description: es ? "Pide confirmación y luego pasa por el registro de herramientas. No libera dinero." : "Asks for confirmation, then goes through the tool registry. It does not release money.",
        approvalPolicy: "confirm",
        requiresApproval: true,
        riskLevel: "medium",
        input: {
          registryNamespace: "milestones",
          registryTool: "approve",
          ...(intent.milestoneId ? { milestoneId: intent.milestoneId } : {}),
          confirmText: es ? "¿Confirmas aprobar este hito? No se libera dinero." : "Confirm approving this milestone? No money is released.",
        },
      })];
    }

    if (intent.kind === "send_client_message") {
      if (!hasPermission(input.actor.roles, "communications:write")) return [];
      return [inlineAction({
        id: "chat-send_client_message",
        tool: "send_client_message",
        label: es ? "Enviar mensaje al cliente" : "Send message to the client",
        description: es ? "No se envía hasta que lo confirmes." : "It is not sent until you confirm.",
        approvalPolicy: "confirm",
        requiresApproval: true,
        riskLevel: "medium",
        input: {
          registryNamespace: "communications",
          registryTool: "send_client_message",
          ...(intent.body ? { body: intent.body } : {}),
          ...(projectId ? { projectId } : {}),
          confirmText: es ? "¿Confirmas enviar este mensaje al cliente?" : "Confirm sending this message to the client?",
        },
      })];
    }

    if (!hasPermission(input.actor.roles, "finance:write")) return [];
    return [inlineAction({
      id: "chat-propose_release",
      tool: "propose_release",
      label: es ? "Proponer liberación" : "Propose release",
      description: es ? "No mueve dinero. Un admin tiene que aprobarlo después." : "It does not move money. An admin still has to approve it.",
      approvalPolicy: "human_required",
      requiresApproval: true,
      riskLevel: "critical",
      input: {
        registryNamespace: "payments",
        registryTool: "propose_release",
        ...(intent.milestoneId ? { milestoneId: intent.milestoneId } : {}),
        confirmText: es
          ? "¿Confirmas proponer la liberación? No se mueve dinero hasta que un admin lo apruebe."
          : "Confirm proposing the release? No money moves until an admin approves it.",
      },
    })];
  }

  private evaluate(actor: RequestContext, message: string): Proposal {
    const intent = classifyChatAction(message);

    if (intent.kind === "create_job") {
      const audit = { kind: "create_job_draft", confidence: intent.confidence };
      if (!hasPermission(actor.roles, "jobs:create")) return { suppressed: "missing_permission_jobs_create", audit };
      const route = resolveJobCreationRoute(actor.roles);
      return {
        audit,
        action: {
          id: "chat-create_job_draft",
          namespace: "chat",
          tool: "create_job_draft",
          label: "Crear el trabajo",
          description: "Empieza un borrador del trabajo. No se publica nada hasta que lo confirmes.",
          riskLevel: "low",
          approvalPolicy: "confirm",
          requiresApproval: true,
          status: "proposed",
          input: route ? { route } : {},
          reason: "chat_action",
        },
      };
    }

    if (intent.kind === "navigate" && intent.routeId) {
      const audit = { kind: "navigate", routeId: intent.routeId, confidence: intent.confidence };
      const route = resolveChatRoute(intent.routeId, actor.roles);
      if (!route) return { suppressed: "route_not_available_for_role", audit };
      return {
        audit: { ...audit, path: route.path },
        action: {
          id: `chat-navigate-${route.id}`,
          namespace: "chat",
          tool: "navigate",
          label: `Ir a ${route.label}`,
          riskLevel: "low",
          approvalPolicy: "none",
          requiresApproval: false,
          status: "proposed",
          input: { route: route.path },
          reason: "chat_action",
        },
      };
    }

    return null;
  }

  private async audit(actor: RequestContext, requestId: string, action: string, detail: Record<string, unknown>): Promise<void> {
    if (!this.auditService) return;
    try {
      await this.auditService.append({
        id: `aud_chat_action_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
        tenantId: actor.tenantId,
        orgId: actor.orgId,
        actorUserId: actor.userId,
        action,
        entityType: "ChatAction",
        entityId: requestId,
        requestId,
        timestamp: new Date().toISOString(),
        afterJson: detail,
      });
    } catch (error) {
      // La auditoría de una propuesta no es una compuerta: un fallo no debe romper el chat.
      this.logger.warn(`Audit failed for ${action}: ${String(error)}`);
    }
  }
}

function inlineAction(input: {
  id: string;
  tool: string;
  label: string;
  description?: string;
  approvalPolicy: "none" | "confirm" | "human_required";
  requiresApproval: boolean;
  riskLevel: "low" | "medium" | "critical";
  input: Record<string, unknown>;
}): PrometeoProposedAction {
  return {
    id: input.id,
    namespace: "chat",
    tool: input.tool,
    label: input.label,
    description: input.description,
    riskLevel: input.riskLevel,
    approvalPolicy: input.approvalPolicy,
    requiresApproval: input.requiresApproval,
    status: "proposed",
    input: input.input,
    reason: "inline_action",
  };
}
