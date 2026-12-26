export const RBAC_DEFAULT_POLICY = "deny_by_default" as const;

export const rolePermissions: Record<string, string[]> = {
  CLIENT: [
    "jobs:read",
    // "Mis tareas" (GET /v1/tasks) es más angosto que jobs:read (ver TasksController).
    "tasks:read:self",
    "jobs:create",
    // POST /v1/jobs/:jobId/transition. The service decides who may take each step
    // (assertTransitionAuthorized: client-only, pro-only, owner or assigned pro).
    "jobs:transition",
    "travel:manage",
    "jobs:archive",
    "jobs:restore",
    "bids:read",
    "bids:accept",
    "milestones:read",
    "milestones:create",
    "milestones:approve",
    "evidence:read",
    "evidence:write",
    "disputes:read",
    "disputes:create",
    "disputes:resolve",
    "disputes:archive",
    "disputes:restore",
    "projects:read",
    "projects:financials:read",
    "projects:financials:write",
    "projects:status:update",
    "trust:read",
    "matching:read",
    "reservations:read",
    "reservations:accept",
    "reservations:release",
    "contracts:create",
    "contracts:read",
    "contracts:sign",
    "change-orders:read",
    "change-orders:approve",
    "ratings:read",
    "ratings:create",
    "org:read",
    "org:members:read",
    "org:members:invite",
    "org:invitations:read",
    "org:invitations:cancel",
    "org:offers:manage",
    "org:crews:manage",
    "org:audit:read",
    "org:labor:manage",
    "users:read",
    "users:memberships:read",
    "notifications:read",
    "agents:run:create",
    "finance:read",
    "finance:write",
    "governance:read",
    "governance:vote",
    "governance:propose",
    "knowledge:read",
    "knowledge:write",
    // Document sharing requires additional document-owner policy verification.
    "knowledge:share",
    "tools:read",
    "tools:run",
    "vision:read",
    "vision:run",
    "weather:read",
    "weather:write",
    "agro:read",
    "agro:write",
    // Reporte de campo (incidencias, capacidades autodeclaradas) y verificación
    // de capacidades Agro. La autoridad real la decide el rol de finca
    // (apps/api/src/modules/agro/agro-farm-policy.ts), no este permiso solo.
    "agro:report",
    "agro:workforce:verify",
    "live_sessions:read",
    "live_sessions:write",
    "payments:connect:self",
    "project:originate"
  ],
  PRO: [
    "contributor-program:participate",
    "jobs:read",
    // "Mis tareas" (GET /v1/tasks) es más angosto que jobs:read (ver TasksController).
    "tasks:read:self",
    // POST /v1/jobs/:jobId/transition. The service decides who may take each step
    // (assertTransitionAuthorized: client-only, pro-only, owner or assigned pro).
    "jobs:transition",
    "travel:manage",
    "bids:read",
    "bids:create",
    "milestones:read",
    "milestones:submit",
    "evidence:read",
    "evidence:write",
    "disputes:read",
    "projects:read",
    "trust:read",
    "reservations:create",
    "reservations:read",
    "reservations:release",
    "contracts:read",
    "contracts:sign",
    "change-orders:read",
    "change-orders:create",
    "ratings:read",
    "ratings:create",
    "org:read",
    "org:members:read",
    "org:members:invite",
    "org:invitations:read",
    "org:invitations:cancel",
    "org:crews:manage",
    "org:audit:read",
    "users:read",
    "users:memberships:read",
    "users:verify:request",
    "notifications:read",
    "finance:read",
    "finance:write",
    "field-ops:read",
    "field-ops:write",
    "projects:financials:read",
    "agents:run:worker",
    "agents:run:manage",
    "agents:run:execute",
    "agents:run:create",
    "matching:read",
    "governance:read",
    "governance:vote",
    "governance:propose",
    "knowledge:read",
    "knowledge:share",
    "tools:read",
    "tools:run",
    "vision:read",
    "vision:run",
    "weather:read",
    "weather:write",
    "agro:read",
    "agro:write",
    // Reporte de campo (incidencias, capacidades autodeclaradas) y verificación
    // de capacidades Agro. La autoridad real la decide el rol de finca
    // (apps/api/src/modules/agro/agro-farm-policy.ts), no este permiso solo.
    "agro:report",
    "agro:workforce:verify",
    "live_sessions:read",
    "live_sessions:write",
    "payments:connect:self",
    "project:originate"
  ],
  WORKER: [
    "contributor-program:participate",
    "agents:run:worker",
    "agents:run:manage",
    "agents:run:execute",
    "agents:run:create",
    "travel:manage",
    "bids:read",
    "field-ops:read",
    "field-ops:write",
    // Needed to upload contributor-program evidence (video/photo/audio) via
    // the shared /v1/uploads/* pipeline — reused rather than duplicated.
    "evidence:read",
    "evidence:write",
    "knowledge:read",
    "tools:read",
    "tools:run",
    "vision:read",
    "vision:run",
    "weather:read",
    "users:verify:request",
    "live_sessions:read",
    "live_sessions:write",
    "payments:connect:self",
    "project:originate",
    // Trabajador de finca: ve y reporta en fincas donde es miembro activo
    // (AgroFarmMember). Sin agro:write: no gestiona fincas ajenas.
    "agro:read",
    "agro:report",
    // T-058b: sus tareas Agro (espejadas en JobTask, T-051) aparecen junto con
    // las de otros dominios en GET /v1/tasks — no jobs:read completo.
    "tasks:read:self"
  ],
  EVENT_CONSUMER: [
    "domain-events:consume"
  ],
  // Separate machine-authority grant. Human WORKER and OPS_ADMIN roles must
  // never obtain an AgentRun claim capability from general management rights.
  AGENT_RUNNER: [
    "agents:run:claim",
    // Only the fenced AgentRun lifecycle endpoints, not global worker/management privileges.
    "agents:run:execute"
  ],
  OPS_ADMIN: [
    "contributor-program:participate",
    "contributor-program:manage",
    "jobs:read",
    // "Mis tareas" (GET /v1/tasks) es más angosto que jobs:read (ver TasksController).
    "tasks:read:self",
    "jobs:create",
    // POST /v1/jobs/:jobId/transition. The service decides who may take each step
    // (assertTransitionAuthorized: client-only, pro-only, owner or assigned pro).
    "jobs:transition",
    "travel:manage",
    "jobs:archive",
    "jobs:restore",
    "bids:read",
    "bids:read:tenant",
    "bids:create",
    "bids:accept",
    "milestones:read",
    "milestones:create",
    "milestones:submit",
    "milestones:approve",
    "milestones:reject",
    "evidence:read",
    "evidence:write",
    "disputes:read",
    "disputes:create",
    "disputes:assign",
    "disputes:resolve",
    "disputes:archive",
    "disputes:restore",
    "projects:read",
    "projects:create",
    "projects:financials:read",
    "projects:financials:write",
    "projects:status:update",
    "trust:read",
    "matching:read",
    "reservations:create",
    "reservations:read",
    "reservations:accept",
    "reservations:release",
    "reservations:expire",
    "contracts:create",
    "contracts:read",
    "contracts:sign",
    "change-orders:read",
    "change-orders:create",
    "change-orders:approve",
    "ratings:read",
    "ratings:create",
    "org:read",
    "org:members:read",
    "org:members:invite",
    "org:invitations:read",
    "org:invitations:cancel",
    "org:offers:manage",
    "org:crews:manage",
    "org:labor:manage",
    "users:read",
    "users:memberships:read",
    "users:verify",
    "users:status:update",
    "worker:read",
    "worker:write",
    "autonomy:runs:read",
    "autonomy:runs:create",
    "field-ops:read",
    "field-ops:write",
    "ops:audit:read",
    "ops:dashboard:read",
    "ops:dashboard:write",
    "ops:risk:read",
    "internal:architecture:read",
    "ops:alerts:ack",
    "ops:runbooks:execute",
    "ops:storage-write-gate:manage",
    "ops:storage-write-gate:production-mutate",
    "ops:incidents:create",
    "domain-events:read",
    "domain-events:emit",
    "domain-events:replay",
    "communications:read",
    "communications:write",
    "communications:admin",
    "agents:run:create",
    "agents:run:retry",
    "agents:run:manage",
    "agents:run:execute",
    "agents:run:worker",
    "notifications:read",
    "finance:read",
    "finance:write",
    "governance:read",
    "governance:vote",
    "governance:propose",
    "governance:close",
    "knowledge:read",
    "knowledge:write",
    "knowledge:share",
    "knowledge:manage",
    "ops:coordinator:read",
    "tools:read",
    "tools:run",
    "vision:read",
    "vision:run",
    "weather:read",
    "weather:write",
    "agro:read",
    "agro:write",
    // Reporte de campo (incidencias, capacidades autodeclaradas) y verificación
    // de capacidades Agro. La autoridad real la decide el rol de finca
    // (apps/api/src/modules/agro/agro-farm-policy.ts), no este permiso solo.
    "agro:report",
    "agro:workforce:verify",
    "agro:workforce:admin",
    "live_sessions:read",
    "live_sessions:write",
    "satellites:admin",
    // S1/D7 v1: revocar consentimientos MCP de su tenant uno a uno, con motivo
    // obligatorio (docs/specs/platform/semse-mcp-delegated-consent.spec.md §3).
    "mcp:consents:revoke:tenant"
  ],
  // Sesión demo pública (ui.demo-sandbox): SOLO agro, nada más — el aislamiento
  // del sandbox depende de que este set nunca crezca hacia jobs/payments/matching.
  DEMO_AGRO: [
    "agro:read",
    "agro:write",
    // Los endpoints operativos Agro (tareas, movimientos, evidencia, sync) piden
    // agro:report desde T-050. Sigue siendo solo Agro: no amplía el sandbox.
    "agro:report"
  ]
};

