/**
 * PROM-C8-ACT-001 — inventario y traslado de una organización a su tenant de piloto.
 * Runbook: docs/runbooks/PILOT_CIRCLE8_TENANT_ACTIVATION.md (pasos 1 y 3).
 *
 * Por defecto es SOLO LECTURA (transacción READ ONLY): imprime un informe JSON con conteos por
 * tabla, sin nombres, correos ni ids de personas. Nada cambia en la base.
 *
 *   tsx scripts/pilot-tenant-move.ts --org <orgId> --to <tenantId> [--report informe.json]
 *
 * El modo real exige el informe de un dry-run previo y lo vuelve a calcular dentro de la misma
 * transacción: si un solo conteo difiere o hay filas en conflicto, aborta sin escribir nada.
 *
 *   tsx scripts/pilot-tenant-move.ts --org <orgId> --to <tenantId> --apply --expect informe.json
 *
 * Qué mueve: Org.tenantId y, en cada modelo con tenantId y columna de organización, las filas del
 * tenant de origen cuyas columnas de organización apuntan a la org (o son nulas, si al menos una la
 * nombra). AuditLog NO se mueve (los históricos se preservan). Las sesiones activas de la org se
 * revocan para que el próximo inicio de sesión tome el tenant nuevo.
 *
 * Qué NO mueve y solo reporta: filas de modelos sin columna de organización (memoria de Prometeo por
 * usuario, notificaciones, evidencias, etc.). Se listan para que el propietario decida. Si alguna de
 * ellas está ligada a la org por una relación directa (p. ej. Evidence → Project de la org), se cuenta
 * en linkedNotMoved y el modo real ABORTA: esas filas quedarían en el tenant de origen.
 *
 * Reversión: el mismo comando con --to <tenant de origen> y el informe de su propio dry-run.
 * No crea el tenant de destino: debe existir (paso 2 del runbook, con OK aparte).
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";

type Tx = Prisma.TransactionClient;

export type TableCount = { model: string; table: string; orgColumns: string[]; move: number; conflict: number; elsewhere: number };
export type UserScopedCount = { model: string; table: string; rows: number };
export type LinkedCount = { model: string; table: string; via: string; rows: number };
export type MoveReport = {
  version: 1;
  orgId: string;
  sourceTenantId: string;
  targetTenantId: string;
  /** El dry-run del paso 1 puede correr antes de crear el tenant (paso 2); el modo real no. */
  targetTenantExists: boolean;
  /** Si es 1, Circle 8 ya está sola en su tenant y basta con restringir ese tenant (runbook, paso 1.2). */
  orgsInSourceTenant: number;
  /**
   * withOtherTenants: miembros con otra org cuyo tenant no es el de destino (antes de crearlo, eso
   * incluye las orgs del tenant de origen). primaryElsewhere: miembros cuya membresía ACTIVE más
   * antigua (la que usa el login) no es esta org; tras el traslado entrarían fuera del piloto.
   */
  members: { total: number; withOtherMemberships: number; withOtherTenants: number; primaryElsewhere?: number };
  activeSessions: number;
  movable: TableCount[];
  preservedAuditLog: number;
  userScopedNotMoved: UserScopedCount[];
  /** Filas sin columna de org pero ligadas a la org por una relación directa; no se mueven. */
  linkedNotMoved?: LinkedCount[];
  notAttributable: string[];
  totals: { move: number; conflict: number; elsewhere: number };
};

const ORG_COLUMN = /(^orgId$|OrgId$)/;
/** Se preservan en el tenant de origen (históricos) o se tratan aparte (sesiones). */
const EXCLUDED_MODELS = new Set(["AuditLog", "AuthSession", "Org", "Tenant", "TenantSettings"]);

type Link = { field: string; target: string; from: string[]; to: string[] };
type ModelMeta = { name: string; table: string; tenantColumn: string; orgColumns: string[]; userColumn?: string; links: Link[] };

function q(identifier: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) throw new Error(`identificador inesperado: ${identifier}`);
  return `"${identifier}"`;
}

