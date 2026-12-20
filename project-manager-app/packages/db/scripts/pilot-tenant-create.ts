/**
 * PROM-C8-ACT-001, paso 2 del runbook PILOT_CIRCLE8_TENANT_ACTIVATION: crear el tenant VACÍO del piloto.
 *
 *   tsx scripts/pilot-tenant-create.ts --id tenant_pilot_circle8 --slug pilot-circle8 --name "Piloto Circle 8"
 *
 * Solo crea una fila Tenant (status active). No mueve organizaciones, no toca datos ni variables.
 * Idempotente: si el tenant ya existe y sigue vacío, no hace nada; si existe con organizaciones, falla.
 * Imprime la verificación: organizaciones, membresías y sesiones en ese tenant (deben ser 0).
 * Reversión: borrar la fila mientras siga vacía (el script lo comprueba con --verify).
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export async function tenantContents(prisma: PrismaClient, id: string) {
  const [orgs, sessions, auditLogs] = await Promise.all([
    prisma.org.count({ where: { tenantId: id } }),
    prisma.authSession.count({ where: { tenantId: id } }),
    prisma.auditLog.count({ where: { tenantId: id } })
  ]);
  return { orgs, sessions, auditLogs };
}

export async function createEmptyTenant(prisma: PrismaClient, input: { id: string; slug: string; name: string }) {
  const existing = await prisma.tenant.findUnique({ where: { id: input.id }, select: { id: true, slug: true, status: true } });
  if (existing) {
    const contents = await tenantContents(prisma, input.id);
    if (contents.orgs > 0) throw new Error(`el tenant ${input.id} ya existe y tiene ${contents.orgs} organizaciones`);
    return { created: false, tenant: existing, contents };
  }
  const tenant = await prisma.tenant.create({
    data: { id: input.id, slug: input.slug, name: input.name, status: "active" },
    select: { id: true, slug: true, status: true }
  });
  return { created: true, tenant, contents: await tenantContents(prisma, input.id) };
}

async function main() {
  const id = arg("id");
  if (!id) throw new Error('uso: --id <tenantId> [--slug <slug> --name "<nombre>"] [--verify]');
  const prisma = new PrismaClient();
  try {
    if (process.argv.includes("--verify")) {
      const tenant = await prisma.tenant.findUnique({ where: { id }, select: { id: true, slug: true, status: true } });
      console.log(JSON.stringify({ tenant, contents: tenant ? await tenantContents(prisma, id) : null }, null, 2));
      return;
    }
    const slug = arg("slug");
    const name = arg("name");
    if (!slug || !name) throw new Error("crear exige --slug y --name");
    console.log(JSON.stringify(await createEmptyTenant(prisma, { id, slug, name }), null, 2));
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
