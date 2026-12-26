import test from "node:test";
import assert from "node:assert/strict";
import {
  actOnOwnerLink,
  addManagerNotice,
  previewReferral,
  respondReferral,
  dayLabel,
  pauseCycleReminders,
  prepareNewCycle,
  previewOwnerLink,
  sendCycleEmail,
  DELIVERY_RETRY_MS,
} from "../dist/modules/labor-engine/owner-review/owner-review-flow.js";
import { appendLedgerEntry, verifyLedgerChain } from "../dist/modules/labor-engine/owner-review/owner-review-ledger.js";
import { hashOpaqueToken } from "../dist/common/opaque-token.js";
import { manualHoursToManifestEntry, parseManualHours } from "../dist/modules/labor-engine/owner-review/crew-manual-hours.js";

// Jueves 17 de diciembre de 2026; ET = UTC-5. Correo a las 12:00 ET = 17:00Z.
const CYCLE = "2026-12-17";
const PREVIOUS = "2026-12-10";
const BASE = "https://app.example.com";
const beforeEmail = new Date("2026-12-17T15:00:00.000Z");
const atEmail = new Date("2026-12-17T17:00:00.000Z");

type AnyRecord = Record<string, any>;

function entry(id: string, worker: string, startIso: string, hours: number): AnyRecord {
  const startedAt = new Date(startIso);
  return {
    timeEntryId: id,
    workerRef: worker,
    jobRef: null,
    freeProjectRef: null,
    status: "completed",
    startedAt,
    endedAt: new Date(startedAt.getTime() + hours * 3600_000),
    breakMinutes: 0,
    durationMinutes: hours * 60,
    accumulatedSeconds: hours * 3600,
    hasApprovedCorrection: false,
    revision: null,
    dayKey: startIso.slice(0, 10),
  };
}

/** Almacén en memoria con las mismas reglas que el repositorio: versión esperada y enlaces de un solo uso. */
class MemoryStore {
  cycles = new Map<string, AnyRecord>();
  links: AnyRecord[] = [];
  ledger = new Map<string, AnyRecord[]>();
  entries: AnyRecord[] = [];
  failNextCommit = false;
  seq = 0;
  notices: AnyRecord[] = [];
  referrals: AnyRecord[] = [];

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
    Object.assign(row, { version: row.version + 1, progress: input.progress, nextSendAt: input.nextSendAt });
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
}

function setup(options: { deliver?: boolean } = {}) {
  const store = new MemoryStore();
  const sent: AnyRecord[] = [];
  const mailer = {
    async send(input: AnyRecord) {
      sent.push(input);
      return options.deliver === false ? { sent: false, error: "provider down" } : { sent: true, provider: "test", providerMessageId: `m${sent.length}` };
    },
  };
  store.entries.push(entry("te1", "w1", "2026-12-11T12:00:00.000Z", 8), entry("te2", "w2", "2026-12-14T12:00:00.000Z", 7.5));
  // INC-C8-MAIL-001: la semana anterior también tiene horas; una semana vacía ya no se puede aprobar.
  store.entries.push(entry("te0", "w1", "2026-12-04T13:00:00.000Z", 6));
  return { store, sent, deps: { store, mailer, webBaseUrl: BASE } };
}

/** Saca el token de un botón del correo por su texto. */
function tokenFor(html: string, label: string, nth = 0): string {
  const pattern = new RegExp(`href="${BASE}/owner-review#t=([A-Za-z0-9_-]+)"[^>]*>${label}<`, "g");
  const matches = [...html.matchAll(pattern)];
  assert.ok(matches[nth], `link "${label}" #${nth}`);
  return matches[nth][1];
}

