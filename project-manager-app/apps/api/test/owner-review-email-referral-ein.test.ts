import test from "node:test";
import assert from "node:assert/strict";
import { buildOwnerReviewEmail, escapeHtml } from "../dist/modules/labor-engine/owner-review/owner-review-email.js";
import { createOwnerReferral, normalizeOwnerEmail, referralContactHash, resendOwnerReferral, respondToOwnerReferral } from "../dist/modules/labor-engine/owner-review/owner-referral.js";
import { aggregateEinChecks, einFingerprint, maskEin, normalizeEin, redactForModel, signEinReport } from "../dist/modules/labor-engine/owner-review/ein-verification.js";
import { OWNER_REVIEW_EVENT_NAMES } from "../dist/modules/labor-engine/owner-review/owner-review.events.js";

const link = (label: string) => ({ label, url: `https://app.semse.example/owner-review#t=${label}` });
const sheet = (overdue: boolean) => ({
  periodLabel: "10 al 16 de diciembre",
  workerCount: 4,
  totalHoursLabel: "152 h 30 min",
  complete: true,
  manifestSha256: "a".repeat(64),
  overdue,
  approve: link("Aprobar"),
  returnLink: link("Devolver"),
});
const baseEmail = {
  kind: "weekly" as const,
  cycleId: "c1",
  cycleDate: "2026-12-17",
  sendSeq: 0,
  ownerFirstName: "Alex",
  orgName: "Cuadrilla Demo",
  managerName: "Encargado",
  previousPending: [],
  timesheet: sheet(false),
  planDays: [{ day: "2026-12-18", dayLabel: "Viernes 18", startLabel: "7:00", crewLabel: "4 personas", confirm: link("Confirmar"), decline: link("No se trabaja"), changeStart: link("Cambiar hora") }],
  notices: [{ title: "Aviso", body: "Traer <casco>" }],
  invitation: null,
  manifestJsonl: "{}\n",
};
const KEY = "k".repeat(32);

test("correo: orden de secciones, escape de HTML, adjunto y clave de idempotencia", () => {
  const email = buildOwnerReviewEmail({ ...baseEmail, previousPending: [{ cycleDate: "2026-12-10", section: sheet(true), manifestJsonl: "{}\n" }] });
  assert.ok(email.text.indexOf("Planilla anterior todavía pendiente") < email.text.indexOf("Planilla de esta semana"));
  assert.ok(email.text.indexOf("Planilla de esta semana") < email.text.indexOf("Plan de trabajo"));
  assert.ok(email.text.indexOf("Plan de trabajo") < email.text.indexOf("Avisos"));
  assert.ok(email.html.includes("Traer &lt;casco&gt;"));
  assert.equal(email.html.includes("<casco>"), false);
  assert.match(email.subject, /^Pendiente: /);
  assert.equal(email.idempotencyKey, "owner-review/c1/weekly/0");
  assert.deepEqual(email.attachments.map((file) => file.filename), ["planilla-2026-12-10.jsonl", "planilla-2026-12-17.jsonl"]);
  assert.equal(escapeHtml(`"&'`), "&quot;&amp;&#39;");
});

test("correo: los recordatorios avisan que los enlaces viejos ya no sirven y exigen https", () => {
  const reminder = buildOwnerReviewEmail({ ...baseEmail, kind: "reminder", sendSeq: 2, timesheet: sheet(true) });
  assert.match(reminder.text, /ya no sirven/);
  assert.match(reminder.subject, /planilla atrasada/);
  assert.throws(() => buildOwnerReviewEmail({ ...baseEmail, kind: "reminder", sendSeq: 0 }));
  assert.throws(() => buildOwnerReviewEmail({ ...baseEmail, timesheet: { ...sheet(false), approve: { label: "x", url: "http://x.example" } } }));
  assert.throws(() => buildOwnerReviewEmail({ ...baseEmail, timesheet: null, planDays: [], notices: [] }));
});

test("invitación al patrón: una activa por contacto, reenvío rota el token, baja respetada", () => {
  assert.equal(normalizeOwnerEmail(" Owner@Example.COM "), "owner@example.com");
  const contactHash = referralContactHash(KEY, "owner@example.com");
  assert.equal(contactHash, referralContactHash(KEY, "OWNER@example.com"));
  const now = new Date("2026-12-17T17:00:00Z");
  const first = createOwnerReferral([], { id: "r1", tenantId: "t", workerRef: "w1", invitedByRef: "m", contactHash }, now);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.deepEqual(createOwnerReferral([first.referral], { id: "r2", tenantId: "t", workerRef: "w1", invitedByRef: "m", contactHash }, now), { ok: false, reason: "ACTIVE_REFERRAL_EXISTS" });
  assert.deepEqual(resendOwnerReferral(first.referral, now, []), { ok: false, reason: "RESEND_TOO_SOON" });
  const resent = resendOwnerReferral(first.referral, new Date(now.getTime() + 2 * 86_400_000), []);
  assert.equal(resent.ok, true);
  if (!resent.ok) return;
  assert.deepEqual(respondToOwnerReferral(resent.referral, first.token, "accept", now), { ok: false, reason: "TOKEN_MISMATCH" });
  const optOut = respondToOwnerReferral(resent.referral, resent.token, "opt_out", new Date(now.getTime() + 30 * 86_400_000));
  assert.equal(optOut.ok, true);
  if (!optOut.ok) return;
  assert.deepEqual(createOwnerReferral([optOut.referral], { id: "r3", tenantId: "t", workerRef: "w2", invitedByRef: "m", contactHash }, now), { ok: false, reason: "OPTED_OUT" });
  assert.throws(() => referralContactHash("corta", "owner@example.com"));
});

