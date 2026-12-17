/**
 * INC-C8-MAIL-001: el correo del 17-12-2026 a Circle 8 salió con 0 trabajadores, 0 horas y botón de
 * aprobar. Estas pruebas reproducen el caso con datos ficticios (nombres y empresa de ejemplo) y
 * fijan las reglas nuevas: la ausencia de registros no es cero horas, una planilla incompleta no se
 * aprueba, el historial móvil de tres planillas, las correcciones versionadas y los enlaces.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  actOnOwnerLink,
  cycleCoverage,
  prepareNewCycle,
  previewCycleEmail,
  previewOwnerLink,
  reopenTimesheet,
  sendCycleEmail,
} from "../dist/modules/labor-engine/owner-review/owner-review-flow.js";
import { appendLedgerEntry } from "../dist/modules/labor-engine/owner-review/owner-review-ledger.js";
import { manualHoursToManifestEntry, parseManualHours } from "../dist/modules/labor-engine/owner-review/crew-manual-hours.js";
import { buildTimesheetManifest } from "../dist/modules/labor-engine/owner-review/reconciliation-manifest.js";
import { computeTimesheetCoverage, hasBlockingIncompleteness } from "../dist/modules/labor-engine/owner-review/timesheet-coverage.js";
import { redactLinkTokens, timesheetCsv, parseManifestJsonl } from "../dist/modules/labor-engine/owner-review/timesheet-readable.js";
import { issueOwnerLink } from "../dist/modules/labor-engine/owner-review/owner-approval-link.js";

type AnyRecord = Record<string, any>;
const BASE = "https://app.example.com";
const TZ = "America/New_York";
const WORKERS = ["w-a", "w-b", "w-c"];
const NAMES: Record<string, string> = { "crew-worker:w-a": "Trabajador A", "crew-worker:w-b": "Trabajador B", "crew-worker:w-c": "Trabajador C" };
// Jueves 17-12-2026 a las 18:00 UTC (13:00 ET): después del correo de las 12:00.
const NOW = new Date("2026-12-17T18:00:00.000Z");

/** Almacén en memoria con las mismas reglas que el repositorio: versión esperada y enlaces de un solo uso. */
export class MemoryStore {
  cycles = new Map<string, AnyRecord>();
  links: AnyRecord[] = [];
  ledger = new Map<string, AnyRecord[]>();
  entries: AnyRecord[] = [];
  failNextCommit = false;
  seq = 0;
  notices: AnyRecord[] = [];
  referrals: AnyRecord[] = [];
  snapshots: AnyRecord[] = [];
  workers: AnyRecord[] = [];
  declarations: AnyRecord[] = [];

  addCycle(cycleDate: string, now: Date, plan = [{ day: "2026-12-18", start: "07:00" }, { day: "2026-12-21", start: "07:00" }]) {
    const prepared = prepareNewCycle({ cycleDate, plan }, now);
    assert.equal(prepared.ok, true);
    const id = `cycle_${cycleDate}`;
    this.cycles.set(id, {
      id,
      tenantId: "t1",
      orgId: "o1",
      crewId: "crew1",
      crewLabel: "Cuadrilla Demo",
      orgName: "Constructora Demo",
      managerName: "Ana",
      cycleDate,
      timeZone: "America/New_York",
      ownerEmail: "owner@example.com",
      ownerFirstName: "Alex",
      status: "OPEN",
      progress: (prepared as AnyRecord).progress,
      version: 0,
      manifest: null,
      sentCount: 0,
      nextSendAt: (prepared as AnyRecord).firstSendAt,
      returnReason: null,
      createdByUserId: "mgr1",
      invitation: null,
    });
    this.ledger.set(id, []);
    return id;
  }

  private append(cycleId: string, events: AnyRecord[]) {
    const chain = this.ledger.get(cycleId) as AnyRecord[];
    for (const event of events) chain.push(appendLedgerEntry(chain as never, { ...event, cycleId } as never));
  }