test("crear el ciclo: solo jueves, días del plan dentro de viernes a jueves y hora válida", () => {
  assert.deepEqual(prepareNewCycle({ cycleDate: "2026-12-16", plan: [] }, beforeEmail), { ok: false, reason: "CYCLE_DATE_NOT_THURSDAY" });
  assert.deepEqual(prepareNewCycle({ cycleDate: "2026-13-17", plan: [] }, beforeEmail), { ok: false, reason: "CYCLE_DATE_INVALID" });
  assert.deepEqual(prepareNewCycle({ cycleDate: CYCLE, plan: [{ day: "2026-12-17", start: "07:00" }] }, beforeEmail), {
    ok: false,
    reason: "PLAN_DAY_OUT_OF_RANGE",
  });
  assert.deepEqual(prepareNewCycle({ cycleDate: CYCLE, plan: [{ day: "2026-12-18", start: "05:30" }] }, beforeEmail), {
    ok: false,
    reason: "START_TIME_INVALID",
  });
  assert.deepEqual(
    prepareNewCycle({ cycleDate: CYCLE, plan: [{ day: "2026-12-18", start: "07:00" }, { day: "2026-12-18", start: "08:00" }] }, beforeEmail),
    { ok: false, reason: "PLAN_DAY_DUPLICATED" },
  );
  // Una semana pasada con plan no se crea; sin plan y dentro de 60 días sí (conciliación, INC-C8-MAIL-001).
  assert.deepEqual(prepareNewCycle({ cycleDate: "2026-11-05", plan: [{ day: "2026-11-06", start: "07:00" }] }, beforeEmail), { ok: false, reason: "CYCLE_ALREADY_PAST" });
  assert.deepEqual(prepareNewCycle({ cycleDate: "2026-10-01", plan: [] }, beforeEmail), { ok: false, reason: "CYCLE_ALREADY_PAST" });
  assert.equal(prepareNewCycle({ cycleDate: "2026-12-10", plan: [] }, new Date("2026-12-19T12:00:00.000Z")).ok, true);
  const ok = prepareNewCycle({ cycleDate: CYCLE, plan: [{ day: "2026-12-21", start: "06:30" }, { day: "2026-12-18", start: "07:00" }] }, beforeEmail) as AnyRecord;
  assert.equal(ok.ok, true);
  assert.equal(ok.firstSendAt.toISOString(), atEmail.toISOString(), "el primer correo sale el jueves a las 12:00");
  assert.equal(ok.progress.timesheet.length, 7);
  assert.deepEqual(ok.progress.plan.map((row: AnyRecord) => row.day), ["2026-12-18", "2026-12-21"]);
  const late = prepareNewCycle({ cycleDate: CYCLE, plan: [] }, new Date("2026-12-17T19:00:00.000Z")) as AnyRecord;
  assert.equal(late.firstSendAt.toISOString(), "2026-12-17T19:00:00.000Z", "si ya pasó la hora, sale ahora");
  assert.equal(dayLabel("2026-12-18").toLowerCase().startsWith("viernes"), true);
});

test("correo del jueves: enlaces nuevos, sin respaldo de Gmail, adjunto y próximo recordatorio a las 16:00", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  const outcome = (await sendCycleEmail(deps, id, atEmail)) as AnyRecord;
  assert.equal(outcome.ok, true);
  assert.equal(outcome.kind, "weekly");
  assert.equal(outcome.sendSeq, 0);
  assert.equal(outcome.delivered, true);
  assert.equal(outcome.nextSendAt.toISOString(), "2026-12-17T21:00:00.000Z");
  assert.equal(sent.length, 1);
  const mail = sent[0];
  assert.equal(mail.to, "owner@example.com");
  assert.equal(mail.allowFallback, false);
  assert.equal(mail.idempotencyKey, `owner-review/${id}/weekly/0`);
  // JSONL técnico + CSV legible (INC-C8-MAIL-001).
  assert.deepEqual(mail.attachments.map((file: AnyRecord) => file.contentType), ["application/jsonl", "text/csv"]);
  assert.match(mail.attachments[0].content.split("\n")[0], /timesheet_manifest/);
  // 2 de la planilla + 3 por cada uno de los 2 días del plan + 1 para dejar un aviso a la cuadrilla.
  assert.equal(store.links.length, 9);
  assert.ok(store.links.every((link) => link.sendSeq === 0 && link.tokenHash.length === 64));
  assert.ok(!mail.html.includes(store.links[0].tokenHash), "el correo lleva el token, nunca su hash");
  const cycle = store.cycles.get(id) as AnyRecord;
  assert.equal(cycle.sentCount, 1);
  assert.equal(cycle.manifest.header.totalWorkedSeconds, 15.5 * 3600);
  const chain = store.ledger.get(id) as AnyRecord[];
  assert.equal(chain.at(-1)?.eventName, "owner_review.requested");
  assert.equal(chain.at(-1)?.payload.delivered, true);
  assert.equal(JSON.stringify(chain).includes("owner@example.com"), false, "el correo del dueño no entra al registro");
  assert.deepEqual(verifyLedgerChain(chain as never), { ok: true });
});

test("vista previa no gasta el enlace; aprobar lo gasta y queda como declarada (K4)", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  const token = tokenFor(sent[0].html, "Aprobar la planilla");
  const later = new Date("2026-12-17T18:00:00.000Z");
  const preview = (await previewOwnerLink(deps, token, later)) as AnyRecord;
  assert.equal(preview.valid, true);
  assert.equal(preview.action, "timesheet.approve");
  assert.equal(preview.timesheet.workerCount, 2);
  assert.equal(preview.timesheet.totalHoursLabel, "15.5 horas");
  assert.equal((await previewOwnerLink(deps, token, later) as AnyRecord).valid, true, "verla dos veces no la gasta");

  const acted = (await actOnOwnerLink(deps, { token }, later)) as AnyRecord;
  assert.deepEqual(acted, { ok: true, action: "timesheet.approve", events: ["owner_review.attested"] });
  assert.ok((store.cycles.get(id) as AnyRecord).progress.timesheet.every((row: AnyRecord) => row.state === "APPROVED"));
  assert.deepEqual(await actOnOwnerLink(deps, { token }, later), { ok: false, reason: "USED" });
  assert.deepEqual(await previewOwnerLink(deps, token, later), { valid: false, reason: "USED" });
  assert.deepEqual(await previewOwnerLink(deps, "x".repeat(43), later), { valid: false, reason: "NOT_FOUND" });
});

