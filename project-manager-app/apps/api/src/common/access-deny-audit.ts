import crypto from "node:crypto";
import { ForbiddenException } from "@nestjs/common";
import { resolveRequestContext } from "./request-context.js";

/**
 * T-04 — auditoría de accesos denegados (403).
 * Spec: docs/specs/platform/access-deny-audit.spec.md (APPROVED 2026-12-11 13:14 UTC,
 * D-01 siempre activa, D-02 sin 404, D-03 antirrebote, D-04 orgId solo con membresía).
 *
 * Nunca guarda cuerpo, cabeceras, token ni query string: la ruta va como plantilla.
 * Si la escritura falla, el 403 no cambia (el filtro no espera ni propaga el error).
 */
export const ACCESS_DENIED_ACTION = "platform.access.denied";
export const DENY_DEDUPE_MS = 60_000;
export const DENY_GLOBAL_CAP_PER_MINUTE = 600;
/** Política de T-02: ya se audita como platform.capability.denied (AC-08). */
const TENANT_CAPABILITY_POLICY = "tenant_capability_deny";

const DENY_LAYER = Symbol.for("semse.denyLayer");

export type DenyLayer = "rbac" | "service";

/** Marca una excepción como lanzada por RbacGuard sin cambiar el cuerpo de la respuesta. */
export function markRbacDeny<T extends ForbiddenException>(exception: T): T {
  Object.defineProperty(exception, DENY_LAYER, { value: "rbac", enumerable: false });
  return exception;
}

export function denyLayerOf(exception: unknown): DenyLayer {
  return (exception as Record<symbol, unknown>)?.[DENY_LAYER] === "rbac" ? "rbac" : "service";
}

type RequestLike = {
  method?: string;
  headers?: Record<string, unknown>;
  params?: Record<string, unknown>;
  routeOptions?: { url?: string };
  routerPath?: string;
  authContext?: unknown;
};

/** Plantilla de la ruta (/v1/crews/:crewId/...), nunca la URL real con ids o query. */
export function routeTemplate(request: RequestLike): string {
  const template = request.routeOptions?.url ?? request.routerPath;
  return typeof template === "string" && template.startsWith("/") ? template : "unknown";
}

export type DenyRecord = {
  tenantId: string;
  userId: string;
  roles: string[];
  orgIdParam: string | null;
  method: string;
  route: string;
  layer: DenyLayer;
  required?: string[];
  policy?: string;
  requestId: string;
};

/** Extrae lo necesario de un 403; null si no corresponde auditar (no autenticado, T-02). */
export function buildDenyRecord(exception: unknown, request: RequestLike, requestId: string): DenyRecord | null {
  if (!(exception instanceof ForbiddenException)) return null;
  const payload = exception.getResponse();
  const body = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  if (body.policy === TENANT_CAPABILITY_POLICY) return null;
  let actor: { tenantId?: string; userId?: string; roles?: string[] };
  try {
    actor = resolveRequestContext(request as never);
  } catch {
    return null;
  }
  if (!actor?.tenantId || !actor?.userId) return null;
  const required = Array.isArray(body.required) ? body.required.filter((p): p is string => typeof p === "string") : undefined;
  const policy = typeof body.policy === "string" ? body.policy : undefined;
  const orgIdParam = typeof request.params?.orgId === "string" ? request.params.orgId : null;
  return {
    tenantId: actor.tenantId,
    userId: actor.userId,
    roles: Array.isArray(actor.roles) ? actor.roles : [],
    orgIdParam,
    method: (request.method ?? "GET").toUpperCase(),
    route: routeTemplate(request),
    layer: denyLayerOf(exception),
    ...(required?.length ? { required } : {}),
    ...(policy ? { policy } : {}),
    requestId
  };
}

type AuditDb = {
  membership: { findFirst(args: unknown): Promise<unknown> };
  auditLog: { create(args: unknown): Promise<unknown> };
};

/** Antirrebote por actor + ruta + capa (D-03) y tope global por proceso. */
export class AccessDenyAuditor {
  private readonly recent = new Map<string, number>();
  private windowStart = 0;
  private windowCount = 0;

  constructor(
    private readonly db: AuditDb,
    private readonly now: () => number = Date.now
  ) {}

  /** true si esta denegación debe escribirse (y la cuenta); false si se descarta. */
  admit(record: DenyRecord): boolean {
    const t = this.now();
    if (t - this.windowStart >= 60_000) {
      this.windowStart = t;
      this.windowCount = 0;
      for (const [key, at] of this.recent) {
        if (t - at >= DENY_DEDUPE_MS) this.recent.delete(key);
      }
    }
    const key = `${record.tenantId}|${record.userId}|${record.method} ${record.route}|${record.layer}`;
    const last = this.recent.get(key);
    if (last !== undefined && t - last < DENY_DEDUPE_MS) return false;
    if (this.windowCount >= DENY_GLOBAL_CAP_PER_MINUTE) return false;
    this.recent.set(key, t);
    this.windowCount += 1;
    return true;
  }

  async record(record: DenyRecord): Promise<boolean> {
    if (!this.admit(record)) return false;
    // D-04: el orgId solo se fija si el actor tiene membresía ACTIVE en esa org de su tenant.
    let orgId: string | null = null;
    if (record.orgIdParam) {
      const member = await this.db.membership.findFirst({
        where: { userId: record.userId, orgId: record.orgIdParam, status: "ACTIVE", org: { tenantId: record.tenantId } },
        select: { orgId: true }
      });
      if (member) orgId = record.orgIdParam;
    }
    const timestamp = new Date(this.now());
    await this.db.auditLog.create({
      data: {
        id: `aud_${crypto.randomUUID()}`,
        tenantId: record.tenantId,
        orgId,
        actorUserId: record.userId,
        entityType: "route",
        entityId: `${record.method} ${record.route}`,
        action: ACCESS_DENIED_ACTION,
        afterJson: {
          layer: record.layer,
          roles: record.roles,
          ...(record.required ? { required: record.required } : {}),
          ...(record.policy ? { policy: record.policy } : {}),
          requestId: record.requestId,
          timestamp: timestamp.toISOString()
        },
        occurredAt: timestamp
      }
    });
    return true;
  }
}