  async getCycle(id: string) {
    const row = this.cycles.get(id);
    return row ? structuredClone(row) : null;
  }
  async previousPendingCycles(cycle: AnyRecord) {
    return [...this.cycles.values()]
      .filter(
        (row) =>
          row.crewId === cycle.crewId &&
          row.ownerEmail === cycle.ownerEmail &&
          row.status === "OPEN" &&
          row.cycleDate < cycle.cycleDate &&
          row.manifest &&
          !row.progress.paused &&
          row.progress.timesheet.some((day: AnyRecord) => day.state === "PENDING"),
      )
      .sort((a, b) => a.cycleDate.localeCompare(b.cycleDate))
      .slice(0, 4)
      .map((row) => structuredClone(row));
  }
  async findLinkByTokenHash(hash: string) {
    const row = this.links.find((link) => link.tokenHash === hash);
    return row ? { ...row } : null;
  }
  async loadTimesheetEntries(_cycle: AnyRecord, from: Date, to: Date) {
    return this.entries.filter((row) => row.startedAt >= from && row.startedAt < to).map((row) => ({ ...row }));
  }
  async authorityGrant() {
    return null;
  }
  async commitSend(commits: AnyRecord[]) {
    if (this.failNextCommit) {
      this.failNextCommit = false;
      return false;
    }
    for (const commit of commits) if (this.cycles.get(commit.cycleId)?.version !== commit.expectedVersion) return false;
    for (const commit of commits) {
      const row = this.cycles.get(commit.cycleId) as AnyRecord;
      Object.assign(row, {
        version: row.version + 1,
        sentCount: commit.sendSeq + 1,
        progress: commit.progress,
        status: commit.status,
        nextSendAt: commit.nextSendAt,
        manifest: commit.manifest ?? row.manifest,
      });
      for (const link of this.links) {
        if (link.cycleId === commit.cycleId && link.sendSeq < commit.sendSeq && !link.usedAt && !link.revokedAt) link.revokedAt = commit.sentAt;
      }
      for (const link of commit.links) this.links.push({ ...link, id: `link_${(this.seq += 1)}` });
      if (commit.snapshot) {
        if (this.snapshots.some((row) => row.cycleId === commit.cycleId && row.sendSeq === commit.snapshot.sendSeq)) return false;
        this.snapshots.push(Object.freeze({ cycleId: commit.cycleId, ...commit.snapshot }));
      }
      if (commit.referral) this.referrals.push({ ...commit.referral.record, orgId: commit.referral.orgId, crewId: commit.referral.crewId });
      this.append(commit.cycleId, commit.events);
    }
    return true;
  }
  async commitDecision(input: AnyRecord) {
    const link = this.links.find((candidate) => candidate.id === input.linkId);
    const row = this.cycles.get(input.cycleId) as AnyRecord;
    if (!link || link.usedAt || link.revokedAt || row.version !== input.expectedVersion) return false;
    link.usedAt = input.usedAt;
    Object.assign(row, { version: row.version + 1, progress: input.progress, status: input.status, nextSendAt: input.nextSendAt });
    if (input.returnReason !== null) row.returnReason = input.returnReason;
    this.append(input.cycleId, input.events);
    return true;
  }
  async commitManagerChange(input: AnyRecord) {
    const row = this.cycles.get(input.cycleId) as AnyRecord;
    if (row.version !== input.expectedVersion) return false;
    Object.assign(row, { version: row.version + 1, progress: input.progress, nextSendAt: input.nextSendAt, ...(input.status ? { status: input.status } : {}) });
    this.append(input.cycleId, input.events);
    return true;
  }
  private useLink(linkId: string, usedAt: Date) {
    const link = this.links.find((candidate) => candidate.id === linkId);
    if (!link || link.usedAt || link.revokedAt) return false;
    link.usedAt = usedAt;
    return true;
  }
  async openManagerNotices(cycleId: string, limit: number) {
    return this.notices
      .filter((notice) => notice.cycleId === cycleId && notice.author === "MANAGER" && !notice.acknowledgedAt)
      .slice(0, limit)
      .map((notice) => ({ id: notice.id, body: notice.body, createdAt: notice.createdAt }));
  }
  async findNotice(id: string) {
    const notice = this.notices.find((candidate) => candidate.id === id);
    return notice ? { ...notice } : null;
  }
  async commitNoticeAck(input: AnyRecord) {
    if (!this.useLink(input.linkId, input.usedAt)) return false;
    const notice = this.notices.find((candidate) => candidate.id === input.noticeId);
    if (notice && !notice.acknowledgedAt) notice.acknowledgedAt = input.usedAt;
    this.append(input.cycleId, input.events);
    return true;
  }
  async commitOwnerNotice(input: AnyRecord) {
    if (!this.useLink(input.linkId, input.usedAt)) return false;
    this.notices.push({ id: input.noticeId, cycleId: input.cycleId, author: "OWNER", body: input.body, createdAt: input.usedAt, acknowledgedAt: null });
    this.append(input.cycleId, input.events);
    return true;
  }
  async commitManagerNotice(input: AnyRecord) {
    this.notices.push({ id: input.noticeId, cycleId: input.cycleId, author: "MANAGER", body: input.body, createdAt: input.createdAt, acknowledgedAt: null });
    this.append(input.cycleId, input.events);
    return true;
  }
  async referralsForContact(tenantId: string, contactHash: string) {
    return this.referrals.filter((row) => row.tenantId === tenantId && row.contactHash === contactHash).map((row) => ({ ...row }));
  }
  async findReferralByTokenHash(hash: string) {
    const row = this.referrals.find((candidate) => candidate.tokenHash === hash);
    return row ? { ...row, orgName: "Constructora Demo", workerName: "Beto" } : null;
  }
  async commitReferralResponse(input: AnyRecord) {
    const row = this.referrals.find((candidate) => candidate.id === input.id);
    if (!row || row.status !== "SENT") return false;
    Object.assign(row, { status: input.status, respondedAt: input.respondedAt });
    return true;
  }
  async recordDelivery(input: AnyRecord) {
    const row = this.cycles.get(input.cycleId) as AnyRecord;
    const current = input.expectedVersion === undefined || row.version === input.expectedVersion;
    if (input.nextSendAt !== undefined && current) row.nextSendAt = input.nextSendAt;
    this.append(input.cycleId, input.events);
  }
  async expectedWorkers() {
    return this.workers.map((worker) => ({ ...worker }));
  }
  async dayDeclarations(_cycle: AnyRecord, fromDay: string, toDay: string) {
    return this.declarations.filter((row) => row.dayKey >= fromDay && row.dayKey <= toDay).map((row) => ({ ...row }));
  }
  async recentCycles(cycle: AnyRecord, limit: number) {
    return [...this.cycles.values()]
      .filter((row) => row.crewId === cycle.crewId && row.ownerEmail === cycle.ownerEmail && row.cycleDate < cycle.cycleDate)
      .sort((a, b) => b.cycleDate.localeCompare(a.cycleDate))
      .slice(0, limit)
      .map((row) => structuredClone(row));
  }
}

