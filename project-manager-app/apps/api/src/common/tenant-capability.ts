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
  "audit.org-read"
] as const;

export type TenantCapabilityName = (typeof PILOT_CAPABILITIES)[number];

const PILOT_CAPABILITY_SET: ReadonlySet<string> = new Set(PILOT_CAPABILITIES);

export const TENANT_CAPABILITY_DENY_POLICY = "tenant_capability_deny";
export const TENANT_CAPABILITY_DENIED_ACTION = "platform.capability.denied";

export type CapabilitySurface = "http" | "event" | "worker" | "memory" | "evidence";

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
