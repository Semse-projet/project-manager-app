/**
 * T-02 (S8) — el worker revalida la política de capacidades por tenant antes de
 * ejecutar un AgentRun, sin confiar en que la API ya filtró.
 * Spec: docs/specs/platform/tenant-capability-policy.spec.md
 * Debe usar el mismo nombre de variable que apps/api/src/common/tenant-capability.ts.
 */
export const RESTRICTED_TENANTS_ENV = "SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS";
export const TENANT_CAPABILITY_DENY_REASON = "tenant_capability_deny";

export function isRestrictedTenant(tenantId, env = process.env) {
  if (typeof tenantId !== "string" || tenantId.length === 0) return false;
  return (env[RESTRICTED_TENANTS_ENV] ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .includes(tenantId);
}