test("si la planilla cambió después del correo, aprobar no sirve y se programa un correo nuevo", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  store.entries.push(entry("te3", "w1", "2026-12-15T12:00:00.000Z", 4));
  const now = new Date("2026-12-17T18:30:00.000Z");
  assert.deepEqual(await actOnOwnerLink(deps, { token: tokenFor(sent[0].html, "Aprobar la planilla") }, now), { ok: false, reason: "SUPERSEDED_MANIFEST" });
  assert.equal((store.cycles.get(id) as AnyRecord).nextSendAt.toISOString(), now.toISOString());
  assert.ok((store.cycles.get(id) as AnyRecord).progress.timesheet.every((row: AnyRecord) => row.state === "PENDING"));
});

test("devolver exige motivo; el motivo se guarda para el encargado y no entra al registro", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  const token = tokenFor(sent[0].html, "Devolver con un comentario");
  const now = new Date("2026-12-17T18:00:00.000Z");
  assert.deepEqual(await actOnOwnerLink(deps, { token }, now), { ok: false, reason: "RETURN_REASON_REQUIRED" });
  const acted = (await actOnOwnerLink(deps, { token, reason: "Falta el martes de Ana" }, now)) as AnyRecord;
  assert.equal(acted.ok, true);
  const cycle = store.cycles.get(id) as AnyRecord;
  assert.equal(cycle.returnReason, "Falta el martes de Ana");
  assert.equal(JSON.stringify(store.ledger.get(id)).includes("Falta el martes"), false);
  assert.equal((store.ledger.get(id) as AnyRecord[]).at(-1)?.eventName, "owner_review.returned");
});

test("cambiar la hora: solo de 6:00 a 9:00 en medias horas, y avisa a la cuadrilla y al encargado", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  const now = new Date("2026-12-17T18:00:00.000Z");
  const token = tokenFor(sent[0].html, "Cambiar la hora", 0);
  const preview = (await previewOwnerLink(deps, token, now)) as AnyRecord;
  assert.deepEqual(preview.startOptions, ["06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00"]);
  assert.equal(preview.planDay.day, "2026-12-18");
  assert.deepEqual(await actOnOwnerLink(deps, { token }, now), { ok: false, reason: "START_TIME_INVALID" });
  assert.deepEqual(await actOnOwnerLink(deps, { token, start: "10:00" }, now), { ok: false, reason: "START_TIME_OUT_OF_RANGE" });
  const acted = (await actOnOwnerLink(deps, { token, start: "06:30" }, now)) as AnyRecord;
  assert.deepEqual(acted.events, ["crew_work_plan.changed", "owner_notice.published"]);
  const day = (store.cycles.get(id) as AnyRecord).progress.plan.find((row: AnyRecord) => row.day === "2026-12-18");
  assert.deepEqual(day, { day: "2026-12-18", state: "CONFIRMED", plannedStart: { hour: 6, minute: 30 } });
});

test("recordatorio: rota los enlaces, los viejos dejan de servir y los días del plan ya empezados salen", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  const oldApprove = tokenFor(sent[0].html, "Aprobar la planilla");
  // Viernes 18 a las 08:00 ET: el viernes ya empezó a las 07:00.
  const fridayMorning = new Date("2026-12-18T13:00:00.000Z");
  const outcome = (await sendCycleEmail(deps, id, fridayMorning)) as AnyRecord;
  assert.equal(outcome.kind, "reminder");
  assert.equal(outcome.sendSeq, 1);
  assert.equal(sent[1].idempotencyKey, `owner-review/${id}/reminder/1`);
  assert.match(sent[1].text, /ya no sirven/);
  assert.deepEqual(await previewOwnerLink(deps, oldApprove, fridayMorning), { valid: false, reason: "REVOKED" });
  const cycle = store.cycles.get(id) as AnyRecord;
  assert.equal(cycle.progress.plan.find((row: AnyRecord) => row.day === "2026-12-18").state, "EXPIRED");
  assert.equal(sent[1].html.includes("Viernes"), false, "el viernes ya no se ofrece");
  assert.ok((store.ledger.get(id) as AnyRecord[]).some((row) => row.eventName === "crew_work_plan.expired"));
  const fresh = tokenFor(sent[1].html, "Aprobar la planilla");
  assert.equal((await previewOwnerLink(deps, fresh, fridayMorning) as AnyRecord).valid, true);
  const live = store.links.filter((link) => !link.revokedAt);
  assert.ok(live.every((link) => link.sendSeq === 1));
});

test("si el correo no sale, se reintenta en 30 minutos; si otra escritura ganó, no se envía nada", async () => {
  const failing = setup({ deliver: false });
  const id = failing.store.addCycle(CYCLE, beforeEmail);
  const outcome = (await sendCycleEmail(failing.deps, id, atEmail)) as AnyRecord;
  assert.equal(outcome.delivered, false);
  assert.equal(outcome.nextSendAt.getTime(), atEmail.getTime() + DELIVERY_RETRY_MS);
  assert.equal((failing.store.ledger.get(id) as AnyRecord[]).at(-1)?.payload.delivered, false);

  const racing = setup();
  const other = racing.store.addCycle(CYCLE, beforeEmail);
  racing.store.failNextCommit = true;
  assert.deepEqual(await sendCycleEmail(racing.deps, other, atEmail), { ok: false, reason: "CONFLICT" });
  assert.equal(racing.sent.length, 0);
  assert.deepEqual(await sendCycleEmail(racing.deps, "missing", atEmail), { ok: false, reason: "NOT_FOUND" });
});