function setup(options: { deliver?: boolean } = {}) {
  const store = new MemoryStore();
  store.workers = WORKERS.map((id) => ({ workerRef: `crew-worker:${id}`, displayName: NAMES[`crew-worker:${id}`], fromDay: "2026-11-01", toDay: null }));
  const sent: AnyRecord[] = [];
  const mailer = {
    async send(input: AnyRecord) {
      sent.push(input);
      return options.deliver === false ? { sent: false, error: "provider down" } : { sent: true, provider: "test" };
    },
  };
  for (const cycle of [] as string[]) void cycle;
  return { store, sent, deps: { store, mailer, webBaseUrl: BASE } };
}

/** Jornada de 8:00 a 18:00 ET sin descanso: 10 horas, como declaró el encargado. */
function tenHours(store: MemoryStore, worker: string, day: string, now = NOW) {
  const parsed = parseManualHours({ date: day, start: "08:00", end: "18:00", breakMinutes: 0 }, TZ, now);
  assert.equal(parsed.ok, true, `jornada ${day}`);
  store.entries.push(manualHoursToManifestEntry({ id: `${worker}-${day}`, rosterWorkerId: worker, ...(parsed as AnyRecord).value }));
}

function tokenFor(html: string, label: string, nth = 0): string {
  const pattern = new RegExp(`href="${BASE}/owner-review#t=([A-Za-z0-9_-]+)"[^>]*>${label}<`, "g");
  const matches = [...html.matchAll(pattern)];
  assert.ok(matches[nth], `link "${label}" #${nth}`);
  return matches[nth][1];
}

function hasLink(html: string, label: string): boolean {
  return new RegExp(`>${label}<`).test(html);
}

function englishCycle(store: MemoryStore, cycleDate: string, now: Date, plan: AnyRecord[] = []) {
  const id = store.addCycle(cycleDate, now, plan as never);
  Object.assign(store.cycles.get(id) as AnyRecord, { locale: "en", orgName: "Demo Builders", managerName: "Demo Builders", ownerFirstName: "Owner" });
  return id;
}

// ── AC-01 / AC-02: reproducción y regla "faltante no es cero" ────────────────

