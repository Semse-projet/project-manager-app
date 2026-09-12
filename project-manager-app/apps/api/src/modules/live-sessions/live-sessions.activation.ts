import { NotFoundException } from "@nestjs/common";

export function liveSessionsEnabledFor(tenantId: string): boolean {
  const tenants = (process.env.SEMSE_LIVE_SESSIONS_CANARY_TENANT_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  return process.env.SEMSE_LIVE_SESSIONS_ENABLED === "true" && tenants.includes(tenantId);
}

export function assertLiveSessionsEnabled(tenantId: string): void {
  if (!liveSessionsEnabledFor(tenantId)) throw new NotFoundException("live session not found");
}