test("la planilla anterior sin aprobar va arriba en el correo de la semana siguiente, con enlaces nuevos", async () => {
  const { store, sent, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), [{ day: "2026-12-11", start: "07:00" }]);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  const prevOld = tokenFor(sent[0].html, "Aprobar la planilla");
  const id = store.addCycle(CYCLE, beforeEmail);
  const outcome = (await sendCycleEmail(deps, id, atEmail)) as AnyRecord;
  assert.equal(outcome.includedPrevious, true);
  const html: string = sent[1].html;
  assert.ok(html.indexOf("Planilla anterior todavía pendiente") < html.indexOf("Planilla de esta semana"));
  assert.match(sent[1].subject, /^Pendiente: /);
  assert.deepEqual(await previewOwnerLink(deps, prevOld, atEmail), { valid: false, reason: "REVOKED" });
  const prevNew = tokenFor(html, "Aprobar la planilla", 0);
  const preview = (await previewOwnerLink(deps, prevNew, atEmail)) as AnyRecord;
  assert.equal(preview.valid, true);
  assert.equal(preview.cycleDate, PREVIOUS);
  assert.equal((store.cycles.get(prev) as AnyRecord).nextSendAt, null, "la anterior viaja dentro del correo nuevo");
});

test("pausar: el encargado detiene los recordatorios y el ciclo no vuelve a programarse", async () => {
  const { store, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  assert.deepEqual(await pauseCycleReminders(deps, id, atEmail), { ok: true });
  assert.equal((store.cycles.get(id) as AnyRecord).nextSendAt, null);
  assert.deepEqual(await pauseCycleReminders(deps, id, atEmail), { ok: false, reason: "ALREADY_PAUSED" });
  assert.deepEqual(await pauseCycleReminders(deps, "missing", atEmail), { ok: false, reason: "NOT_FOUND" });
});

test("cuando no queda nada pendiente, no se envía y el ciclo sale de la cola", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail, []);
  await sendCycleEmail(deps, id, atEmail);
  await actOnOwnerLink(deps, { token: tokenFor(sent[0].html, "Aprobar la planilla") }, new Date("2026-12-17T18:00:00.000Z"));
  const cycle = store.cycles.get(id) as AnyRecord;
  assert.equal(cycle.status, "SETTLED");
  assert.equal(cycle.nextSendAt, null);
  assert.deepEqual(await sendCycleEmail(deps, id, new Date("2026-12-17T21:00:00.000Z")), { ok: false, reason: "SETTLED" });
  assert.equal(hashOpaqueToken("a").length, 64);
});

test("solo viajan planillas anteriores pendientes del mismo destinatario; una devuelta no tapa a una más vieja", async () => {
  const { store, sent, deps } = setup();
  const oldest = store.addCycle("2026-12-03", new Date("2026-12-03T15:00:00.000Z"), [{ day: "2026-12-04", start: "07:00" }]);
  await sendCycleEmail(deps, oldest, new Date("2026-12-03T17:00:00.000Z"));
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), [{ day: "2026-12-11", start: "07:00" }]);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  assert.match(sent[1].html, /semana del 2026-12-03/);
  const returned = (await actOnOwnerLink(deps, { token: tokenFor(sent[1].html, "Devolver con un comentario", 1), reason: "Revisar el lunes" }, new Date("2026-12-10T18:00:00.000Z"))) as AnyRecord;
  assert.equal(returned.ok, true);

  const id = store.addCycle(CYCLE, beforeEmail);
  const outcome = (await sendCycleEmail(deps, id, atEmail)) as AnyRecord;
  assert.equal(outcome.includedPrevious, true);
  const html: string = sent[2].html;
  assert.match(html, /semana del 2026-12-03/);
  assert.equal(html.includes("semana del 2026-12-10"), false, "la devuelta no se vuelve a pedir");
  assert.deepEqual(
    sent[2].attachments.filter((file: AnyRecord) => file.filename.endsWith(".jsonl")).map((file: AnyRecord) => file.filename),
    ["planilla-2026-12-03.jsonl", `planilla-${CYCLE}.jsonl`],
  );
  const sentEvent = (store.ledger.get(id) as AnyRecord[]).find((row) => Array.isArray(row.payload.includedPreviousCycleIds)) as AnyRecord;
  assert.deepEqual(sentEvent.payload.includedPreviousCycleIds, [oldest]);

  const other = setup();
  const foreign = other.store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), [{ day: "2026-12-11", start: "07:00" }]);
  await sendCycleEmail(other.deps, foreign, new Date("2026-12-10T17:00:00.000Z"));
  (other.store.cycles.get(foreign) as AnyRecord).ownerEmail = "otro@example.com";
  const mine = other.store.addCycle(CYCLE, beforeEmail);
  assert.equal(((await sendCycleEmail(other.deps, mine, atEmail)) as AnyRecord).includedPrevious, false, "otro destinatario no recibe esa planilla");
});