test("AC-01: un corte vacío ya no sale 'completo' (antes: complete=true y botón de aprobar)", () => {
  const manifest = buildTimesheetManifest({
    tenantId: "t1",
    orgId: "o1",
    crewRef: "crew1",
    timeZone: TZ,
    periodFrom: new Date("2026-12-10T05:00:00.000Z"),
    periodTo: new Date("2026-12-17T04:59:59.999Z"),
    cutAt: NOW,
    entries: [],
  });
  assert.equal(manifest.header.rowCount, 0);
  assert.equal(manifest.header.complete, false);
  assert.deepEqual(manifest.header.incompleteReasons, ["NO_RECORDS"]);
  assert.equal(hasBlockingIncompleteness(manifest.header.incompleteReasons), true);
});

test("AC-01: el correo de una semana sin registros no ofrece aprobar y dice que falta información", async () => {
  const { store, sent, deps } = setup();
  const id = englishCycle(store, "2026-12-17", new Date("2026-12-17T15:00:00.000Z"));
  const outcome = (await sendCycleEmail(deps, id, NOW)) as AnyRecord;
  assert.equal(outcome.ok, true);
  const mail = sent[0];
  assert.equal(mail.subject, "Timesheet and plan for Demo Builders, week of 2026-12-17");
  assert.equal(hasLink(mail.html, "Approve the timesheet"), false, "sin botón de aprobar");
  assert.equal(hasLink(mail.html, "Send back with a comment"), true);
  assert.match(mail.text, /does NOT mean nobody worked/);
  assert.match(mail.text, /No work plan has been confirmed/);
  assert.equal(store.links.some((link) => link.action === "timesheet.approve"), false, "ni siquiera se emite el enlace");
});

test("AC-02: el barrido automático retiene una planilla sin ningún registro y lo deja en el registro", async () => {
  const { store, sent, deps } = setup();
  const id = englishCycle(store, "2026-12-17", new Date("2026-12-17T15:00:00.000Z"));
  (store.cycles.get(id) as AnyRecord).nextSendAt = new Date("2026-12-17T17:00:00.000Z");
  const outcome = await sendCycleEmail(deps, id, NOW, { scheduled: true });
  assert.deepEqual(outcome, { ok: false, reason: "HELD_INCOMPLETE" });
  assert.equal(sent.length, 0, "no sale correo");
  assert.equal((store.cycles.get(id) as AnyRecord).nextSendAt, null, "no se reprograma solo");
  assert.deepEqual(store.ledger.get(id)?.map((entry: AnyRecord) => entry.eventName), ["owner_review.send_held_incomplete"]);
});

test("AC-02: estados de cobertura: sin registros, incompleta, cero confirmado y completa; las horas mandan sobre una declaración", () => {
  const days = ["2026-12-14", "2026-12-15"];
  const expectedWorkers = [{ workerRef: "a", displayName: "A" }, { workerRef: "b", displayName: "B" }];
  assert.equal(computeTimesheetCoverage({ days, expectedWorkers, entries: [], declarations: [] }).state, "NO_RECORDS");
  const partial = computeTimesheetCoverage({ days, expectedWorkers, entries: [{ workerRef: "a", dayKey: "2026-12-14", workedSeconds: 3600 }], declarations: [] });
  assert.equal(partial.state, "INCOMPLETE");
  assert.equal(partial.missingWorkerDays, 3);
  const zero = computeTimesheetCoverage({ days, expectedWorkers, entries: [], declarations: days.map((day, i) => ({ id: `d${i}`, dayKey: day, kind: "REST" as const, workerRef: null })) });
  assert.equal(zero.state, "CONFIRMED_ZERO");
  const mixed = computeTimesheetCoverage({
    days,
    expectedWorkers,
    entries: [{ workerRef: "a", dayKey: "2026-12-14", workedSeconds: 7200 }],
    declarations: [
      { id: "d1", dayKey: "2026-12-14", kind: "REST", workerRef: null },
      { id: "d2", dayKey: "2026-12-15", kind: "REST", workerRef: null },
    ],
  });
  assert.equal(mixed.state, "COMPLETE");
  assert.equal(mixed.workers[0].days[0].state, "WORKED", "las horas registradas nunca se esconden detrás de un descanso");
  assert.equal(mixed.workers[0].workedSeconds, 7200);
  // Quien registró horas sin estar en la lista aparece igual.
  const extra = computeTimesheetCoverage({ days, expectedWorkers: [], entries: [{ workerRef: "x", dayKey: "2026-12-14", workedSeconds: 60 }], declarations: [] });
  assert.deepEqual(extra.unexpectedWorkerRefs, ["x"]);
});

// ── AC-03 / AC-04 / AC-05: el caso real con datos ficticios ───────────────────