test("EIN: formato, prefijos imposibles, máscara, huella y redacción antes del modelo", () => {
  const parsed = normalizeEin("12-3456789");
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(maskEin(parsed.ein), "XX-XXX6789");
  assert.equal(einFingerprint(KEY, parsed.ein), einFingerprint(KEY, (normalizeEin("123456789") as any).ein));
  assert.deepEqual(normalizeEin("00-1234567"), { ok: false, reason: "EIN_PREFIX" });
  assert.deepEqual(normalizeEin("12-345678"), { ok: false, reason: "EIN_FORMAT" });
  assert.equal(redactForModel("EIN 12-3456789 y SSN 123-45-6789"), "EIN [REDACTED_EIN] y SSN [REDACTED_SSN]");
});

test("EIN: veredicto y los cuatro controles de la firma del encargado", () => {
  const pass = [{ id: "format", outcome: "pass", detail: "" }, { id: "duplicate", outcome: "pass", detail: "" }, { id: "name_match", outcome: "pass", detail: "" }] as any;
  assert.equal(aggregateEinChecks(pass).verdict, "pass_ready");
  assert.equal(aggregateEinChecks([...pass.slice(0, 2), { id: "name_match", outcome: "warn", detail: "" }]).verdict, "needs_review");
  assert.equal(aggregateEinChecks(pass.slice(0, 2)).verdict, "needs_review");
  assert.equal(aggregateEinChecks([...pass, { id: "duplicate", outcome: "fail", detail: "" }]).verdict, "blocked");
  const now = new Date("2026-12-17T17:00:00Z");
  const sign = { signerRole: "manager" as const, ownerNoticeQueued: true, externalReviewerCopyQueued: true, now };
  assert.deepEqual(signEinReport({ ...sign, verdict: "blocked" }), { ok: false, reason: "VERDICT_BLOCKED" });
  assert.deepEqual(signEinReport({ ...sign, verdict: "needs_review" }), { ok: false, reason: "REASON_REQUIRED" });
  assert.deepEqual(signEinReport({ ...sign, verdict: "pass_ready", ownerNoticeQueued: false }), { ok: false, reason: "OWNER_NOTICE_REQUIRED" });
  assert.deepEqual(signEinReport({ ...sign, verdict: "pass_ready", externalReviewerCopyQueued: false }), { ok: false, reason: "EXTERNAL_COPY_REQUIRED" });
  const ok = signEinReport({ ...sign, verdict: "needs_review", reason: "Nombre comercial distinto del legal, confirmado por teléfono" });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.grantExpiresAt.toISOString(), "2027-12-17T17:00:00.000Z");
});

test("los nombres de evento propuestos siguen el formato dominio.accion del catálogo", () => {
  for (const name of OWNER_REVIEW_EVENT_NAMES) assert.match(name, /^[a-z_]+\.[a-z_]+$/);
  assert.equal(new Set(OWNER_REVIEW_EVENT_NAMES).size, OWNER_REVIEW_EVENT_NAMES.length);
});

test("una baja por una invitación vieja bloquea el reenvío de otra al mismo contacto", () => {
  const contactHash = referralContactHash(KEY, "owner@example.com");
  const now = new Date("2026-12-17T17:00:00Z");
  const old = createOwnerReferral([], { id: "r1", tenantId: "t", workerRef: "w1", invitedByRef: "m", contactHash }, now);
  assert.equal(old.ok, true);
  if (!old.ok) return;
  const later = new Date(now.getTime() + 8 * 86_400_000);
  const replacement = createOwnerReferral([old.referral], { id: "r2", tenantId: "t", workerRef: "w1", invitedByRef: "m", contactHash }, later);
  assert.equal(replacement.ok, true);
  if (!replacement.ok) return;
  const optOut = respondToOwnerReferral(old.referral, old.token, "opt_out", later);
  assert.equal(optOut.ok, true);
  if (!optOut.ok) return;
  const resendAt = new Date(later.getTime() + 2 * 86_400_000);
  assert.deepEqual(resendOwnerReferral(replacement.referral, resendAt, [optOut.referral]), { ok: false, reason: "OPTED_OUT" });
  const otherContact = { ...optOut.referral, contactHash: referralContactHash(KEY, "otro@example.com") };
  assert.equal(resendOwnerReferral(replacement.referral, resendAt, [otherContact]).ok, true);
});

