export const LEGACY_DEMO_ACCOUNTS: Record<
  string,
  { userId: string; tenantId: string; orgId: string; roles: string[] }
> = {
  "client@demo.semse": {
    userId: "usr_client_001",
    tenantId: "tenant_default",
    orgId: "org_client_001",
    roles: ["CLIENT"],
  },
  "worker@demo.semse": {
    userId: "usr_worker_001",
    tenantId: "tenant_default",
    orgId: "org_pro_001",
    roles: ["PRO"],
  },
  "admin@demo.semse": {
    userId: "usr_admin_001",
    tenantId: "tenant_default",
    orgId: "org_admin_001",
    roles: ["OPS_ADMIN"],
  },
};

const LEGACY_DEMO_USER_IDS = new Set(
  Object.values(LEGACY_DEMO_ACCOUNTS).map((account) => account.userId),
);

export function isLegacyDemoLoginEnabled(): boolean {
  return process.env.SEMSE_DEMO_MODE === "true" || process.env.NODE_ENV !== "production";
}

export function isDisabledDemoIdentity(userId: string, roles: string[]): boolean {
  if (LEGACY_DEMO_USER_IDS.has(userId) && !isLegacyDemoLoginEnabled()) {
    return true;
  }

  const agroDemoEnabled =
    process.env.DEMO_MODE_ENABLED === "true" || process.env.NODE_ENV !== "production";
  return roles.includes("DEMO_AGRO") && !agroDemoEnabled;
}

// Service/process identities (e.g. apps/worker, authenticated via
// SEMSE_USER_ID + the bootstrap token — see auth.controller.ts
// requireBootstrapToken) have no org Membership row by design: they are not
// a person joining an org, they are internal infrastructure. See
// packages/db/prisma/seed.ts's "usr_worker_system" upsert, which
// deliberately creates the User without a matching Membership, and
// docs/reportes/2026-07-31_worker_bloqueado_por_hardening_demo_accounts.md
// for the incident this identity was introduced to fix. Their roles are
// gated at session-issuance time by the bootstrap token instead — a
// stronger trust boundary than a typical membership check — so
// AuthService skips the per-request Membership lookup for them.
const SYSTEM_IDENTITY_USER_IDS = new Set(["usr_worker_system"]);

export function isSystemIdentity(userId: string): boolean {
  return SYSTEM_IDENTITY_USER_IDS.has(userId);
}