test("si el encargado pausa mientras sale el correo, la pausa gana", async () => {
  const { store, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  const pausing = {
    ...deps,
    mailer: {
      async send() {
        assert.deepEqual(await pauseCycleReminders(deps, id, atEmail), { ok: true });
        return { sent: true, provider: "test", providerMessageId: "m1" };
      },
    },
  };
  const outcome = (await sendCycleEmail(pausing, id, atEmail)) as AnyRecord;
  assert.equal(outcome.delivered, true);
  assert.equal((store.cycles.get(id) as AnyRecord).nextSendAt, null);
});

test("un recordatorio solo del plan conserva el manifiesto que el dueño aprobó", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  const approvedSha = (store.cycles.get(id) as AnyRecord).manifest.sha256;
  await actOnOwnerLink(deps, { token: tokenFor(sent[0].html, "Aprobar la planilla") }, new Date("2026-12-17T18:00:00.000Z"));
  store.entries.push(entry("te3", "w1", "2026-12-15T12:00:00.000Z", 4));
  const outcome = (await sendCycleEmail(deps, id, new Date("2026-12-17T21:00:00.000Z"))) as AnyRecord;
  assert.equal(outcome.kind, "reminder");
  assert.equal((store.cycles.get(id) as AnyRecord).manifest.sha256, approvedSha);
});

test("si el dueño cierra la semana nueva, la planilla anterior sin respuesta recupera sus recordatorios", async () => {
  const { store, sent, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), []);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  const id = store.addCycle(CYCLE, beforeEmail, []);
  await sendCycleEmail(deps, id, atEmail);
  assert.equal((store.cycles.get(prev) as AnyRecord).nextSendAt, null);
  const now = new Date("2026-12-17T18:00:00.000Z");
  const acted = (await actOnOwnerLink(deps, { token: tokenFor(sent[1].html, "Aprobar la planilla", 1) }, now)) as AnyRecord;
  assert.equal(acted.ok, true);
  assert.equal((store.cycles.get(id) as AnyRecord).nextSendAt, null);
  const handed = (store.cycles.get(prev) as AnyRecord).nextSendAt as Date;
  assert.ok(handed && handed.getTime() >= now.getTime(), "la anterior vuelve a tener próximo recordatorio");
});

test("un envío programado que ya salió en otro barrido no vuelve a mandar", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  assert.equal(((await sendCycleEmail(deps, id, atEmail, { scheduled: true })) as AnyRecord).ok, true);
  assert.deepEqual(await sendCycleEmail(deps, id, atEmail, { scheduled: true }), { ok: false, reason: "NOT_DUE" });
  assert.equal(sent.length, 1);
});

test("no se manda la planilla de una semana que todavía no cerró, ni siquiera a mano", async () => {
  const { store, sent, deps } = setup();
  const future = store.addCycle("2026-12-24", beforeEmail, []);
  assert.deepEqual(await sendCycleEmail(deps, future, atEmail), { ok: false, reason: "PERIOD_OPEN" });
  assert.equal(sent.length, 0);
});

test("una planilla anterior pausada no recibe horario cuando se cierra la semana nueva", async () => {
  const { store, sent, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), []);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  assert.deepEqual(await pauseCycleReminders(deps, prev, new Date("2026-12-10T18:00:00.000Z")), { ok: true });
  const id = store.addCycle(CYCLE, beforeEmail, []);
  await sendCycleEmail(deps, id, atEmail);
  const approve = tokenFor(sent.at(-1)?.html as string, "Aprobar la planilla", sent.at(-1)?.html.includes("semana del 2026-12-10") ? 1 : 0);
  assert.equal(((await actOnOwnerLink(deps, { token: approve }, new Date("2026-12-17T18:00:00.000Z"))) as AnyRecord).ok, true);
  assert.equal((store.cycles.get(prev) as AnyRecord).nextSendAt, null);
});

test("una planilla anterior pausada no viaja en el correo de la semana siguiente", async () => {
  const { store, sent, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), []);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  await pauseCycleReminders(deps, prev, new Date("2026-12-10T18:00:00.000Z"));
  const id = store.addCycle(CYCLE, beforeEmail, []);
  assert.equal(((await sendCycleEmail(deps, id, atEmail)) as AnyRecord).includedPrevious, false);
  assert.equal((sent.at(-1)?.html as string).includes("semana del 2026-12-10"), false);
});

test("una planilla anterior sin respuesta se rehace con las horas de hoy y su enlace nuevo sirve", async () => {
  const { store, sent, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), []);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  const oldSha = (store.cycles.get(prev) as AnyRecord).manifest.sha256;
  store.entries.push(entry("te9", "w1", "2026-12-07T12:00:00.000Z", 3));
  const id = store.addCycle(CYCLE, beforeEmail, []);
  await sendCycleEmail(deps, id, atEmail);
  assert.notEqual((store.cycles.get(prev) as AnyRecord).manifest.sha256, oldSha);
  const token = tokenFor(sent[1].html, "Aprobar la planilla", 0);
  const acted = (await actOnOwnerLink(deps, { token }, new Date("2026-12-17T18:00:00.000Z"))) as AnyRecord;
  assert.equal(acted.ok, true);
});