test("el adjunto de texto va a Resend como bytes UTF-8 idénticos", async () => {
  const { toResendAttachment } = await import("../dist/infrastructure/email/email.service.js");
  const { createHash } = await import("node:crypto");
  const text = '{"día":"jueves","horas":8}\n';
  const converted = toResendAttachment({ filename: "planilla.jsonl", content: text, contentType: "application/x-ndjson" });
  assert.ok(Buffer.isBuffer(converted.content));
  assert.equal(createHash("sha256").update(converted.content).digest("hex"), createHash("sha256").update(text, "utf8").digest("hex"));
  assert.equal(converted.contentType, "application/x-ndjson");
});

test("correo: la nota de bienvenida va justo después del saludo, escapada, y nunca en un recordatorio", () => {
  const note = "Gracias por ser la primera empresa <piloto>.\nAl final te haremos unas preguntas.";
  const weekly = buildOwnerReviewEmail({ ...baseEmail, welcomeNote: note });
  const lines = weekly.text.split("\n");
  assert.equal(lines[0], "Hola Alex,");
  assert.equal(lines[2], "Gracias por ser la primera empresa <piloto>.");
  assert.ok(weekly.text.indexOf("Al final te haremos") < weekly.text.indexOf("Encargado te envía"));
  assert.ok(weekly.html.includes("<p>Gracias por ser la primera empresa &lt;piloto&gt;.<br>Al final te haremos unas preguntas.</p>"));
  assert.ok(weekly.html.indexOf("Hola Alex") < weekly.html.indexOf("Gracias por ser"));

  const reminder = buildOwnerReviewEmail({ ...baseEmail, kind: "reminder", sendSeq: 1, welcomeNote: note });
  assert.ok(!reminder.text.includes("Gracias por ser"));
  assert.ok(!reminder.html.includes("Gracias por ser"));

  const blank = buildOwnerReviewEmail({ ...baseEmail, welcomeNote: "   " });
  assert.equal(blank.text.split("\n")[2], "Encargado te envía la planilla y el plan de la cuadrilla de Cuadrilla Demo.");
});

test("correo en inglés: mismo orden, textos en inglés, y sin repetir el nombre cuando el encargado es la empresa", () => {
  const email = buildOwnerReviewEmail({
    ...baseEmail,
    locale: "en",
    managerName: "Cuadrilla Demo",
    previousPending: [{ cycleDate: "2026-12-10", section: sheet(true), manifestJsonl: "{}\n" }],
    invitation: { invitedByName: "Sam", steps: ["Open it."], accept: link("View") },
  });
  assert.equal(email.text.split("\n")[0], "Hi Alex,");
  assert.ok(email.text.includes("Here are the timesheet and the work plan for the Cuadrilla Demo crew."));
  assert.ok(email.text.indexOf("Earlier timesheet still pending (week of 2026-12-10)") < email.text.indexOf("This week's timesheet"));
  assert.ok(email.text.includes("4 workers"));
  assert.ok(email.text.includes("Sam invites you to use SEMSEproject"));
  assert.match(email.subject, /^Pending: Timesheet and plan for Cuadrilla Demo, week of 2026-12-17$/);
  assert.deepEqual(email.attachments.map((file) => file.filename), ["timesheet-2026-12-10.jsonl", "timesheet-2026-12-17.jsonl"]);
  const reminder = buildOwnerReviewEmail({ ...baseEmail, locale: "en", kind: "reminder", sendSeq: 1 });
  assert.match(reminder.subject, /^Reminder: Cuadrilla Demo, week of 2026-12-17$/);
  assert.ok(reminder.text.includes("Reminder from Encargado: some items"));
});

test("correo en español: igual que antes cuando no se elige idioma", () => {
  const implicit = buildOwnerReviewEmail(baseEmail);
  const explicit = buildOwnerReviewEmail({ ...baseEmail, locale: "es" });
  assert.equal(implicit.text, explicit.text);
  assert.equal(implicit.bodySha256, explicit.bodySha256);
  assert.ok(implicit.text.includes("4 trabajadores"));
});

test("an owner review names the job in either email locale without changing its attachment", () => {
  const timesheet = { ...sheet(false), scopeLabel: "Site <A>" };
  const es = buildOwnerReviewEmail({ ...baseEmail, timesheet, locale: "es" });
  const en = buildOwnerReviewEmail({ ...baseEmail, timesheet, locale: "en", kind: "reminder", sendSeq: 1 });
  assert.ok(es.text.includes("Obra: Site <A>. No es la nómina completa."));
  assert.ok(en.text.includes("Job: Site <A>. This is not the full payroll total."));
  assert.ok(en.html.includes("Site &lt;A&gt;"));
  assert.deepEqual(es.attachments.map(({ content, contentType }) => ({ content, contentType })), en.attachments.map(({ content, contentType }) => ({ content, contentType })));
});
