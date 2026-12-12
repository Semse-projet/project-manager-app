import { hashOpaqueToken, newOpaqueToken, sameTokenHash } from "../../../common/opaque-token.js";

/**
 * Motor 2 (enlaces del correo): cada botón del correo lleva un token opaco de un solo uso
 * con alcance cerrado (ciclo, versión del corte, tipo de acción, día). Se guarda solo el
 * SHA-256 del token, igual que las invitaciones (BO-01). El token viaja después de `#`
 * para que no quede en logs del servidor ni en el encabezado Referer, y la página hace la
 * vista previa y la acción por POST (un antivirus que abre el enlace no aprueba nada).
 *
 * Cada recordatorio emite enlaces nuevos e invalida los anteriores del mismo ciclo
 * (decisión del encargado, 11-12-2026: seguir enviando recordatorios mientras la planilla siga abierta).
 */

export type OwnerLinkAction =
  | "timesheet.approve"
  | "timesheet.return"
  | "plan.confirm_day"
  | "plan.decline_day"
  | "plan.change_start"
  | "plan.confirm_all"
  | "notice.acknowledge"
  | "notice.post";

export const OWNER_LINK_ACTIONS: readonly OwnerLinkAction[] = Object.freeze([
  "timesheet.approve",
  "timesheet.return",
  "plan.confirm_day",
  "plan.decline_day",
  "plan.change_start",
  "plan.confirm_all",
  "notice.acknowledge",
  "notice.post",
]);
// Pausar recordatorios no es una acción del dueño: la hace el encargado con su sesión.

/** Un enlace vive hasta el siguiente envío; este tope evita enlaces eternos si el trabajo se detiene. */
export const OWNER_LINK_MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type OwnerLinkScope = {
  tenantId: string;
  orgId: string;
  cycleId: string;
  /** contentSha256 del manifiesto que el dueño ve; un corte nuevo cambia la versión. */
  manifestSha256: string;
  /** Número de envío dentro del ciclo (0 = correo del jueves, 1.. = recordatorios). */
  sendSeq: number;
  action: OwnerLinkAction;
  /** Día del plan o de la planilla al que aplica, si la acción es por día. */
  dayKey: string | null;
  /** Aviso concreto, para notice.acknowledge. */
  noticeId: string | null;
};

export type OwnerLinkRecord = OwnerLinkScope & {
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
};

export type IssuedOwnerLink = { token: string; record: OwnerLinkRecord };

export function issueOwnerLink(scope: OwnerLinkScope, now: Date, ttlMs = OWNER_LINK_MAX_TTL_MS): IssuedOwnerLink {
  if (!OWNER_LINK_ACTIONS.includes(scope.action)) throw new Error(`unknown owner link action: ${scope.action}`);
  const perDay = scope.action === "plan.confirm_day" || scope.action === "plan.decline_day" || scope.action === "plan.change_start";
  if (perDay && !scope.dayKey) throw new Error(`${scope.action} needs a dayKey`);
  if (scope.action === "notice.acknowledge" && !scope.noticeId) throw new Error("notice.acknowledge needs a noticeId");
  if (!Number.isInteger(scope.sendSeq) || scope.sendSeq < 0) throw new Error("sendSeq must be a non-negative integer");
  const ttl = Math.min(Math.max(1, ttlMs), OWNER_LINK_MAX_TTL_MS);
  const token = newOpaqueToken();
  return {
    token,
    record: {
      ...scope,
      tokenHash: hashOpaqueToken(token),
      issuedAt: now,
      expiresAt: new Date(now.getTime() + ttl),
      usedAt: null,
      revokedAt: null,
    },
  };
}

/** URL pública: el token va en el fragmento. */
export function ownerLinkUrl(baseUrl: string, token: string): string {
  const url = new URL("/owner-review", baseUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("owner links must use https");
  return `${url.toString()}#t=${token}`;
}

/** Revoca todos los enlaces vivos del ciclo emitidos en envíos anteriores al nuevo. */
export function revokeEarlierLinks(records: OwnerLinkRecord[], cycleId: string, newSendSeq: number, now: Date): OwnerLinkRecord[] {
  return records.map((record) =>
    record.cycleId === cycleId && record.sendSeq < newSendSeq && !record.usedAt && !record.revokedAt ? { ...record, revokedAt: now } : record,
  );
}

export type OwnerLinkCheck =
  | { ok: true; record: OwnerLinkRecord }
  | { ok: false; reason: "NOT_FOUND" | "EXPIRED" | "USED" | "REVOKED" | "SUPERSEDED_MANIFEST" | "ACTION_MISMATCH" };

/**
 * Valida un token presentado. `currentManifestSha256` es la huella del corte vigente: si la
 * planilla cambió después del correo, el enlace viejo no aprueba la versión nueva.
 */
export function checkOwnerLink(
  records: OwnerLinkRecord[],
  presentedToken: string,
  expectedAction: OwnerLinkAction,
  currentManifestSha256: string,
  now: Date,
): OwnerLinkCheck {
  const presentedHash = hashOpaqueToken(presentedToken);
  const record = records.find((candidate) => sameTokenHash(candidate.tokenHash, presentedHash));
  if (!record) return { ok: false, reason: "NOT_FOUND" };
  if (record.revokedAt) return { ok: false, reason: "REVOKED" };
  if (record.usedAt) return { ok: false, reason: "USED" };
  if (now.getTime() >= record.expiresAt.getTime()) return { ok: false, reason: "EXPIRED" };
  if (record.action !== expectedAction) return { ok: false, reason: "ACTION_MISMATCH" };
  if (record.action.startsWith("timesheet.") && record.manifestSha256 !== currentManifestSha256) {
    return { ok: false, reason: "SUPERSEDED_MANIFEST" };
  }
  return { ok: true, record };
}

/** Marca el uso. Quien persista debe hacerlo con una escritura condicional (usedAt IS NULL). */
export function consumeOwnerLink(record: OwnerLinkRecord, now: Date): OwnerLinkRecord {
  if (record.usedAt) throw new Error("owner link already used");
  return { ...record, usedAt: now };
}
