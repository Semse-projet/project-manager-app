import crypto from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException
} from "@nestjs/common";
import { hasPermission } from "../../common/rbac.js";
import { AuditService } from "../../infrastructure/audit/audit.service.js";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";

/**
 * T-06 — auditoría por organización y su exportación CSV con versión y SHA-256.
 * Spec: docs/specs/core/org-audit-export.spec.md (APPROVED 2026-12-11; Q1 = CLIENT y PRO).
 *
 * ADR-040: la autoridad sale de la Membership ACTIVE del actor en :orgId, nunca de
 * la org de la sesión. Solo se exportan filas con ese orgId (las legacy con orgId
 * nulo quedan fuera) y solo columnas sin datos personales adicionales.
 */

export const ORG_AUDIT_READ = "org:audit:read";
export const ORG_AUDIT_EXPORT_FORMAT = "org-audit-export/1";
export const ORG_AUDIT_EXPORTED_ACTION = "org.audit.exported";
export const ORG_AUDIT_MAX_RANGE_DAYS = 93;
export const ORG_AUDIT_MAX_EXPORT_ROWS = 50_000;
export const ORG_AUDIT_COLUMNS = ["occurredAt", "action", "entityType", "entityId", "actorUserId", "requestId"] as const;

export type OrgAuditActor = { tenantId: string; orgId: string; userId: string; roles: string[] };

export type OrgAuditRow = {
  id: string;
  occurredAt: string;
  action: string;
  entityType: string;
  entityId: string;
  actorUserId: string;
  requestId: string | null;
};

type DbRow = {
  id: string;
  occurredAt: Date;
  action: string;
  entityType: string;
  entityId: string;
  actorUserId: string | null;
  afterJson: unknown;
};

export function parseAuditRange(from: unknown, to: unknown, now = new Date()): { from: Date; to: Date } {
  const end = typeof to === "string" && to.length > 0 ? new Date(to) : now;
  const start =
    typeof from === "string" && from.length > 0
      ? new Date(from)
      : new Date(end.getTime() - 30 * 24 * 3600 * 1000);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new BadRequestException("Rango de fechas inválido");
  }
  if (start.getTime() > end.getTime()) {
    throw new BadRequestException("'from' no puede ser posterior a 'to'");
  }
  if (end.getTime() - start.getTime() > ORG_AUDIT_MAX_RANGE_DAYS * 24 * 3600 * 1000) {
    throw new BadRequestException(`El rango máximo es de ${ORG_AUDIT_MAX_RANGE_DAYS} días`);
  }
  return { from: start, to: end };
}

/** Escapa un campo CSV y neutraliza fórmulas (=, +, -, @, tab, CR) al abrir en hojas de cálculo. */
export function csvField(value: string | null | undefined): string {
  let text = value ?? "";
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  if (/[",\n\r]/.test(text)) text = '"' + text.replaceAll('"', '""') + '"';
  return text;
}

/** Cuerpo CSV (cabecera de columnas + filas). El SHA-256 se calcula sobre este cuerpo. */
export function buildAuditCsvBody(rows: OrgAuditRow[]): string {
  const lines = [ORG_AUDIT_COLUMNS.join(",")];
  for (const row of rows) {
    lines.push(ORG_AUDIT_COLUMNS.map((column) => csvField(row[column])).join(","));
  }
  return lines.join("\n") + "\n";
}

export function sha256Hex(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function requestIdOf(afterJson: unknown): string | null {
  const value = (afterJson as { requestId?: unknown } | null)?.requestId;
  return typeof value === "string" ? value : null;
}

function toRow(row: DbRow): OrgAuditRow {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    actorUserId: row.actorUserId ?? "system",
    requestId: requestIdOf(row.afterJson)
  };
}

@Injectable()
export class OrgAuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  /** 404 si la org no existe en el tenant del actor; 403 sin Membership ACTIVE con el permiso. */
  async requireAuditReader(actor: OrgAuditActor, orgId: string): Promise<void> {
    const org = await this.prisma.org.findFirst({ where: { id: orgId, tenantId: actor.tenantId }, select: { id: true } });
    if (!org) {
      throw new NotFoundException();
    }
    const memberships = await this.prisma.membership.findMany({
      where: { userId: actor.userId, orgId, status: "ACTIVE" },
      include: { role: true }
    });
    if (!hasPermission(memberships.map((m) => m.role.key), ORG_AUDIT_READ)) {
      throw new ForbiddenException();
    }
  }

  private where(actor: OrgAuditActor, orgId: string, range: { from: Date; to: Date }) {
    return { tenantId: actor.tenantId, orgId, occurredAt: { gte: range.from, lte: range.to } };
  }

  async list(actor: OrgAuditActor, orgId: string, input: { from?: unknown; to?: unknown; limit?: unknown; cursor?: unknown }) {
    await this.requireAuditReader(actor, orgId);
    const range = parseAuditRange(input.from, input.to);
    const limit = Math.min(Math.max(Number(input.limit) || 100, 1), 200);
    const cursor = typeof input.cursor === "string" && input.cursor.length > 0 ? input.cursor : undefined;
    const rows = (await this.prisma.auditLog.findMany({
      where: this.where(actor, orgId, range),
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, occurredAt: true, action: true, entityType: true, entityId: true, actorUserId: true, afterJson: true }
    })) as DbRow[];
    const page = rows.slice(0, limit).map(toRow);
    return {
      items: page,
      nextCursor: rows.length > limit ? page[page.length - 1]?.id ?? null : null,
      range: { from: range.from.toISOString(), to: range.to.toISOString() }
    };
  }

  async exportCsv(actor: OrgAuditActor, orgId: string, input: { from?: unknown; to?: unknown; requestId: string }) {
    await this.requireAuditReader(actor, orgId);
    const range = parseAuditRange(input.from, input.to);
    const rows = (await this.prisma.auditLog.findMany({
      where: this.where(actor, orgId, range),
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take: ORG_AUDIT_MAX_EXPORT_ROWS + 1,
      select: { id: true, occurredAt: true, action: true, entityType: true, entityId: true, actorUserId: true, afterJson: true }
    })) as DbRow[];
    if (rows.length > ORG_AUDIT_MAX_EXPORT_ROWS) {
      throw new UnprocessableEntityException(`Más de ${ORG_AUDIT_MAX_EXPORT_ROWS} filas: reduce el rango`);
    }
    const body = buildAuditCsvBody(rows.map(toRow));
    const sha256 = sha256Hex(body);
    const generatedAt = new Date().toISOString();
    const header = [
      `# format: ${ORG_AUDIT_EXPORT_FORMAT}`,
      `# orgId: ${orgId}`,
      `# from: ${range.from.toISOString()}`,
      `# to: ${range.to.toISOString()}`,
      `# generatedAt: ${generatedAt}`,
      `# rows: ${rows.length}`,
      `# sha256: ${sha256}`
    ].join("\n");

    await this.audit.append({
      tenantId: actor.tenantId,
      orgId,
      actorUserId: actor.userId,
      action: ORG_AUDIT_EXPORTED_ACTION,
      entityType: "org",
      entityId: orgId,
      requestId: input.requestId,
      timestamp: generatedAt,
      afterJson: {
        format: ORG_AUDIT_EXPORT_FORMAT,
        from: range.from.toISOString(),
        to: range.to.toISOString(),
        rows: rows.length,
        sha256
      }
    });

    return {
      filename: `auditoria-${orgId}-${range.from.toISOString().slice(0, 10)}-${range.to.toISOString().slice(0, 10)}.csv`,
      content: header + "\n" + body,
      sha256,
      rows: rows.length
    };
  }
}
