import { hashOpaqueToken, keyedHash, newOpaqueToken } from "../../../common/opaque-token.js";

/**
 * Motor 6 (el trabajador invita a su patrón): el encargado manda, en nombre de un
 * trabajador, una invitación al dueño para crear su cuenta en SEMSEproject. Mismo patrón
 * que las invitaciones de organización (BO-01): token opaco con SHA-256, contacto con
 * HMAC de clave dedicada, 7 días, token tras `#`.
 *
 * Reglas: una invitación activa por trabajador y contacto; reenviar rota el token;
 * máximo de reenvíos; si el dueño pide no recibir más, no se vuelve a invitar.
 */

export const REFERRAL_TTL_DAYS = 7;
export const REFERRAL_MAX_RESENDS = 3;
export const REFERRAL_MIN_RESEND_GAP_MS = 24 * 60 * 60 * 1000;

export type ReferralStatus = "SENT" | "ACCEPTED" | "DECLINED" | "EXPIRED" | "OPTED_OUT";

export type OwnerReferral = {
  id: string;
  tenantId: string;
  workerRef: string;
  invitedByRef: string;
  contactHash: string;
  tokenHash: string;
  status: ReferralStatus;
  sentAt: Date;
  expiresAt: Date;
  resendCount: number;
};

export function normalizeOwnerEmail(email: string): string {
  const value = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error("invalid owner email");
  return value;
}

export function referralContactHash(hashKey: string, email: string): string {
  return keyedHash(hashKey, normalizeOwnerEmail(email));
}

function isActive(referral: OwnerReferral, now: Date): boolean {
  return referral.status === "SENT" && now.getTime() < referral.expiresAt.getTime();
}

export type ReferralDecision =
  | { ok: true; token: string; referral: OwnerReferral; eventName: "owner_referral.sent" }
  | { ok: false; reason: "OPTED_OUT" | "ALREADY_ACCEPTED" | "ACTIVE_REFERRAL_EXISTS" | "RESEND_LIMIT" | "RESEND_TOO_SOON" | "NOT_FOUND" };

export function createOwnerReferral(
  existing: OwnerReferral[],
  input: { id: string; tenantId: string; workerRef: string; invitedByRef: string; contactHash: string },
  now: Date,
): ReferralDecision {
  const sameContact = existing.filter((referral) => referral.tenantId === input.tenantId && referral.contactHash === input.contactHash);
  if (sameContact.some((referral) => referral.status === "OPTED_OUT")) return { ok: false, reason: "OPTED_OUT" };
  if (sameContact.some((referral) => referral.status === "ACCEPTED")) return { ok: false, reason: "ALREADY_ACCEPTED" };
  if (sameContact.some((referral) => referral.workerRef === input.workerRef && isActive(referral, now))) return { ok: false, reason: "ACTIVE_REFERRAL_EXISTS" };
  const token = newOpaqueToken();
  return {
    ok: true,
    token,
    eventName: "owner_referral.sent",
    referral: {
      ...input,
      tokenHash: hashOpaqueToken(token),
      status: "SENT",
      sentAt: now,
      expiresAt: new Date(now.getTime() + REFERRAL_TTL_DAYS * 86_400_000),
      resendCount: 0,
    },
  };
}

/**
 * Reenviar rota el token (el anterior deja de servir) y renueva los 7 días. `existing` son
 * las demás invitaciones del tenant: una baja o aceptación en cualquiera del mismo contacto
 * bloquea el reenvío, igual que al crear.
 */
export function resendOwnerReferral(referral: OwnerReferral, now: Date, existing: readonly OwnerReferral[]): ReferralDecision {
  const sameContact = [referral, ...existing].filter((other) => other.tenantId === referral.tenantId && other.contactHash === referral.contactHash);
  if (sameContact.some((other) => other.status === "OPTED_OUT")) return { ok: false, reason: "OPTED_OUT" };
  if (sameContact.some((other) => other.status === "ACCEPTED")) return { ok: false, reason: "ALREADY_ACCEPTED" };
  if (referral.resendCount >= REFERRAL_MAX_RESENDS) return { ok: false, reason: "RESEND_LIMIT" };
  if (now.getTime() - referral.sentAt.getTime() < REFERRAL_MIN_RESEND_GAP_MS) return { ok: false, reason: "RESEND_TOO_SOON" };
  const token = newOpaqueToken();
  return {
    ok: true,
    token,
    eventName: "owner_referral.sent",
    referral: {
      ...referral,
      tokenHash: hashOpaqueToken(token),
      status: "SENT",
      sentAt: now,
      expiresAt: new Date(now.getTime() + REFERRAL_TTL_DAYS * 86_400_000),
      resendCount: referral.resendCount + 1,
    },
  };
}

export function respondToOwnerReferral(
  referral: OwnerReferral,
  presentedToken: string,
  response: "accept" | "decline" | "opt_out",
  now: Date,
): { ok: true; referral: OwnerReferral; eventName: string } | { ok: false; reason: "TOKEN_MISMATCH" | "EXPIRED" | "NOT_ACTIVE" } {
  if (hashOpaqueToken(presentedToken) !== referral.tokenHash) return { ok: false, reason: "TOKEN_MISMATCH" };
  if (referral.status !== "SENT") return { ok: false, reason: "NOT_ACTIVE" };
  // Darse de baja siempre se respeta, aunque la invitación haya caducado.
  if (response === "opt_out") return { ok: true, referral: { ...referral, status: "OPTED_OUT" }, eventName: "owner_referral.declined" };
  if (now.getTime() >= referral.expiresAt.getTime()) return { ok: false, reason: "EXPIRED" };
  if (response === "accept") return { ok: true, referral: { ...referral, status: "ACCEPTED" }, eventName: "owner_referral.accepted" };
  return { ok: true, referral: { ...referral, status: "DECLINED" }, eventName: "owner_referral.declined" };
}
