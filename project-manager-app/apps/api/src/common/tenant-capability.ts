import { ForbiddenException } from "@nestjs/common";

/**
 * T-02 — Política de capacidades por tenant, denegada por defecto.
 * Spec: docs/specs/platform/tenant-capability-policy.spec.md (APPROVED 2026-12-11).
 *
 * Para los tenants listados en SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS solo se
 * permiten las capacidades de PILOT_CAPABILITIES. Una ruta sin
 * @TenantCapability queda denegada para esos tenants. Ningún rol (OPS_ADMIN
 * incluido) ni identidad de servicio salta la política (Y1c).
 *
 * ADR-040: esta política solo RESTA capacidades. La autorización sigue
 * saliendo de la membresía en la org del recurso + rbac.ts.
 *
 * Cambiar la lista es cambiar código: PR, revisión y OK del propietario.
 */

export const RESTRICTED_TENANTS_ENV = "SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS";

export const PILOT_CAPABILITIES = [
  "auth.self",
  "org.membership",
  "fieldops.crews",
  "fieldops.time",
  "fieldops.evidence.text",
  "fieldops.daily-report",
  "notifications.ops",
  "audit.system-write",
  // T-06 (core.org-audit-export): el dueño lee y descarga la auditoría de su org.
  "audit.org-read",
  // Enmienda E-P1 (aprobada 16-12-2026): revisión de horas por el dueño
  // (owner-review, spec labor/owner-email-confirmation), lado del encargado y envíos del worker.
  "fieldops.owner-review",
  // Enmienda E-P2 (aprobada 16-12-2026): chat de Prometeo, su memoria por usuario, valoraciones, contexto
  // operativo y copiloto de solo lectura. No incluye misiones, RAG/documentos, visión ni orquestación.
  "prometeo.chat",
  // Enmienda E-P3 (aprobada 16-12-2026): herramientas de Prometeo, solo las de PILOT_PROMETEO_TOOLS
  // (se revalida cada herramienta en PrometeoToolExecutionService).
  "prometeo.tools"
] as const;

export type TenantCapabilityName = (typeof PILOT_CAPABILITIES)[number];

/**
 * Enmienda E-P3 (aprobada 16-12-2026): herramientas de Prometeo que un tenant restringido puede usar.
 * La ruta `v1/prometeo/tools/*` tiene `prometeo.tools`, pero el registro de herramientas
 * ejecuta en proceso capacidades que T-02 deniega (visión, pagos, agro, tracker legacy
 * de field-ops, trabajos). Por eso cada herramienta se revalida aquí; fuera de esta
 * lista, 403 aunque la ruta esté permitida.
 *
 * - business_os.*: lecturas de tareas y cuadrilla (mismo dato que `fieldops.crews`).
 * - materials.calculate: cálculo puro, no lee ni escribe datos.
 *
 * Fuera a propósito: time_tracker.* (tracker legacy; las horas del piloto van por el
 * Labor Engine y un segundo registro rompería la conciliación), vision.*, agro.*,
 * payments.*, milestones.*, communications.*, jobs.save_drawing_budget y las
 * escrituras business_os.assign_task / release_task.
 */
export const PILOT_PROMETEO_TOOLS: ReadonlySet<string> = new Set([
  "business_os.my_assignments",
  "business_os.my_skills",
  "business_os.crew_tasks",
  "business_os.crew_blocked",
  "business_os.draft_report_summary",
  "materials.calculate"
]);

/** Lanza 403 si el tenant es restringido y la herramienta no está en PILOT_PROMETEO_TOOLS. */
export function assertPilotPrometeoTool(input: {
  tenantId: string | null | undefined;
  namespace: string;
  name: string;
  env?: NodeJS.ProcessEnv;
}): void {
  const env = input.env ?? process.env;
  if (!isRestrictedTenant(input.tenantId, env)) return;
  if (PILOT_PROMETEO_TOOLS.has(`${input.namespace}.${input.name}`)) return;
  throw tenantCapabilityDenied("tool");
}

const PILOT_CAPABILITY_SET: ReadonlySet<string> = new Set(PILOT_CAPABILITIES);

export const TENANT_CAPABILITY_DENY_POLICY = "tenant_capability_deny";
export const TENANT_CAPABILITY_DENIED_ACTION = "platform.capability.denied";

export type CapabilitySurface = "http" | "event" | "worker" | "memory" | "evidence" | "tool";

export function restrictedTenantIds(env: NodeJS.ProcessEnv = process.env): ReadonlySet<string> {
  return new Set(
    (env[RESTRICTED_TENANTS_ENV] ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
  );
}

export function isRestrictedTenant(tenantId: string | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (typeof tenantId !== "string" || tenantId.length === 0) return false;
  return restrictedTenantIds(env).has(tenantId);
}

export function isPilotCapability(capability: string | null | undefined): capability is TenantCapabilityName {
  return typeof capability === "string" && PILOT_CAPABILITY_SET.has(capability);
}

/**
 * Decisión pura. `tenantIds` incluye el tenant de la sesión y, si la acción toca
 * un recurso, el tenant del recurso leído de la base. Si cualquiera es
 * restringido, se exige una capacidad de la lista.
 */
export function evaluateTenantCapability(input: {
  tenantIds: Array<string | null | undefined>;
  capability: string | null | undefined;
  env?: NodeJS.ProcessEnv;
}): { allowed: true } | { allowed: false; restrictedTenantId: string } {
  const env = input.env ?? process.env;
  const restricted = input.tenantIds.find((tenantId) => isRestrictedTenant(tenantId, env));
  if (!restricted) return { allowed: true };
  if (isPilotCapability(input.capability)) return { allowed: true };
  return { allowed: false, restrictedTenantId: restricted as string };
}

export function tenantCapabilityDenied(surface: CapabilitySurface): ForbiddenException {
  return new ForbiddenException({
    message: "Capability not enabled for this tenant",
    policy: TENANT_CAPABILITY_DENY_POLICY,
    surface
  });
}

/**
 * Revalidación fuera de HTTP (fase B: eventos, worker, memoria, evidencias).
 * Lanza 403 visible; nunca devuelve un resultado vacío silencioso.
 */
export function assertTenantCapability(input: {
  tenantIds: Array<string | null | undefined>;
  capability?: string | null;
  surface: CapabilitySurface;
  env?: NodeJS.ProcessEnv;
}): void {
  const decision = evaluateTenantCapability({ tenantIds: input.tenantIds, capability: input.capability ?? null, env: input.env });
  if (!decision.allowed) {
    throw tenantCapabilityDenied(input.surface);
  }
}