export function tenantScopedModels(): ModelMeta[] {
  const out: ModelMeta[] = [];
  for (const model of Prisma.dmmf.datamodel.models) {
    const scalar = model.fields.filter((f) => f.kind === "scalar");
    const tenant = scalar.find((f) => f.name === "tenantId");
    if (!tenant) continue;
    const column = (f: (typeof scalar)[number]) => f.dbName ?? f.name;
    const user = scalar.find((f) => f.name === "userId") ?? scalar.find((f) => f.name === "workerId");
    out.push({
      links: relationLinks(model),
      name: model.name,
      table: model.dbName ?? model.name,
      tenantColumn: column(tenant),
      orgColumns: scalar.filter((f) => ORG_COLUMN.test(f.name)).map(column),
      userColumn: user ? column(user) : undefined
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

type DmmfModel = (typeof Prisma.dmmf.datamodel.models)[number];

function dbColumn(model: DmmfModel, field: string): string {
  const f = model.fields.find((x) => x.name === field);
  return f?.dbName ?? field;
}

/** Relaciones en las que este modelo tiene la clave foránea, con nombres de columna reales. */
function relationLinks(model: DmmfModel): Link[] {
  const byName = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
  const links: Link[] = [];
  for (const f of model.fields) {
    if (f.kind !== "object" || !f.relationFromFields?.length || !f.relationToFields?.length) continue;
    const target = byName.get(f.type);
    if (!target) continue;
    links.push({
      field: f.name,
      target: target.name,
      from: f.relationFromFields.map((c) => dbColumn(model, c)),
      to: f.relationToFields.map((c) => dbColumn(target, c))
    });
  }
  // Columnas «<modelo>Id» sin @relation (p. ej. JobIncident.jobId): se tratan como enlace a <Modelo>.id.
  const used = new Set(links.flatMap((l) => l.from));
  for (const f of model.fields) {
    if (f.kind !== "scalar" || !f.name.endsWith("Id") || f.name === "tenantId") continue;
    const column = f.dbName ?? f.name;
    if (used.has(column)) continue;
    const guess = f.name.slice(0, -2);
    const target = byName.get(guess.charAt(0).toUpperCase() + guess.slice(1));
    if (!target || !target.fields.some((x) => x.name === "id")) continue;
    links.push({ field: `${f.name} (sin FK)`, target: target.name, from: [column], to: [dbColumn(target, "id")] });
  }
  return links;
}

/** Modelos (con o sin tenantId) que tienen columna de org: sirven para atribuir filas hijas. */
function orgScopedParents(): Map<string, { table: string; orgColumns: string[] }> {
  const out = new Map<string, { table: string; orgColumns: string[] }>();
  for (const m of Prisma.dmmf.datamodel.models) {
    if (m.name === "Org") continue;
    const cols = m.fields.filter((f) => f.kind === "scalar" && ORG_COLUMN.test(f.name)).map((f) => f.dbName ?? f.name);
    if (cols.length > 0) out.set(m.name, { table: m.dbName ?? m.name, orgColumns: cols });
  }
  return out;
}

async function count(tx: Tx, sql: string, ...params: unknown[]): Promise<number> {
  const rows = await tx.$queryRawUnsafe<Array<{ n: bigint | number }>>(sql, ...params);
  return Number(rows[0]?.n ?? 0);
}

/** Condiciones SQL: alguna columna de org = $1 y ninguna apunta a otra org. */
function orgPredicates(orgColumns: string[]) {
  const any = orgColumns.map((c) => `${q(c)} = $1`).join(" OR ");
  const clean = orgColumns.map((c) => `(${q(c)} IS NULL OR ${q(c)} = $1)`).join(" AND ");
  return { any: `(${any})`, clean: `(${clean})` };
}

export async function buildReport(tx: Tx, orgId: string, targetTenantId: string, requireTarget = true): Promise<MoveReport> {
  const org = await tx.org.findUnique({ where: { id: orgId }, select: { tenantId: true } });
  if (!org) throw new Error("organización no encontrada");
  const target = await tx.tenant.findUnique({ where: { id: targetTenantId }, select: { id: true } });
  if (!target && requireTarget) throw new Error("el tenant de destino no existe (créalo antes: paso 2 del runbook)");
  if (org.tenantId === targetTenantId) throw new Error("la organización ya está en el tenant de destino");
  const source = org.tenantId;

  const memberships = await tx.membership.findMany({ where: { orgId }, select: { userId: true } });
  const memberIds = [...new Set(memberships.map((m) => m.userId))];
  const others = await tx.membership.findMany({
    where: { userId: { in: memberIds }, orgId: { not: orgId } },
    select: { userId: true, org: { select: { tenantId: true } } }
  });
  const active = await tx.membership.findMany({
    where: { userId: { in: memberIds }, status: "ACTIVE" },
    select: { userId: true, orgId: true },
    orderBy: { createdAt: "asc" }
  });
  const primary = new Map<string, string>();
  for (const m of active) if (!primary.has(m.userId)) primary.set(m.userId, m.orgId);
  const members = {
    total: memberIds.length,
    withOtherMemberships: new Set(others.map((o) => o.userId)).size,
    withOtherTenants: new Set(others.filter((o) => o.org.tenantId !== targetTenantId).map((o) => o.userId)).size,
    primaryElsewhere: memberIds.filter((id) => primary.get(id) !== orgId).length
  };
  const orgsInSourceTenant = await tx.org.count({ where: { tenantId: org.tenantId } });
  const activeSessions = await tx.authSession.count({ where: { tenantId: source, orgId, revokedAt: null } });
  const preservedAuditLog = await tx.auditLog.count({ where: { tenantId: source, orgId } });

  const movable: TableCount[] = [];
  const userScopedNotMoved: UserScopedCount[] = [];
  const linkedNotMoved: LinkedCount[] = [];
  const notAttributable: string[] = [];
  const parents = orgScopedParents();
  for (const m of tenantScopedModels()) {
    if (EXCLUDED_MODELS.has(m.name)) continue;
    const t = q(m.table);
    const tc = q(m.tenantColumn);
    if (m.orgColumns.length > 0) {
      const p = orgPredicates(m.orgColumns);
      movable.push({
        model: m.name,
        table: m.table,
        orgColumns: m.orgColumns,
        move: await count(tx, `SELECT count(*) AS n FROM ${t} WHERE ${tc} = $2 AND ${p.any} AND ${p.clean}`, orgId, source),
        conflict: await count(tx, `SELECT count(*) AS n FROM ${t} WHERE ${tc} = $2 AND ${p.any} AND NOT ${p.clean}`, orgId, source),
        elsewhere: await count(tx, `SELECT count(*) AS n FROM ${t} WHERE ${tc} <> $2 AND ${p.any}`, orgId, source)
      });
    } else if (m.userColumn && memberIds.length > 0) {
      const rows = await count(tx, `SELECT count(*) AS n FROM ${t} WHERE ${tc} = $1 AND ${q(m.userColumn)} = ANY($2::text[])`, source, memberIds);
      if (rows > 0) userScopedNotMoved.push({ model: m.name, table: m.table, rows });
    } else {
      const links = m.links.filter((l) => parents.has(l.target) || l.target === "Org");
      if (links.length === 0) {
        notAttributable.push(m.name);
        continue;
      }
      for (const l of links) {
        if (l.target === "Org") {
          const rows = await count(tx, `SELECT count(*) AS n FROM ${t} WHERE ${tc} = $2 AND ${q(l.from[0])} = $1`, orgId, source);
          if (rows > 0) linkedNotMoved.push({ model: m.name, table: m.table, via: `${l.field} → Org`, rows });
          continue;
        }
        const parent = parents.get(l.target)!;
        const on = l.from.map((c, i) => `c.${q(c)} = p.${q(l.to[i])}`).join(" AND ");
        const owned = parent.orgColumns.map((c) => `p.${q(c)} = $1`).join(" OR ");
        const rows = await count(
          tx,
          `SELECT count(*) AS n FROM ${t} c JOIN ${q(parent.table)} p ON ${on} WHERE c.${tc} = $2 AND (${owned})`,
          orgId,
          source
        );
        if (rows > 0) linkedNotMoved.push({ model: m.name, table: m.table, via: `${l.field} → ${l.target}`, rows });
      }
    }
  }
  const totals = movable.reduce(
    (acc, r) => ({ move: acc.move + r.move, conflict: acc.conflict + r.conflict, elsewhere: acc.elsewhere + r.elsewhere }),
    { move: 0, conflict: 0, elsewhere: 0 }
  );
  return {
    version: 1,
    orgId,
    sourceTenantId: source,
    targetTenantId,
    targetTenantExists: Boolean(target),
    orgsInSourceTenant,
    members,
    activeSessions,
    movable,
    preservedAuditLog,
    userScopedNotMoved,
    linkedNotMoved,
    notAttributable,
    totals
  };
}

/** Lo que debe coincidir entre el dry-run y el modo real (el resto es informativo). */
export function comparable(r: MoveReport) {
  return {
    orgId: r.orgId,
    sourceTenantId: r.sourceTenantId,
    targetTenantId: r.targetTenantId,
    movable: r.movable.map((m) => [m.model, m.move, m.conflict]),
    activeSessions: r.activeSessions
  };
}

export async function applyMove(prisma: PrismaClient, expected: MoveReport): Promise<MoveReport> {
  return prisma.$transaction(
    async (tx) => {
      const now = await buildReport(tx, expected.orgId, expected.targetTenantId);
      if (now.totals.conflict > 0) throw new Error(`hay ${now.totals.conflict} filas en conflicto: no se mueve nada`);
      const linked = (now.linkedNotMoved ?? []).reduce((n, l) => n + l.rows, 0);
      if (linked > 0) throw new Error(`hay ${linked} filas ligadas a la org sin columna de org (linkedNotMoved): no se mueve nada`);
      if (JSON.stringify(comparable(now)) !== JSON.stringify(comparable(expected))) {
        throw new Error("los conteos cambiaron desde el dry-run: no se mueve nada; repite el dry-run");
      }
      const source = now.sourceTenantId;
      for (const m of tenantScopedModels()) {
        if (EXCLUDED_MODELS.has(m.name) || m.orgColumns.length === 0) continue;
        const p = orgPredicates(m.orgColumns);
        const done = await tx.$executeRawUnsafe(
          `UPDATE ${q(m.table)} SET ${q(m.tenantColumn)} = $3 WHERE ${q(m.tenantColumn)} = $2 AND ${p.any} AND ${p.clean}`,
          now.orgId,
          source,
          now.targetTenantId
        );
        const want = now.movable.find((r) => r.model === m.name)?.move ?? 0;
        if (done !== want) throw new Error(`${m.name}: se esperaban ${want} filas y se movieron ${done}; se revierte todo`);
      }
      await tx.org.update({ where: { id: now.orgId }, data: { tenantId: now.targetTenantId } });
      await tx.authSession.updateMany({
        where: { tenantId: source, orgId: now.orgId, revokedAt: null },
        data: { status: "REVOKED", revokedAt: new Date() }
      });
      return now;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120_000 }
  );
}

export async function dryRun(prisma: PrismaClient, orgId: string, targetTenantId: string): Promise<MoveReport> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    return buildReport(tx, orgId, targetTenantId, false);
  });
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const orgId = arg("org");
  const to = arg("to");
  if (!orgId || !to) throw new Error("uso: --org <orgId> --to <tenantId> [--report f.json] [--apply --expect f.json]");
  const prisma = new PrismaClient();
  try {
    if (process.argv.includes("--apply")) {
      const expectPath = arg("expect");
      if (!expectPath) throw new Error("--apply exige --expect <informe del dry-run>");
      const expected = JSON.parse(await readFile(expectPath, "utf8")) as MoveReport;
      if (expected.orgId !== orgId || expected.targetTenantId !== to) throw new Error("el informe no corresponde a --org/--to");
      const result = await applyMove(prisma, expected);
      console.log(JSON.stringify({ applied: true, ...result }, null, 2));
    } else {
      const report = await dryRun(prisma, orgId, to);
      const out = JSON.stringify(report, null, 2);
      const reportPath = arg("report");
      if (reportPath) await writeFile(reportPath, out + "\n");
      console.log(out);
      console.error("DRY-RUN: nada se escribió en la base.");
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
