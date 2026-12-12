/**
 * G4 (#1152) — identidades y obra sintéticas para el E2E del recorrido del piloto
 * Field Operations. Solo para la base desechable de un job de GitHub Actions (o una
 * copia local idéntica: 127.0.0.1:5433/semse con CI=true y opt-in explícito).
 * Nunca contra Railway ni producción. Las credenciales aleatorias existen solo en
 * este job y no se registran, ni se suben, ni se escriben en el repositorio.
 *
 * Lo que la web todavía no permite hacer (y por eso se siembra aquí, a la vista):
 *  - WORKER: cuenta con su primera membresía WORKER en la empresa. Es el resultado del
 *    registro por invitación (BO-03), que exige entrega por correo; en CI no hay buzón.
 *  - Obra con ubicación verificada y vínculo a un proyecto libre del trabajador: la API
 *    tiene PUT .../worksites/:id/location y POST .../bindings, pero no hay ruta BFF (hueco G1-N3).
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { appendFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

assert.equal(process.env.CI, "true", "Only CI (or an identical local disposable stack) may seed pilot E2E identities");
assert.equal(process.env.SEMSE_PILOT_E2E, "1", "Explicit pilot E2E opt-in is required");
assert.equal(process.env.NODE_ENV, "test", "Pilot E2E seed must run with NODE_ENV=test");
assert.ok(process.env.GITHUB_ENV, "GitHub environment file is required");
const url = new URL(process.env.DATABASE_URL ?? "");
assert.equal(url.hostname, "127.0.0.1", "Pilot E2E database must be localhost");
assert.equal(url.port, "5433", "Pilot E2E database must be on isolated port 5433");
assert.equal(url.pathname, "/semse", "Unexpected pilot E2E database");
assert.equal(process.env.RAILWAY_ENVIRONMENT, undefined, "Railway is not a pilot E2E seed target");
assert.equal(process.env.RAILWAY_ENVIRONMENT_NAME, undefined, "Railway is not a pilot E2E seed target");

// Obra ficticia (coordenadas arbitrarias) y radio de la geocerca.
const SITE = { latitude: 19.4326, longitude: -99.1332, radiusMeters: 150 };

const suffix = randomUUID().replaceAll("-", "").slice(0, 14);
const tenantId = "test_pilot_tenant_" + suffix;
const password = randomBytes(32).toString("base64url");
const salt = randomBytes(16);
const passwordHash = "s1$" + salt.toString("base64url") + "$" + scryptSync(password, salt, 64).toString("base64url");

const env = (key, value) => appendFileSync(process.env.GITHUB_ENV, `${key}=${value}\n`);
const prisma = new PrismaClient();

async function role(key) {
  return prisma.role.upsert({ where: { key }, update: {}, create: { key, name: key } });
}

async function org(name, type) {
  return prisma.org.create({
    data: { id: `test_pilot_org_${name}_${suffix}`, tenantId, type, name: `Piloto E2E ${name} ${suffix}` }
  });
}

async function user(name, orgId, roleKey) {
  const email = `qa-pilot-${name}-${suffix}@example.invalid`;
  const row = await prisma.user.create({
    data: {
      id: `test_pilot_user_${name}_${suffix}`,
      email,
      passwordHash,
      status: "active",
      verificationStatus: "verified"
    }
  });
  const r = await role(roleKey);
  await prisma.membership.create({ data: { userId: row.id, orgId, roleId: r.id, status: "ACTIVE" } });
  env(`SEMSE_PILOT_${name.toUpperCase()}_EMAIL`, email);
  env(`SEMSE_PILOT_${name.toUpperCase()}_ID`, row.id);
  return row;
}

try {
  await prisma.tenant.create({ data: { id: tenantId, slug: "test-pilot-" + suffix, name: "Ephemeral pilot E2E", status: "active" } });
  const company = await org("company", "client");
  const other = await org("other", "client");
  const personal = await org("newhire", "pro");

  const boss = await user("boss", company.id, "CLIENT"); // dueño: invita, gestiona y revisa
  await user("sup", company.id, "WORKER"); // supervisor (trabajador de la empresa): genera el parte diario
  const worker = await user("worker", company.id, "WORKER"); // ver cabecera: resultado de BO-03
  await user("newhire", personal.id, "PRO"); // cuenta existente que acepta una invitación
  await user("outsider", other.id, "CLIENT"); // otra empresa del mismo tenant

  const project = await prisma.freeProject.create({
    data: { tenantId, createdBy: worker.id, name: "Obra piloto E2E", location: "Obra ficticia", latitude: SITE.latitude, longitude: SITE.longitude, locationSource: "manual" }
  });
  const worksite = await prisma.worksite.create({
    data: {
      tenantId,
      orgId: company.id,
      name: "Obra piloto E2E",
      createdBy: boss.id,
      latitude: SITE.latitude,
      longitude: SITE.longitude,
      radiusMeters: SITE.radiusMeters,
      locationSource: "manual_pin",
      locationVerifiedAt: new Date(),
      locationVerifiedBy: boss.id
    }
  });
  await prisma.worksiteBinding.create({
    data: {
      tenantId,
      orgId: company.id,
      worksiteId: worksite.id,
      kind: "FREE_PROJECT",
      freeProjectId: project.id,
      activeTargetKey: `${tenantId}:FREE_PROJECT:${project.id}`,
      createdBy: boss.id
    }
  });

  env("SEMSE_PILOT_PASSWORD", password);
  env("SEMSE_PILOT_TENANT_ID", tenantId); // T-10: segundo paso con el tenant restringido (T-02)
  env("SEMSE_PILOT_COMPANY_ORG_ID", company.id);
  env("SEMSE_PILOT_OTHER_ORG_ID", other.id);
  env("SEMSE_PILOT_WORKSITE_ID", worksite.id);
  env("SEMSE_PILOT_FREE_PROJECT_ID", project.id);
  env("SEMSE_PILOT_SITE_LAT", String(SITE.latitude));
  env("SEMSE_PILOT_SITE_LNG", String(SITE.longitude));
  process.stdout.write("::add-mask::" + password + "\n");
  console.log("Pilot E2E: created 5 isolated identities, 3 orgs and 1 verified worksite; credentials redacted");
} finally {
  await prisma.$disconnect();
}