const roleAliases: Record<string, string> = {
  ADMIN: "OPS_ADMIN",
  FIELD_WORKER: "WORKER",
  PROFESSIONAL: "PRO"
};

export type AppRole = "worker" | "client" | "admin";

export function normalizeRoles(roles: readonly string[]): string[] {
  return Array.from(
    new Set(
      roles
        .map((role) => role.trim())
        .filter(Boolean)
        .map((role) => roleAliases[role] ?? role)
    )
  );
}

export function getPermissionsForRoles(roles: readonly string[]): string[] {
  return Array.from(new Set(normalizeRoles(roles).flatMap((role) => rolePermissions[role] ?? [])));
}

export function hasPermission(roles: readonly string[], permission: string): boolean {
  return getPermissionsForRoles(roles).includes(permission);
}

export function appRoleFromRoles(roles: readonly string[]): AppRole {
  const normalizedRoles = normalizeRoles(roles);

  if (normalizedRoles.includes("OPS_ADMIN")) {
    return "admin";
  }

  if (normalizedRoles.includes("WORKER") || normalizedRoles.includes("PRO")) {
    return "worker";
  }

  return "client";
}

export function appRoleFromPathname(pathname: string): AppRole {
  if (pathname.startsWith("/worker")) return "worker";
  if (pathname.startsWith("/admin")) return "admin";
  return "client";
}

export function defaultDashboardForRole(role: AppRole): string {
  switch (role) {
    case "worker":
      return "/worker/dashboard";
    case "admin":
      return "/admin/dashboard";
    default:
      return "/client/dashboard";
  }
}