test("un enlace vencido de un ciclo pausado no vuelve a programar correos", async () => {
  const { store, sent, deps } = setup();
  const id = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, id, atEmail);
  assert.deepEqual(await pauseCycleReminders(deps, id, atEmail), { ok: true });
  store.entries.push(entry("te5", "w2", "2026-12-15T12:00:00.000Z", 2));
  const now = new Date("2026-12-17T18:30:00.000Z");
  assert.deepEqual(await actOnOwnerLink(deps, { token: tokenFor(sent[0].html, "Aprobar la planilla") }, now), { ok: false, reason: "SUPERSEDED_MANIFEST" });
  assert.equal((store.cycles.get(id) as AnyRecord).nextSendAt, null);
  assert.deepEqual(await sendCycleEmail(deps, id, now, { scheduled: true }), { ok: false, reason: "NOT_DUE" });
});

test("cuando caduca el último día del plan, la planilla anterior pendiente recupera sus recordatorios", async () => {
  const { store, sent, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), []);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  const id = store.addCycle(CYCLE, beforeEmail, [{ day: "2026-12-18", start: "07:00" }]);
  await sendCycleEmail(deps, id, atEmail);
  await actOnOwnerLink(deps, { token: tokenFor(sent[1].html, "Aprobar la planilla", 1) }, new Date("2026-12-17T18:00:00.000Z"));
  assert.equal((store.cycles.get(prev) as AnyRecord).nextSendAt, null, "todavía viaja con el plan de la semana nueva");
  const afterPlan = new Date("2026-12-19T13:00:00.000Z");
  assert.deepEqual(await sendCycleEmail(deps, id, afterPlan), { ok: false, reason: "NOTHING_PENDING" });
  assert.ok((store.cycles.get(prev) as AnyRecord).nextSendAt, "la anterior vuelve a tener horario");
});

test("pausar la semana nueva no deja sin recordatorios a la planilla anterior que viajaba con ella", async () => {
  const { store, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), []);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  const id = store.addCycle(CYCLE, beforeEmail, []);
  await sendCycleEmail(deps, id, atEmail);
  assert.equal((store.cycles.get(prev) as AnyRecord).nextSendAt, null);
  assert.deepEqual(await pauseCycleReminders(deps, id, new Date("2026-12-17T18:00:00.000Z")), { ok: true });
  assert.ok((store.cycles.get(prev) as AnyRecord).nextSendAt, "la anterior recupera su horario");
});

test("si el último recordatorio de la semana nueva no tiene sucesor, la planilla anterior recupera el suyo", async () => {
  const { store, sent, deps } = setup();
  const prev = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), []);
  await sendCycleEmail(deps, prev, new Date("2026-12-10T17:00:00.000Z"));
  const id = store.addCycle(CYCLE, beforeEmail, [{ day: "2026-12-18", start: "07:00" }]);
  await sendCycleEmail(deps, id, atEmail);
  await actOnOwnerLink(deps, { token: tokenFor(sent[1].html, "Aprobar la planilla", 1) }, new Date("2026-12-17T18:00:00.000Z"));
  const lastSlot = new Date("2026-12-17T23:00:00.000Z");
  const outcome = (await sendCycleEmail(deps, id, lastSlot)) as AnyRecord;
  assert.equal(outcome.ok, true);
  assert.equal(outcome.nextSendAt, null, "el viernes 8:00 ya es después de que empieza el día del plan");
  assert.ok((store.cycles.get(prev) as AnyRecord).nextSendAt, "la anterior no queda huérfana");
});

// ── Avisos e invitación dentro del correo (OEC-107) ────────────────────────

const REFERRAL_KEY = "k".repeat(40);

test("avisos del encargado: viajan en el correo con su Enterado; marcarlo no toca la planilla ni el plan", async () => {
  const { store, sent, deps } = setup();
  const cycleId = store.addCycle(CYCLE, beforeEmail);
  const posted = (await addManagerNotice(deps, { cycleId, body: "El lunes empezamos a las 7:30", userId: "mgr1" }, beforeEmail)) as AnyRecord;
  assert.equal(posted.ok, true);
  assert.deepEqual(await addManagerNotice(deps, { cycleId, body: "  ", userId: "mgr1" }, beforeEmail), { ok: false, reason: "INPUT_INVALID" });
  await sendCycleEmail(deps, cycleId, atEmail);
  const html = sent[0].html as string;
  assert.match(html, /Avisos para la cuadrilla/);
  assert.match(html, /El lunes empezamos a las 7:30/);
  const ackToken = tokenFor(html, "Enterado");
  const preview = (await previewOwnerLink(deps, ackToken, atEmail)) as AnyRecord;
  assert.equal(preview.action, "notice.acknowledge");
  assert.deepEqual(preview.notice, { body: "El lunes empezamos a las 7:30", from: "Ana", acknowledged: false });
  const before = (store.cycles.get(cycleId) as AnyRecord).version;
  const acted = (await actOnOwnerLink(deps, { token: ackToken }, atEmail)) as AnyRecord;
  assert.deepEqual(acted, { ok: true, action: "notice.acknowledge", events: ["owner_notice.acknowledged"] });
  assert.equal((store.cycles.get(cycleId) as AnyRecord).version, before, "un aviso no cambia la versión del ciclo");
  assert.ok(store.notices[0].acknowledgedAt);
  assert.deepEqual(await actOnOwnerLink(deps, { token: ackToken }, atEmail), { ok: false, reason: "USED" });
  // El aviso leído ya no viaja en el recordatorio.
  await sendCycleEmail(deps, cycleId, new Date("2026-12-17T21:00:00.000Z"));
  assert.doesNotMatch(sent[1].html as string, /El lunes empezamos/);
  const ledger = store.ledger.get(cycleId) as AnyRecord[];
  assert.ok(ledger.every((row) => !JSON.stringify(row.payload).includes("7:30")), "el texto del aviso no entra al registro");
});

