/**
 * Source PDFs of a BuildOps plan, kept from before a job (and so an Evidence record) can exist.
 *
 * Evidence needs a project and a job; an estimate usually starts earlier. Same pattern as the intake photos: the
 * file goes to the evidence storage at once, the plan keeps a reference to it, and promoting the approved plan
 * registers it as Evidence. References live in `sourceToolInput.sourceDocuments`, so no migration is needed.
 *
 * That column is partly client-written, so the key is reserved: `withoutSourceDocuments` drops it when a plan is
 * created and only `attachSourceDocument` adds to it, after the server itself has read the file.
 * No imports, so it can be tested alone.
 */
export const SOURCE_DOCUMENTS_KEY = "sourceDocuments";
export const MAX_SOURCE_DOCUMENTS = 3;
export const MAX_SOURCE_DOCUMENT_BYTES = 50 * 1024 * 1024;

export type BuildOpsSourceDocument = {
  key: string;
  filename: string | null;
  sizeBytes: number;
  /** SHA-256 the server computed when the document was attached. */
  sha256: string;
  attachedByUserId: string;
  attachedAt: string;
};

export type SourceDocumentErrorCode = "INVALID" | "NOT_FOUND" | "CONFLICT";
export class SourceDocumentError extends Error {
  readonly code: SourceDocumentErrorCode;
  constructor(code: SourceDocumentErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export function withoutSourceDocuments(input: Record<string, unknown>): Record<string, unknown> {
  const { [SOURCE_DOCUMENTS_KEY]: _dropped, ...rest } = input;
  return rest;
}

/** Tolerant read: a malformed entry is ignored, never trusted. */
export function readSourceDocuments(sourceToolInput: unknown): BuildOpsSourceDocument[] {
  const list = record(sourceToolInput)[SOURCE_DOCUMENTS_KEY];
  if (!Array.isArray(list)) return [];
  return list.filter((raw): raw is BuildOpsSourceDocument => {
    const d = record(raw);
    return typeof d.key === "string" && d.key !== "" && (d.filename === null || typeof d.filename === "string")
      && typeof d.sizeBytes === "number" && typeof d.sha256 === "string" && /^[0-9a-f]{64}$/.test(d.sha256)
      && typeof d.attachedByUserId === "string" && d.attachedByUserId !== "" && typeof d.attachedAt === "string";
  });
}

/** Recomputing a plan replaces `sourceToolInput`; its documents must survive that. */
export function carrySourceDocuments(previous: unknown, next: Record<string, unknown>): Record<string, unknown> {
  const documents = readSourceDocuments(previous);
  const clean = withoutSourceDocuments(next);
  return documents.length > 0 ? { ...clean, [SOURCE_DOCUMENTS_KEY]: documents } : clean;
}

export type SourceDocumentPlan = {
  sourceToolInput: unknown;
  clientPlanApprovalStatus: string;
  legacyPromotionStatus: string;
  updatedAt: Date;
};

export async function attachSourceDocument(input: {
  tenantId: string;
  userId: string;
  body: unknown;
  now: Date;
  /** The plan, already limited to what the caller may change; null when there is none. */
  findPlan: () => Promise<SourceDocumentPlan | null>;
  /** True when the file already belongs to another organization: it then looks missing. */
  ownedElsewhere: (key: string) => Promise<boolean>;
  stat: (key: string) => Promise<{ exists: boolean; sizeBytes: number }>;
  read: (key: string) => Promise<Uint8Array>;
  sha256: (bytes: Uint8Array) => string;
  /** Saves only if the plan has not changed since `updatedAt`; false when it has. */
  save: (sourceToolInput: Record<string, unknown>, updatedAt: Date) => Promise<boolean>;
}): Promise<BuildOpsSourceDocument[]> {
  const { key, filename } = record(input.body);
  const prefix = `tenants/${input.tenantId}/evidence/`;
  // Exactly the shape the upload plan produces: one file directly under this tenant's evidence folder.
  if (typeof key !== "string" || !key.startsWith(prefix) || !/^[A-Za-z0-9][A-Za-z0-9_-]*\.pdf$/.test(key.slice(prefix.length)))
    throw new SourceDocumentError("INVALID", "key must be an uploaded PDF of this tenant");
  if (filename !== undefined && filename !== null && (typeof filename !== "string" || filename.length > 300))
    throw new SourceDocumentError("INVALID", "filename must be text of up to 300 characters");

  // Access first: nothing about the file is revealed to someone who cannot change the plan.
  const plan = await input.findPlan();
  if (!plan) throw new SourceDocumentError("NOT_FOUND", "BuildOps project not found");
  if (plan.clientPlanApprovalStatus === "approved" || plan.legacyPromotionStatus === "promoting" || plan.legacyPromotionStatus === "promoted")
    throw new SourceDocumentError("CONFLICT", "The plan is already approved; its source documents can no longer change");
  const current = readSourceDocuments(plan.sourceToolInput);
  if (current.some((d) => d.key === key)) return current;
  if (current.length >= MAX_SOURCE_DOCUMENTS) throw new SourceDocumentError("CONFLICT", `A plan can have up to ${MAX_SOURCE_DOCUMENTS} source documents`);

  if (await input.ownedElsewhere(key)) throw new SourceDocumentError("NOT_FOUND", "Uploaded file not found");
  const { exists, sizeBytes } = await input.stat(key);
  if (!exists) throw new SourceDocumentError("NOT_FOUND", "Uploaded file not found");
  if (sizeBytes > MAX_SOURCE_DOCUMENT_BYTES) throw new SourceDocumentError("INVALID", "The PDF is larger than 50 MB");
  const bytes = await input.read(key);
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") throw new SourceDocumentError("INVALID", "The file content is not a PDF");
  const sha256 = input.sha256(bytes);
  if (current.some((d) => d.sha256 === sha256)) throw new SourceDocumentError("CONFLICT", "This PDF is already attached to the plan");

  const documents = [...current, {
    key, filename: typeof filename === "string" && filename.trim() !== "" ? filename.trim() : null,
    sizeBytes: bytes.byteLength, sha256, attachedByUserId: input.userId, attachedAt: input.now.toISOString(),
  }];
  if (!(await input.save({ ...record(plan.sourceToolInput), [SOURCE_DOCUMENTS_KEY]: documents }, plan.updatedAt)))
    throw new SourceDocumentError("CONFLICT", "The plan changed at the same time, please retry");
  return documents;
}

/** What promoting the plan writes to Evidence for each source document. */
export function sourceDocumentEvidence(input: {
  buildOpsProjectId: string;
  sourceToolInput: unknown;
  promotedAt: string;
  promotedByUserId: string;
}): Array<{ bucketKey: string; kind: "DOCUMENT"; uploadedById: string; metadataJson: Record<string, unknown> }> {
  return readSourceDocuments(input.sourceToolInput).map((d) => ({
    bucketKey: d.key,
    kind: "DOCUMENT" as const,
    uploadedById: d.attachedByUserId,
    metadataJson: {
      source: "buildops_source_document",
      buildOpsProjectId: input.buildOpsProjectId,
      ...(d.filename ? { filename: d.filename } : {}),
      sizeBytes: d.sizeBytes,
      sha256AtAttach: d.sha256,
      attachedAt: d.attachedAt,
      promotedAt: input.promotedAt,
      promotedByUserId: input.promotedByUserId,
    },
  }));
}
