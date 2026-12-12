/**
 * Confirmación por correo del dueño (spec: docs/specs/labor/owner-email-confirmation.spec.md).
 *
 * Apagado por defecto. Solo el valor exacto "true" lo enciende, igual que los
 * demás flags del piloto (docs/runbooks/PILOT_FIELDOPS_ROLLOUT.md). Encenderlo
 * exige la puerta del Plan 13 y el OK del propietario; este módulo todavía no
 * registra rutas ni trabajos, así que hoy el flag no abre nada.
 */
export const OWNER_EMAIL_APPROVAL_FLAG = "SEMSE_OWNER_EMAIL_APPROVAL_ENABLED";

export function isOwnerEmailApprovalEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[OWNER_EMAIL_APPROVAL_FLAG] === "true";
}

export class OwnerEmailApprovalDisabledError extends Error {
  constructor() {
    super(`${OWNER_EMAIL_APPROVAL_FLAG} is not enabled`);
    this.name = "OwnerEmailApprovalDisabledError";
  }
}

/** Para los puntos de entrada futuros (rutas públicas y trabajos de BullMQ). */
export function assertOwnerEmailApprovalEnabled(env: Record<string, string | undefined> = process.env): void {
  if (!isOwnerEmailApprovalEnabled(env)) throw new OwnerEmailApprovalDisabledError();
}
