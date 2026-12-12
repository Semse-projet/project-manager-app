import crypto from "node:crypto";

/**
 * Serialización canónica JCS (RFC 8785) para los valores que usan los motores:
 * objetos, arreglos, cadenas, enteros/decimales finitos, booleanos y null.
 * Claves ordenadas por unidades UTF-16 (el orden por defecto de JS, como pide
 * la RFC) y números con la serialización de ECMAScript. Rechaza `undefined`,
 * NaN/Infinity, fechas sin convertir y cualquier otro tipo, para que nadie
 * firme una huella de algo que no se puede reproducir.
 *
 * Contrato G01 (§10.21 de labor.weekly-reconciliation): el manifiesto usa JCS.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number");
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
      if (value instanceof Date) throw new TypeError("canonicalJson: convert Date to an ISO string first");
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) throw new TypeError("canonicalJson: only plain objects are allowed");
      const entries = Object.entries(value as Record<string, unknown>);
      for (const [key, nested] of entries) {
        if (nested === undefined) throw new TypeError(`canonicalJson: undefined value at key ${key}`);
      }
      entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries.map(([key, nested]) => `${JSON.stringify(key)}:${canonicalJson(nested)}`).join(",")}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof value}`);
  }
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function canonicalSha256(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

/** Instante UTC con milisegundos, el formato de fecha del manifiesto. */
export function utcMillis(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new TypeError("utcMillis: invalid date");
  return date.toISOString();
}
