import { canonicalJson, sha256Hex, utcMillis } from "./canonical-json.js";

/**
 * Motor 4 (registro): cadena de hashes de lo que pasó en cada ciclo (envíos, respuestas,
 * avisos, firmas). Cada entrada guarda el hash de la anterior; `verifyLedgerChain` detecta
 * cualquier edición o borrado. No es el sello HMAC D-08 (bloqueado por R-C317-31): es un
 * encadenado sin clave, verificable por cualquiera que tenga las entradas.
 *
 * El payload se limpia antes de entrar: fuera tarifas, moneda, ubicación, notas, motivos
 * libres, correos y EIN en claro (perfil autorizado de §10.21 y Plan 4).
 */

export const LEDGER_GENESIS_HASH = "0".repeat(64);

const FORBIDDEN_KEYS = new Set([
  "hourlyRate",
  "rate",
  "currency",
  "amount",
  "location",
  "latitude",
  "longitude",
  "coordinates",
  "notes",
  "note",
  "editReason",
  "reason",
  "clientEventId",
  "email",
  "contact",
  "ein",
  "token",
]);

export type LedgerPayloadValue = string | number | boolean | null | LedgerPayloadValue[] | { [key: string]: LedgerPayloadValue };

export type LedgerEntry = {
  seq: number;
  cycleId: string;
  eventName: string;
  occurredAt: string;
  actor: "system" | "owner_link" | "manager" | "agent";
  payload: Record<string, LedgerPayloadValue>;
  prevHash: string;
  hash: string;
};

/** Quita claves prohibidas a cualquier profundidad y devuelve las que quitó. */
export function sanitizeLedgerPayload(payload: Record<string, unknown>): { payload: Record<string, LedgerPayloadValue>; removed: string[] } {
  const removed: string[] = [];
  const walk = (value: unknown, path: string): LedgerPayloadValue => {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new TypeError(`non-finite number at ${path}`);
      return value;
    }
    if (value instanceof Date) return utcMillis(value);
    if (Array.isArray(value)) return value.map((item, index) => walk(item, `${path}[${index}]`));
    if (typeof value === "object") {
      const out: Record<string, LedgerPayloadValue> = {};
      for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
        if (FORBIDDEN_KEYS.has(key)) {
          removed.push(path ? `${path}.${key}` : key);
          continue;
        }
        if (nested === undefined) continue;
        out[key] = walk(nested, path ? `${path}.${key}` : key);
      }
      return out;
    }
    throw new TypeError(`unsupported value at ${path || "payload"}`);
  };
  return { payload: walk(payload, "") as Record<string, LedgerPayloadValue>, removed };
}

function entryHash(entry: Omit<LedgerEntry, "hash">): string {
  return sha256Hex(canonicalJson(entry));
}

export function appendLedgerEntry(
  chain: LedgerEntry[],
  input: { cycleId: string; eventName: string; occurredAt: Date; actor: LedgerEntry["actor"]; payload: Record<string, unknown> },
): LedgerEntry {
  const previous = chain.at(-1);
  const { payload } = sanitizeLedgerPayload(input.payload);
  const base: Omit<LedgerEntry, "hash"> = {
    seq: previous ? previous.seq + 1 : 0,
    cycleId: input.cycleId,
    eventName: input.eventName,
    occurredAt: utcMillis(input.occurredAt),
    actor: input.actor,
    payload,
    prevHash: previous ? previous.hash : LEDGER_GENESIS_HASH,
  };
  return { ...base, hash: entryHash(base) };
}

export function verifyLedgerChain(chain: LedgerEntry[]): { ok: true } | { ok: false; brokenAt: number; reason: "SEQ" | "PREV_HASH" | "HASH" } {
  let prev = LEDGER_GENESIS_HASH;
  for (let index = 0; index < chain.length; index += 1) {
    const { hash, ...rest } = chain[index];
    if (rest.seq !== index) return { ok: false, brokenAt: index, reason: "SEQ" };
    if (rest.prevHash !== prev) return { ok: false, brokenAt: index, reason: "PREV_HASH" };
    if (entryHash(rest) !== hash) return { ok: false, brokenAt: index, reason: "HASH" };
    prev = hash;
  }
  return { ok: true };
}
