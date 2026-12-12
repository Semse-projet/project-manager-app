import { runBusinessIdentityAgent, normalizeLegalName, type BusinessIdentityReport, type EinDocumentKind } from "@semse/agents/business-identity";
import { einFingerprint, maskEin, normalizeEin } from "./ein-verification.js";

/**
 * Agente del EIN (OEC-104), lado API. La API normaliza y enmascara el EIN, calcula su huella
 * con la clave dedicada, busca duplicados y le da al agente solo datos enmascarados. Guarda la
 * huella, los últimos 4 dígitos y el informe. La firma del encargado (4 controles) va aparte.
 */

export const BUSINESS_IDENTITY_HASH_KEY_ENV = "SEMSE_BUSINESS_IDENTITY_HASH_KEY";

export function resolveBusinessIdentityHashKey(env: Record<string, string | undefined> = process.env): string | null {
  const value = env[BUSINESS_IDENTITY_HASH_KEY_ENV]?.trim();
  return value && value.length >= 32 ? value : null;
}

export type StoredBusinessIdentityCheck = {
  id: string;
  einLast4: string;
  verdict: BusinessIdentityReport["verdict"];
  report: BusinessIdentityReport;
  createdAt: Date;
};

export interface BusinessIdentityStore {
  /** Nombres legales normalizados ya revisados con esta huella, en el mismo tenant. */
  namesForEinHash(tenantId: string, einHash: string): Promise<string[]>;
  saveBusinessIdentityCheck(row: {
    tenantId: string;
    orgId: string;
    cycleId: string;
    einHash: string;
    einLast4: string;
    declaredLegalName: string;
    legalNameNormalized: string;
    documentLegalName: string | null;
    documentKind: EinDocumentKind | null;
    report: BusinessIdentityReport;
    createdByUserId: string;
  }): Promise<StoredBusinessIdentityCheck>;
}

export type PrepareBusinessIdentityInput = {
  tenantId: string;
  orgId: string;
  cycleId: string;
  actorUserId: string;
  ein: string;
  declaredLegalName: string;
  documentLegalName?: string | null;
  documentKind?: EinDocumentKind | null;
};

export type PrepareBusinessIdentityOutcome =
  | { ok: true; check: StoredBusinessIdentityCheck }
  | { ok: false; reason: "KEY_MISSING" | "EIN_FORMAT" | "EIN_PREFIX" };

export async function prepareBusinessIdentity(
  store: BusinessIdentityStore,
  hashKey: string | null,
  input: PrepareBusinessIdentityInput,
): Promise<PrepareBusinessIdentityOutcome> {
  if (!hashKey) return { ok: false, reason: "KEY_MISSING" };
  const normalized = normalizeEin(input.ein);
  if (!normalized.ok) return { ok: false, reason: normalized.reason };

  const einHash = einFingerprint(hashKey, normalized.ein);
  const legalNameNormalized = normalizeLegalName(input.declaredLegalName);
  const names = await store.namesForEinHash(input.tenantId, einHash);
  const conflictingNameCount = new Set(names.filter((name) => name !== legalNameNormalized)).size;
  const priorMatchingCount = names.filter((name) => name === legalNameNormalized).length;

  const report = runBusinessIdentityAgent({
    maskedEin: maskEin(normalized.ein),
    format: "pass",
    conflictingNameCount,
    priorMatchingCount,
    declaredLegalName: input.declaredLegalName,
    documentLegalName: input.documentLegalName ?? null,
    documentKind: input.documentKind ?? null,
  });

  const check = await store.saveBusinessIdentityCheck({
    tenantId: input.tenantId,
    orgId: input.orgId,
    cycleId: input.cycleId,
    einHash,
    einLast4: normalized.ein.last4,
    declaredLegalName: input.declaredLegalName.trim(),
    legalNameNormalized,
    documentLegalName: input.documentLegalName?.trim() || null,
    documentKind: input.documentKind ?? null,
    report,
    createdByUserId: input.actorUserId,
  });
  return { ok: true, check };
}
