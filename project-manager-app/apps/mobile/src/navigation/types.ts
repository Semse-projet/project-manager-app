/**
 * Shared navigation param-list types.
 *
 * Role keys mirror packages/db/prisma/seed.ts's ROLE_PERMISSIONS: CLIENT, PRO,
 * WORKER, OPS_ADMIN. PRO = independent professional/contractor; WORKER = an
 * employee working under a company/contractor. Both are field-labor personas
 * that need the tracker/evidence/field UI, so both map to the worker tab
 * navigator (see RoleGate.tsx) — the RBAC seed data's WORKER permission set
 * (agents:run:worker/manage) is narrower than PRO's today, which may need
 * broadening as more of the worker tab surface gets built in later phases.
 */

import type { NavigatorScreenParams } from "@react-navigation/native";

export type RootStackParamList = {
  Login: undefined;
  ForgotPassword: undefined;
  /** Mounts RoleGate, which internally picks Worker/Client/Admin tabs based on the authenticated user's roles. */
  Authenticated: undefined;
};

export type WorkerTabParamList = {
  Timer: undefined;
  /**
   * Mounts WorkerJobsStackNavigator — jobs list, job detail, and per-job
   * evidence live under this one tab. Typed as NavigatorScreenParams so
   * sibling tabs (e.g. Bids) can deep-link into a specific nested screen via
   * navigation.navigate("Jobs", { screen: "JobDetail", params: { jobId } }).
   */
  Jobs: NavigatorScreenParams<WorkerJobsStackParamList> | undefined;
  Bids: undefined;
  /** Mounts WorkerMoreStackNavigator — everything used less than daily (Proyectos libres, Disputas, Incidentes, Viajes, Ajustes) lives behind this one tab so the bottom bar stays at 4 items. */
  More: NavigatorScreenParams<WorkerMoreStackParamList> | undefined;
  /**
   * Mounts AgroStackNavigator (T-055) — always visible for WORKER/PRO, even
   * with zero farm memberships (honest empty state instead of a conditional
   * tab, which would need an extra startup API call). Reporte + mis tareas
   * only in this first cut; see docs/specs/agro/agro-mobile-report.spec.md.
   */
  Agro: NavigatorScreenParams<AgroStackParamList> | undefined;
};

export type AgroStackParamList = {
  AgroFarms: undefined;
  AgroIncidents: { farmId: string; farmName: string };
  AgroReportIncident: { farmId: string; farmName: string };
  AgroTasks: undefined;
};

export type WorkerJobsStackParamList = {
  JobsList: undefined;
  JobDetail: { jobId: string };
  Evidence: { jobId: string; jobTitle?: string };
  LiveSession: { sessionId: string };
};

export type WorkerMoreStackParamList = {
  MoreMenu: undefined;
  FreeProjects: undefined;
  Disputes: undefined;
  DisputeDetail: { disputeId: string };
  Incidents: undefined;
  Travel: undefined;
  TravelDetail: { travelId: string };
  Materials: undefined;
  Rates: undefined;
  Agenda: undefined;
  Review: undefined;
  ReviewForm: { jobId: string; jobTitle: string; toUserId: string; toUserEmail?: string };
  Payments: undefined;
  Prometeo: { prompt?: string } | undefined;
  /** Sesión de vídeo/audio en vivo (inspection|assist) — se llega desde el detalle de un job o una push, no desde el menú. Ver docs/specs/prometeo/live-sessions.spec.md. */
  LiveSession: { sessionId: string };
  PayoutMethod: undefined;
  Settings: undefined;
};

export type ClientTabParamList = {
  /** Mounts ClientJobsStackNavigator — jobs list, job detail, and rating live under this one tab. Same NavigatorScreenParams pattern as WorkerTabParamList.Jobs. */
  Jobs: NavigatorScreenParams<ClientJobsStackParamList> | undefined;
  Settings: undefined;
};

export type ClientJobsStackParamList = {
  JobsList: undefined;
  JobDetail: { jobId: string };
  Rating: { jobId: string; jobTitle: string; toUserId: string; toUserEmail: string };
  LiveSession: { sessionId: string };
};

export type AdminTabParamList = {
  Dashboard: undefined;
  /** Mounts AdminDisputesStackNavigator — read-only list + detail, see mobile-admin-disputes.spec.md. */
  Disputes: NavigatorScreenParams<AdminDisputesStackParamList> | undefined;
  /** QualityGuard alerts + team weekly summary, read-only, see mobile-admin-labor-overview.spec.md. */
  Labor: undefined;
  /** Tenant-wide user directory, read-only, see mobile-admin-users.spec.md. */
  Users: undefined;
  /** List + stats + create, org-scoped — see mobile-admin-contractors.spec.md. No status change/delete/estimate actions. */
  Contractors: undefined;
  /** Tenant-wide trust/risk scores by job/project, read-only, see mobile-admin-trust.spec.md. */
  Trust: undefined;
  /** Tenant-wide professional reputation scores, read-only, see mobile-admin-reputation.spec.md. */
  Reputation: undefined;
  Settings: undefined;
};

export type AdminDisputesStackParamList = {
  DisputesList: undefined;
  DisputeDetail: { disputeId: string };
};