test("aviso del dueño: un enlace por correo, texto de 3 a 500 caracteres, y vuelve para repartirlo sin entrar al registro", async () => {
  const { store, sent, deps } = setup();
  const cycleId = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, cycleId, atEmail);
  const token = tokenFor(sent[0].html as string, "Dejar un aviso a la cuadrilla");
  const preview = (await previewOwnerLink(deps, token, atEmail)) as AnyRecord;
  assert.deepEqual(preview.notice, { maxLength: 500 });
  assert.deepEqual(await actOnOwnerLink(deps, { token, message: "no" }, atEmail), { ok: false, reason: "INPUT_INVALID" });
  const acted = (await actOnOwnerLink(deps, { token, message: "Mañana llega el material a las 8" }, atEmail)) as AnyRecord;
  assert.equal(acted.ok, true);
  assert.deepEqual(acted.events, ["owner_notice.published"]);
  assert.equal(acted.ownerNotice.body, "Mañana llega el material a las 8");
  assert.equal(acted.ownerNotice.managerUserId, "mgr1");
  assert.equal(acted.ownerNotice.crewId, "crew1");
  assert.equal(store.notices[0].author, "OWNER");
  assert.deepEqual(await actOnOwnerLink(deps, { token, message: "otro aviso más" }, atEmail), { ok: false, reason: "USED" });
  const ledger = store.ledger.get(cycleId) as AnyRecord[];
  assert.ok(ledger.every((row) => !JSON.stringify(row.payload).includes("material")));
});

