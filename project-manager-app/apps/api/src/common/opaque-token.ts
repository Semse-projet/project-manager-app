import crypto from "node:crypto";

/**
 * Tokens opacos de un solo uso (invitaciones, enlaces de aprobación por correo).
 * El token solo viaja al destinatario; el servidor guarda únicamente su SHA-256.
 * Extraído de invitations.service.ts (BO-01) para que otros motores usen el
 * mismo patrón sin cargar Nest ni Prisma.
 */
export function newOpaqueToken(bytes = 32): string {
  if (!Number.isInteger(bytes) || bytes < 16) throw new RangeError("token must have at least 16 random bytes");
  return crypto.randomBytes(bytes).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Comparación en tiempo constante de dos hashes hex de la misma longitud. */
export function sameTokenHash(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** HMAC-SHA256 con clave dedicada (patrón SEC-05 de invitaciones). */
export function keyedHash(key: string, value: string): string {
  if (!key || key.length < 32) throw new Error("keyed hash requires a dedicated key of at least 32 characters");
  return crypto.createHmac("sha256", key).update(value).digest("hex");
}