function circle8Scenario() {
  const ctx = setup();
  const { store } = ctx;
  for (const worker of WORKERS) for (const day of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]) tenHours(store, worker, day);
  // Del 13 al 16 no se trabajó: descanso confirmado de toda la cuadrilla.
  ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"].forEach((day, i) => store.declarations.push({ id: `rest${i}`, dayKey: day, kind: "REST", workerRef: null }));
  const dec10 = englishCycle(store, "2026-12-10", NOW);
  const dec17 = englishCycle(store, "2026-12-17", new Date("2026-12-17T15:00:00.000Z"));
  return { ...ctx, dec10, dec17 };
}

test("AC-03/AC-04: 180 h conciliadas, 60 por trabajador, repartidas sin solaparse entre los cierres del 10 y del 17", async () => {
  const { store, dec10, dec17 } = circle8Scenario();
  const c10 = (await cycleCoverage(store as never, dec10, NOW)) as AnyRecord;
  const c17 = (await cycleCoverage(store as never, dec17, NOW)) as AnyRecord;
  assert.deepEqual(c10.days, ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
  assert.deepEqual(c17.days, ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"]);
  assert.equal(c10.totalWorkedSeconds, 90 * 3600);
  assert.equal(c17.totalWorkedSeconds, 90 * 3600);
  for (const worker of c10.coverage.workers) assert.equal(worker.workedSeconds, 30 * 3600);
  for (const worker of c17.coverage.workers) assert.equal(worker.workedSeconds, 30 * 3600);
  assert.equal(c10.totalWorkedSeconds + c17.totalWorkedSeconds, 180 * 3600);
  // 3 al 6: sin datos ni declaración -> requiere conciliación aparte, no cero.
  assert.equal(c10.coverage.state, "INCOMPLETE");
  assert.equal(c10.coverage.missingWorkerDays, 12);
  assert.equal(c10.approvable, false);
  // 10 al 16: completa (13–16 descanso confirmado) y aprobable.
  assert.equal(c17.coverage.state, "COMPLETE");
  assert.equal(c17.approvable, true);
  // El 17 pertenece al siguiente período.
  assert.ok(!c17.days.includes("2026-12-17"));
});

test("AC-05/AC-14: el correo no suma pagos ni horas que no están en los registros, y avisa que los pagos van fuera", async () => {
  const { store, sent, deps, dec17 } = circle8Scenario();
  await sendCycleEmail(deps, dec17, NOW);
  const mail = sent[0];
  assert.match(mail.text, /Payments are made outside SEMSEproject and are not recorded here/);
  assert.match(mail.text, /Trabajador A: 30\.0 hours over 3 days/);
  const header = parseManifestJsonl((store.cycles.get(dec17) as AnyRecord).manifest.jsonl).header;
  assert.equal(header.totalWorkedSeconds, 90 * 3600, "ni 110 h pagadas antes ni nada inventado");
  const entriesBefore = store.entries.length;
  await sendCycleEmail(deps, dec17, new Date("2026-12-17T21:00:00.000Z"));
  await sendCycleEmail(deps, dec17, new Date("2026-12-17T23:30:00.000Z"));
  assert.equal(store.entries.length, entriesBefore, "reenviar no crea horas");
  const keys = sent.map((mail: AnyRecord) => mail.idempotencyKey);
  assert.equal(new Set(keys).size, keys.length, "cada envío tiene su propia clave de idempotencia");
});

// ── AC-10 / AC-11: historial móvil de tres planillas ─────────────────────────

test("AC-10/AC-11: el correo del 17 lleva los cierres 17, 10 y 3; lo que sale de la ventana y sigue sin resolver aparece aparte", async () => {
  const { store, sent, deps, dec10, dec17 } = circle8Scenario();
  // Un cierre viejo devuelto y sin resolver (19-nov).
  const old = englishCycle(store, "2026-11-19", NOW);
  (store.cycles.get(old) as AnyRecord).progress.timesheet[0].state = "RETURNED";
  await sendCycleEmail(deps, dec10, NOW);
  await sendCycleEmail(deps, dec17, NOW);
  const text: string = sent[1].text;
  assert.match(text, /Last three timesheets/);
  assert.match(text, /Closing Thursday, Dec 17 .*This is the timesheet in this email\./);
  assert.match(text, /Closing Thursday, Dec 10 .*Incomplete: information is missing\./);
  assert.match(text, /Closing Thursday, Dec 3 .*No timesheet was generated for this week\./);
  assert.match(text, /Earlier timesheets still unresolved\n {2}- Closing Thursday, Nov 19 .*Sent back/);
  // La planilla del 10 sigue pendiente: va arriba con su propio botón para devolver, sin aprobar (incompleta).
  assert.match(text, /Earlier timesheet still pending \(week of 2026-12-10\)/);
  assert.equal((text.match(/Approve the timesheet:/g) ?? []).length, 1, "solo la del 17 (completa) se puede aprobar");
});

// ── AC-06..AC-09, AC-13: corregir y reenviar con versiones ───────────────────

test("AC-06..AC-09/AC-13: faltaban horas, el encargado las carga y manda ya una versión corregida; la original queda intacta", async () => {
  const { store, sent, deps } = setup();
  ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"].forEach((day, i) => store.declarations.push({ id: `rest${i}`, dayKey: day, kind: "REST", workerRef: null }));
  const id = englishCycle(store, "2026-12-17", new Date("2026-12-17T15:00:00.000Z"));
  await sendCycleEmail(deps, id, NOW);
  const first = structuredClone(store.snapshots[0]);
  const firstReturn = tokenFor(sent[0].html, "Send back with a comment");
  assert.equal(first.kind, "weekly");
  assert.equal(first.coverageState, "INCOMPLETE");

  // Una corrección necesita motivo; sin envío previo no hay corrección.
  assert.deepEqual(await sendCycleEmail(deps, id, NOW, { correctionReason: "x" }), { ok: false, reason: "CORRECTION_REASON_INVALID" });

  for (const worker of WORKERS) for (const day of ["2026-12-10", "2026-12-11", "2026-12-12"]) tenHours(store, worker, day);
  const later = new Date("2026-12-17T19:00:00.000Z");
  const preview = (await previewCycleEmail(deps as never, id, later, { correctionReason: "Missing hours for Dec 10-12 were added." })) as AnyRecord;
  assert.equal(preview.ok, true);
  assert.equal(preview.approvable, true);
  assert.equal(store.snapshots.length, 1, "la vista previa no guarda nada");
  assert.doesNotMatch(preview.html, /#t=[A-Za-z0-9_-]{20,}/, "la vista previa no lleva tokens reales");

  const outcome = (await sendCycleEmail(deps, id, later, { correctionReason: "Missing hours for Dec 10-12 were added.", actorUserId: "mgr1" })) as AnyRecord;
  assert.equal(outcome.ok, true);
  assert.equal(outcome.kind, "correction");
  const mail = sent[1];
  assert.equal(mail.subject, "Corrected version: Demo Builders timesheet, week of 2026-12-17");
  assert.match(mail.text, /Reason: Missing hours for Dec 10-12 were added\./);
  assert.match(mail.text, /Trabajador A: was 0\.0 hours, now 30\.0 hours/);
  assert.equal(hasLink(mail.html, "Approve the timesheet"), true);
  // Las jornadas del encargado no traen revisión; eso no es «registros sin cerrar o con diferencias».
  assert.doesNotMatch(mail.text, /still open or don't match/);
  assert.equal(mail.idempotencyKey, `owner-review/${id}/correction/1`);
  // Versiones: la original no cambia y la nueva apunta a la anterior.
  assert.equal(store.snapshots.length, 2);
  assert.deepEqual(store.snapshots[0], first);
  assert.equal(store.snapshots[1].previousManifestSha256, first.manifestSha256);
  assert.notEqual(store.snapshots[1].manifestSha256, first.manifestSha256);
  assert.equal(store.snapshots[1].createdByUserId, "mgr1");
  assert.doesNotMatch(store.snapshots[1].textRedacted, /#t=[A-Za-z0-9_-]{20,}/);
  // Los enlaces de la versión anterior ya no sirven.
  assert.deepEqual(await previewOwnerLink(deps as never, firstReturn, later), { valid: false, reason: "REVOKED" });
});

test("AC-09/AC-12: después de aprobar, reabrir conserva la aprobación en el registro y la versión nueva pide aprobación otra vez", async () => {
  const { store, sent, deps, dec17 } = circle8Scenario();
  await sendCycleEmail(deps, dec17, NOW);
  const approve = tokenFor(sent[0].html, "Approve the timesheet");
  const act = (await actOnOwnerLink(deps as never, { token: approve }, new Date("2026-12-17T18:30:00.000Z"))) as AnyRecord;
  assert.equal(act.ok, true);
  const approvedSha = (store.cycles.get(dec17) as AnyRecord).manifest.sha256;
  assert.ok(store.ledger.get(dec17)?.some((entry: AnyRecord) => entry.eventName === "owner_review.attested" ));

  assert.deepEqual(await reopenTimesheet(deps as never, dec17, { reason: "x" }, NOW), { ok: false, reason: "REASON_INVALID" });
  const reopened = await reopenTimesheet(deps as never, dec17, { reason: "One more hour for worker A on Dec 12." }, new Date("2026-12-17T19:00:00.000Z"));
  assert.deepEqual(reopened, { ok: true, cycleId: dec17 });
  const row = store.cycles.get(dec17) as AnyRecord;
  assert.ok(row.progress.timesheet.every((day: AnyRecord) => day.state === "PENDING"));
  const reopenEvent = store.ledger.get(dec17)?.find((entry: AnyRecord) => entry.eventName === "owner_review.timesheet_reopened") as AnyRecord;
  assert.equal(reopenEvent.payload.previousManifestSha256, approvedSha, "la aprobación queda ligada a la huella que se aprobó");
  assert.equal(JSON.stringify(reopenEvent.payload).includes("One more hour"), false, "el motivo no va al registro");
  // El enlace ya usado no vuelve a servir.
  assert.equal(((await actOnOwnerLink(deps as never, { token: approve }, new Date("2026-12-17T19:05:00.000Z"))) as AnyRecord).ok, false);
  const correction = (await sendCycleEmail(deps, dec17, new Date("2026-12-17T19:10:00.000Z"), { correctionReason: "One more hour for worker A on Dec 12." })) as AnyRecord;
  assert.equal(correction.kind, "correction");
  assert.equal(hasLink(sent[1].html, "Approve the timesheet"), true, "vuelve a pedir aprobación");
});

// ── AC-12 / AC-15: enlaces ───────────────────────────────────────────────────

test("AC-12: un enlace de aprobar emitido antes de este cambio no aprueba una planilla incompleta", async () => {
  const { store, deps } = setup();
  const id = englishCycle(store, "2026-12-17", new Date("2026-12-17T15:00:00.000Z"));
  const manifest = buildTimesheetManifest({
    tenantId: "t1",
    orgId: "o1",
    crewRef: "crew1",
    timeZone: TZ,
    periodFrom: new Date("2026-12-10T05:00:00.000Z"),
    periodTo: new Date("2026-12-17T04:59:59.999Z"),
    cutAt: NOW,
    entries: [],
  });
  const row = store.cycles.get(id) as AnyRecord;
  row.manifest = { sha256: manifest.contentSha256, header: manifest.header, jsonl: manifest.jsonl };
  row.sentCount = 1;
  const issued = issueOwnerLink({ tenantId: "t1", orgId: "o1", cycleId: id, manifestSha256: manifest.contentSha256, sendSeq: 0, action: "timesheet.approve", dayKey: null, noticeId: null }, NOW);
  store.links.push({ ...issued.record, id: "legacy" });
  store.workers = [];
  const preview = (await previewOwnerLink(deps as never, issued.token, NOW)) as AnyRecord;
  assert.equal(preview.valid, true);
  assert.equal(preview.timesheet.approvable, false, "la página no ofrece aprobar");
  const act = (await actOnOwnerLink(deps as never, { token: issued.token }, NOW)) as AnyRecord;
  assert.deepEqual(act, { ok: false, reason: "TIMESHEET_INCOMPLETE" });
  assert.ok(row.progress.timesheet.every((day: AnyRecord) => day.state === "PENDING"), "nada cambió");
  assert.equal(store.links.find((link) => link.id === "legacy")?.usedAt ?? null, null, "el enlace no se gastó");
});

test("AC-15: abrir (vista previa) no cambia nada; un enlace vencido o usado no actúa", async () => {
  const { store, sent, deps, dec17 } = circle8Scenario();
  await sendCycleEmail(deps, dec17, NOW);
  const approve = tokenFor(sent[0].html, "Approve the timesheet");
  const before = structuredClone(store.cycles.get(dec17));
  await previewOwnerLink(deps as never, approve, NOW);
  await previewOwnerLink(deps as never, approve, NOW);
  assert.deepEqual(store.cycles.get(dec17), before, "un escáner que abre el enlace no aprueba");
  assert.deepEqual(await previewOwnerLink(deps as never, approve, new Date(NOW.getTime() + 8 * 86_400_000)), { valid: false, reason: "EXPIRED" });
});

// ── AC-17 / AC-18: el jueves automático sigue igual ──────────────────────────

test("AC-17/AC-18: mandar una corrección a mano no mueve el horario de otros ciclos ni rehace el correo del jueves", async () => {
  const { store, sent, deps, dec10, dec17 } = circle8Scenario();
  const next = englishCycle(store, "2026-12-24", new Date("2026-12-17T15:00:00.000Z"));
  const nextSendAt = (store.cycles.get(next) as AnyRecord).nextSendAt;
  await sendCycleEmail(deps, dec17, NOW);
  await sendCycleEmail(deps, dec17, new Date("2026-12-17T19:00:00.000Z"), { correctionReason: "Recheck of Dec 12." });
  assert.equal((store.cycles.get(next) as AnyRecord).nextSendAt.getTime(), nextSendAt.getTime(), "el jueves 24 sigue a su hora");
  assert.equal((store.cycles.get(next) as AnyRecord).nextSendAt.toISOString(), "2026-12-24T17:00:00.000Z");
  assert.equal(sent.filter((mail: AnyRecord) => /week of 2026-12-24/.test(mail.subject)).length, 0);
  void dec10;
});

// ── Zona horaria, turnos nocturnos, CSV y redacción ──────────────────────────

test("cortes y zona horaria: el lunes 8 a las 23:30 ET es del 8 aunque en UTC ya sea el 9; el cambio de hora de noviembre no corre los días", () => {
  const parsed = parseManualHours({ date: "2026-12-08", start: "20:00", end: "23:30", breakMinutes: 0 }, TZ, NOW) as AnyRecord;
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.dayKey, "2026-12-08");
  assert.equal(parsed.value.endedAt.toISOString(), "2026-12-09T04:30:00.000Z");
  // 1-nov-2026 termina el horario de verano: el ciclo del 5-nov sigue teniendo 7 días de calendario.
  const cycle = prepareNewCycle({ cycleDate: "2026-11-05", plan: [] }, new Date("2026-11-04T12:00:00.000Z")) as AnyRecord;
  assert.deepEqual(cycle.progress.timesheet.map((row: AnyRecord) => row.day), ["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"]);
});

test("CSV legible: una fila por jornada y por día faltante o declarado; protege contra fórmulas", () => {
  const manifest = buildTimesheetManifest({
    tenantId: "t1",
    orgId: "o1",
    crewRef: "crew1",
    timeZone: TZ,
    periodFrom: new Date("2026-12-10T05:00:00.000Z"),
    periodTo: new Date("2026-12-17T04:59:59.999Z"),
    cutAt: NOW,
    entries: [],
    coverage: { state: "INCOMPLETE", expectedWorkerDays: 1, workedWorkerDays: 0, confirmedOffWorkerDays: 1, missingWorkerDays: 1, missing: [{ workerRef: "w", dayKey: "2026-12-10" }], declarations: [{ id: "d1", dayKey: "2026-12-11", kind: "REST", workerRef: null }] },
  });
  const csv = timesheetCsv(parseManifestJsonl(manifest.jsonl), { w: "=HYPERLINK(\"x\")" }, { header: ["Date", "Worker", "Status", "Hours", "Project", "Entered by", "Reference"], worked: "Worked", missing: "Missing", rest: "Rest", absent: "Absent", byWorker: "W", byManager: "M", noProject: "-" }, "?");
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Date,Worker,Status,Hours,Project,Entered by,Reference");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^2026-12-10,"'=HYPERLINK\(""x""\)",Missing/);
  assert.match(lines[2], /^2026-12-11,\*,Rest,0\.00/);
});

test("los tokens de los enlaces se tachan antes de guardar o mostrar una copia", () => {
  assert.equal(redactLinkTokens("Approve: https://a.example/owner-review#t=abcDEF_123-xyz more"), "Approve: https://a.example/owner-review#t=[redacted] more");
});

test("fallo de entrega: la versión queda guardada una sola vez y el reintento usa otra secuencia", async () => {
  const { store, deps, dec17 } = circle8Scenario();
  const failing = { ...deps, mailer: { async send() { return { sent: false, error: "down" }; } } };
  const outcome = (await sendCycleEmail(failing as never, dec17, NOW)) as AnyRecord;
  assert.equal(outcome.delivered, false);
  assert.equal(store.snapshots.length, 1);
  assert.ok((store.cycles.get(dec17) as AnyRecord).nextSendAt.getTime() <= NOW.getTime() + 30 * 60_000, "se reintenta pronto");
  // Un segundo intento concurrente con la misma versión no duplica nada.
  store.failNextCommit = true;
  assert.deepEqual(await sendCycleEmail(deps, dec17, new Date(NOW.getTime() + 60_000)), { ok: false, reason: "CONFLICT" });
  assert.equal(store.snapshots.length, 1);
  void appendLedgerEntry;
});