test("invitación: solo en el primer correo, con la clave dedicada, y sin el correo del dueño en lo guardado", async () => {
  const { store, sent, deps } = setup();
  const cycleId = store.addCycle(CYCLE, beforeEmail);
  (store.cycles.get(cycleId) as AnyRecord).invitation = { workerUserId: "w1", workerName: "Beto" };
  // Sin clave el correo sale igual, sin invitación.
  await sendCycleEmail(deps, cycleId, atEmail);
  assert.doesNotMatch(sent[0].html as string, /owner-invitation/);
  assert.equal(store.referrals.length, 0);

  const second = setup();
  const id2 = second.store.addCycle(CYCLE, beforeEmail);
  (second.store.cycles.get(id2) as AnyRecord).invitation = { workerUserId: "w1", workerName: "Beto" };
  const withKey = { ...second.deps, referralHashKey: REFERRAL_KEY };
  await sendCycleEmail(withKey, id2, atEmail);
  const html = second.sent[0].html as string;
  assert.match(html, /Beto te invita a SEMSEproject/);
  const match = html.match(/owner-invitation#t=([A-Za-z0-9_-]+)/);
  assert.ok(match);
  assert.equal(second.store.referrals.length, 1);
  assert.ok(!JSON.stringify(second.store.referrals).includes("owner@example.com"), "solo el HMAC del correo");
  // El recordatorio no repite la invitación.
  await sendCycleEmail(withKey, id2, new Date("2026-12-17T21:00:00.000Z"));
  assert.doesNotMatch(second.sent[1].html as string, /owner-invitation/);

  const token = match[1];
  const preview = (await previewReferral(withKey, token, atEmail)) as AnyRecord;
  assert.equal(preview.valid, true);
  assert.equal(preview.invitedByName, "Beto");
  assert.deepEqual(await respondReferral(withKey, { token, response: "accept" }, atEmail), { ok: true, status: "ACCEPTED", next: "/register" });
  assert.deepEqual(await respondReferral(withKey, { token, response: "decline" }, atEmail), { ok: false, reason: "NOT_ACTIVE" });
});

test("invitación: si el dueño pidió no recibir más, el siguiente ciclo no lo vuelve a invitar", async () => {
  const { store, sent, deps } = setup();
  const withKey = { ...deps, referralHashKey: REFERRAL_KEY };
  const first = store.addCycle(PREVIOUS, new Date("2026-12-10T15:00:00.000Z"), [{ day: "2026-12-11", start: "07:00" }]);
  (store.cycles.get(first) as AnyRecord).invitation = { workerUserId: "w1", workerName: "Beto" };
  await sendCycleEmail(withKey, first, new Date("2026-12-10T17:00:00.000Z"));
  const token = (sent[0].html as string).match(/owner-invitation#t=([A-Za-z0-9_-]+)/)?.[1] as string;
  assert.deepEqual(await respondReferral(withKey, { token, response: "opt_out" }, new Date("2026-12-10T18:00:00.000Z")), {
    ok: true,
    status: "OPTED_OUT",
    next: null,
  });
  const next = store.addCycle(CYCLE, beforeEmail);
  (store.cycles.get(next) as AnyRecord).invitation = { workerUserId: "w2", workerName: "Carla" };
  await sendCycleEmail(withKey, next, atEmail);
  assert.doesNotMatch(sent.at(-1).html as string, /owner-invitation/);
  const requested = (store.ledger.get(next) as AnyRecord[]).find((row) => row.eventName === "owner_review.requested") as AnyRecord;
  assert.equal(requested.payload.invitation, "OPTED_OUT");
});

test("nota de bienvenida: solo en el primer correo, después del saludo; el recordatorio no la repite", async () => {
  const { store, sent, deps } = setup();
  const cycleId = store.addCycle(CYCLE, beforeEmail);
  (store.cycles.get(cycleId) as AnyRecord).welcomeNote = "Gracias por sumarte al piloto.";
  await sendCycleEmail(deps, cycleId, atEmail);
  const first = sent[0].text as string;
  assert.ok(first.startsWith("Hola Alex,\n\nGracias por sumarte al piloto.\n"));
  assert.match(sent[0].html as string, /<p>Gracias por sumarte al piloto\.<\/p>/);
  await sendCycleEmail(deps, cycleId, new Date("2026-12-17T21:00:00.000Z"));
  assert.ok(!(sent[1].text as string).includes("Gracias por sumarte"));
  assert.ok(!(sent[1].html as string).includes("Gracias por sumarte"));
});

test("horas registradas por el encargado: entran en la planilla del jueves con los trabajadores sin cuenta", async () => {
  const { store, sent, deps } = setup();
  store.entries = [];
  for (const worker of ["roster_a", "roster_b", "roster_c"]) {
    for (const day of ["2026-12-10", "2026-12-11"]) {
      const parsed = parseManualHours({ date: day, start: "08:00", end: "18:00", breakMinutes: 0 }, "America/New_York", beforeEmail) as AnyRecord;
      assert.equal(parsed.ok, true);
      store.entries.push(manualHoursToManifestEntry({ id: `${worker}-${day}`, rosterWorkerId: worker, ...parsed.value }));
    }
  }
  const id = store.addCycle(CYCLE, beforeEmail);
  const outcome = (await sendCycleEmail(deps, id, atEmail)) as AnyRecord;
  assert.equal(outcome.ok, true);
  const cycle = store.cycles.get(id) as AnyRecord;
  assert.equal(cycle.manifest.header.totalWorkedSeconds, 60 * 3600);
  assert.match(sent[0].html, /3 trabajadores/);
  assert.match(sent[0].html, /60(\.0)? horas/);
});

test("idioma inglés: el correo, los enlaces y la vista previa salen en inglés; la nota no se traduce", async () => {
  const { store, sent, deps } = setup();
  const cycleId = store.addCycle(CYCLE, beforeEmail);
  const row = store.cycles.get(cycleId) as AnyRecord;
  row.locale = "en";
  row.welcomeNote = "Thanks for joining the pilot.";
  await sendCycleEmail(deps, cycleId, atEmail);
  const text = sent[0].text as string;
  assert.ok(text.startsWith("Hi Alex,\n\nThanks for joining the pilot.\n"));
  assert.match(sent[0].subject as string, /Timesheet and plan for .+, week of 2026-12-17$/);
  assert.ok(text.includes("This week's timesheet"));
  assert.ok(text.includes("Work plan (Friday to Thursday)"));
  assert.ok(text.includes("Friday, Dec 18, start 7:00 AM"));
  assert.ok(text.includes("15.5 hours"));
  assert.ok(text.includes("nothing is approved unless you tap a button"));
  assert.equal(/[áéíóúñ¿]|Planilla|planilla|Hola/.test(`${sent[0].subject}\n${text}`), false, "sin restos en español");
  assert.deepEqual((sent[0].attachments as AnyRecord[]).map((file) => file.filename), ["timesheet-2026-12-17.jsonl", "timesheet-2026-12-17.csv"]);

  const token = tokenFor(sent[0].html, "Approve the timesheet");
  const preview = (await previewOwnerLink(deps, token, new Date("2026-12-17T18:00:00.000Z"))) as AnyRecord;
  assert.equal(preview.locale, "en");
  assert.equal(preview.timesheet.totalHoursLabel, "15.5 hours");
  assert.match(preview.timesheet.periodLabel, / to /);
});

test("idioma por defecto: sin idioma el ciclo sigue en español y la vista previa lo dice", async () => {
  const { store, sent, deps } = setup();
  const cycleId = store.addCycle(CYCLE, beforeEmail);
  await sendCycleEmail(deps, cycleId, atEmail);
  const token = tokenFor(sent[0].html, "Aprobar la planilla");
  const preview = (await previewOwnerLink(deps, token, new Date("2026-12-17T18:00:00.000Z"))) as AnyRecord;
  assert.equal(preview.locale, "es");
});
