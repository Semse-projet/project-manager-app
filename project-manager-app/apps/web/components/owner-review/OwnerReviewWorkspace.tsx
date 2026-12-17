"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, Building2, CalendarCheck, ChevronRight, Mail, Megaphone, PauseCircle, Plus, RefreshCw, Send, ShieldCheck, ShieldAlert, UserPlus, X } from "lucide-react";
import {
  SurfaceApiError,
  createOwnerCycle,
  fetchMyOrganizations,
  fetchOrgCrews,
  fetchOwnerCycle,
  fetchOwnerCycles,
  pauseOwnerCycleReminders,
  postOwnerCycleNotice,
  prepareOwnerBusinessIdentity,
  sendOwnerCycleNow,
  setOwnerCycleInvitation,
  setOwnerCycleEmailLocale,
  setOwnerCycleWelcomeNote,
  type Crew,
  type OrgSummary,
  type OwnerCycleDetail,
  type OwnerCycleSummary,
  type BusinessIdentityVerdict,
  type OwnerPlanDayState,
  type OwnerTimesheetDayState,
  type OwnerTimesheetSummary
} from "../../app/lib/module-surfaces-api";
import {
  Banner,
  Button,
  ConfirmDialog,
  Empty,
  Field,
  Loading,
  Panel,
  Pill,
  Stat,
  StatGrid,
  formatDate,
  inputStyle,
  type Tone
} from "../module-surface/ui";
import { CrewManualHoursSection } from "./CrewManualHoursSection";

/**
 * Manager side of the owner's weekly email confirmation.
 * Spec: docs/specs/labor/owner-email-confirmation.spec.md (APPROVED v0.3).
 *
 * The manager sets up one cycle per crew and Thursday: who the owner is and the
 * next week's plan. The owner answers from the email link (no account). This
 * screen shows what each cycle waits on and lets the manager send now or pause
 * the reminders. The API decides everything: org:labor:manage (403) and the
 * feature flag SEMSE_OWNER_EMAIL_APPROVAL_ENABLED (404 when off).
 *
 * Friday pay never waits on the owner's answer (decision K6): this screen only
 * reports the approval state, it does not hold anything.
 */

type Gate = "ok" | "disabled" | "forbidden" | "no-org";

const TIME_ZONES = [
  { id: "America/New_York", label: "Este (Nueva York)" },
  { id: "America/Chicago", label: "Centro (Chicago)" },
  { id: "America/Denver", label: "Montaña (Denver)" },
  { id: "America/Phoenix", label: "Arizona (Phoenix)" },
  { id: "America/Los_Angeles", label: "Pacífico (Los Ángeles)" }
];
const START_TIMES = ["06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00"];
const DEFAULT_START = "07:00";

/** The API's reasons, said the way a manager would understand them. */
const REASONS: Record<string, string> = {
  CYCLE_DATE_INVALID: "La fecha del ciclo no es válida.",
  CYCLE_DATE_NOT_THURSDAY: "El ciclo empieza siempre un jueves: elige un jueves.",
  CYCLE_ALREADY_PAST: "Ese jueves ya pasó y su plan ya terminó.",
  CYCLE_ALREADY_EXISTS: "Esa cuadrilla ya tiene un ciclo para ese jueves.",
  PLAN_DAY_OUT_OF_RANGE: "Los días del plan deben ir del viernes al jueves siguiente.",
  PLAN_DAY_DUPLICATED: "Hay un día repetido en el plan.",
  START_TIME_INVALID: "La hora de inicio debe estar entre 6:00 y 9:00, cada 30 minutos.",
  TIME_ZONE_INVALID: "La zona horaria no es válida.",
  CYCLE_CHANGED: "El ciclo cambió mientras tanto. Actualiza y vuelve a intentarlo.",
  PERIOD_OPEN: "La semana de horas todavía no cerró: el correo sale cuando termina el miércoles.",
  SETTLED: "Este ciclo ya está cerrado.",
  NOTHING_PENDING: "El dueño ya respondió todo: no hay nada que enviar.",
  NOT_DUE: "Todavía no toca enviar este ciclo."
};

function explain(error: unknown, fallback: string): string {
  if (error instanceof SurfaceApiError) return REASONS[error.message] ?? error.message;
  return error instanceof Error ? error.message : fallback;
}

/* ── Day keys (YYYY-MM-DD) are calendar days: format them in UTC so the browser's zone never shifts them. ── */

function dayLabel(day: string, long = false): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString("es", {
    timeZone: "UTC",
    weekday: long ? "long" : "short",
    day: "numeric",
    month: "short"
  });
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Today's calendar day in a time zone. */
function todayIn(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/** The next `count` Thursdays from today (today included when it is one). */
function upcomingThursdays(timeZone: string, count = 4): string[] {
  const today = todayIn(timeZone);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const first = addDays(today, (4 - weekday + 7) % 7);
  return Array.from({ length: count }, (_, i) => addDays(first, i * 7));
}

function clockLabel(start?: { hour: number; minute: number } | null): string {
  if (!start) return "sin hora";
  return `${start.hour}:${String(start.minute).padStart(2, "0")}`;
}

function defaultZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return TIME_ZONES.some((z) => z.id === zone) ? zone : TIME_ZONES[0].id;
  } catch {
    return TIME_ZONES[0].id;
  }
}

const TIMESHEET_SUMMARY: Record<OwnerTimesheetSummary, { tone: Tone; label: string }> = {
  APPROVED: { tone: "ok", label: "Horas aprobadas" },
  PENDING: { tone: "warn", label: "Horas sin respuesta" },
  RETURNED: { tone: "error", label: "Horas devueltas" },
  EMPTY: { tone: "muted", label: "Sin horas" }
};
const TIMESHEET_DAY: Record<OwnerTimesheetDayState, { tone: Tone; label: string }> = {
  APPROVED: { tone: "ok", label: "Aprobado" },
  PENDING: { tone: "warn", label: "Sin respuesta" },
  RETURNED: { tone: "error", label: "Devuelto" }
};
const PLAN_DAY: Record<OwnerPlanDayState, { tone: Tone; label: string }> = {
  PROPOSED: { tone: "warn", label: "Por confirmar" },
  CONFIRMED: { tone: "ok", label: "Confirmado" },
  DECLINED: { tone: "error", label: "No se trabaja" },
  EXPIRED: { tone: "muted", label: "Empezó sin confirmar" }
};
const LEDGER_EVENT: Record<string, string> = {
  "owner_review.requested": "Correo enviado al dueño",
  "owner_review.attested": "El dueño aprobó las horas",
  "labor_hours.final_approved": "El dueño aprobó las horas (aprobación final)",
  "owner_review.returned": "El dueño devolvió horas",
  "owner_review.reminders_paused": "Recordatorios pausados",
  "crew_work_plan.confirmed": "El dueño confirmó el plan",
  "crew_work_plan.changed": "El dueño cambió la hora de inicio",
  "crew_work_plan.expired": "Un día empezó sin confirmar",
  "owner_notice.published": "Aviso publicado para la cuadrilla",
  "owner_notice.acknowledged": "Aviso leído",
  "owner_referral.sent": "Invitación enviada al dueño"
};
const EIN_VERDICT: Record<BusinessIdentityVerdict, { tone: Tone; label: string }> = {
  pass_ready: { tone: "ok", label: "Lista para firmar" },
  needs_review: { tone: "warn", label: "Por revisar" },
  blocked: { tone: "error", label: "Bloqueada" },
};

const EIN_CHECK_LABEL: Record<string, string> = {
  format: "Formato",
  duplicate: "Duplicados",
  name_match: "Nombre legal",
  document: "Documento del IRS",
  agent_review: "Revisión del agente",
};

const CHECK_TONE: Record<"pass" | "warn" | "fail", Tone> = { pass: "ok", warn: "warn", fail: "error" };

const REFERRAL_STATUS: Record<string, { tone: Tone; label: string }> = {
  SENT: { tone: "brand", label: "Enviada, sin respuesta" },
  ACCEPTED: { tone: "ok", label: "Aceptada" },
  DECLINED: { tone: "muted", label: "No por ahora" },
  EXPIRED: { tone: "muted", label: "Venció" },
  OPTED_OUT: { tone: "warn", label: "Pidió no recibir más" }
};
const LEDGER_ACTOR: Record<string, string> = { system: "Sistema", owner_link: "Dueño (enlace)", manager: "Encargado" };

/** What a cycle waits on, in one line. */
function cycleNextStep(cycle: OwnerCycleSummary): { tone: Tone; text: string } {
  if (cycle.status === "SETTLED") return { tone: "ok", text: "Cerrado: el dueño respondió todo." };
  if (cycle.timesheet === "RETURNED") return { tone: "error", text: "El dueño devolvió horas: revísalas con la cuadrilla." };
  if (cycle.paused) return { tone: "muted", text: "Recordatorios pausados." };
  if (cycle.sentCount === 0) {
    return { tone: "brand", text: cycle.nextSendAt ? `Primer correo programado: ${formatDate(cycle.nextSendAt, true)}.` : "Primer correo sin programar." };
  }
  if (cycle.overdue) return { tone: "warn", text: "El dueño no ha respondido a tiempo." };
  return { tone: "muted", text: cycle.nextSendAt ? `Próximo recordatorio: ${formatDate(cycle.nextSendAt, true)}.` : "Esperando al dueño." };
}

export function OwnerReviewWorkspace() {
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [orgId, setOrgId] = useState("");
  const [gate, setGate] = useState<Gate>("ok");
  const [crews, setCrews] = useState<Crew[]>([]);
  const [cycles, setCycles] = useState<OwnerCycleSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetchMyOrganizations()
      .then((list) => {
        const rows = (list ?? []).filter((o) => typeof o.id === "string");
        setOrgs(rows);
        if (rows[0]) setOrgId(rows[0].id);
        else {
          setGate("no-org");
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "No se pudieron cargar tus empresas");
        setLoading(false);
      });
  }, []);

  // A response from a superseded load (the user switched company) must not write state.
  const loadGeneration = useRef(0);

  const load = useCallback(async () => {
    if (!orgId) return;
    const generation = ++loadGeneration.current;
    const current = () => generation === loadGeneration.current;
    setLoading(true);
    setError(null);
    setCycles([]);
    setCrews([]);
    setSelected(null);
    try {
      const list = await fetchOwnerCycles(orgId);
      if (!current()) return;
      setCycles(list ?? []);
      setGate("ok");
      // Crews feed the form and the names; their own flag may be off.
      const crewList = await fetchOrgCrews(orgId).catch(() => [] as Crew[]);
      if (!current()) return;
      setCrews(crewList ?? []);
    } catch (e) {
      if (!current()) return;
      if (e instanceof SurfaceApiError && e.status === 404) setGate("disabled");
      else if (e instanceof SurfaceApiError && e.status === 403) setGate("forbidden");
      else setError(explain(e, "No se pudieron cargar los ciclos"));
    } finally {
      if (current()) setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(key: string, task: () => Promise<void>) {
    setBusy(key);
    setError(null);
    setFlash(null);
    try {
      await task();
    } catch (e) {
      setError(explain(e, "La acción falló"));
    } finally {
      setBusy(null);
    }
  }

  const crewName = useMemo(() => {
    const names = new Map(crews.map((c) => [c.crewId, c.name]));
    return (crewId: string) => names.get(crewId) ?? "Cuadrilla";
  }, [crews]);

  const open = cycles.filter((c) => c.status !== "SETTLED");
  const waiting = open.filter((c) => c.sentCount > 0 && !c.paused && (c.timesheet === "PENDING" || c.plan.pending > 0));
  const returned = cycles.filter((c) => c.timesheet === "RETURNED");

  const header = (
    <Panel
      title="Empresa"
      icon={Building2}
      actions={
        <Button icon={RefreshCw} onClick={() => void load()} busy={loading} disabled={!orgId}>
          Actualizar
        </Button>
      }
    >
      {orgs.length > 1 ? (
        <Field label="Confirmaciones de">
          {/* Mientras se crea, envía o pausa, no se cambia de empresa: la recarga usaría la empresa anterior. */}
          <select value={orgId} onChange={(e) => setOrgId(e.target.value)} disabled={busy !== null} style={inputStyle}>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name ?? o.id}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p style={{ margin: 0, fontSize: 14, color: "var(--ink)", fontWeight: 600 }}>{orgs[0]?.name ?? (orgId || "—")}</p>
      )}
    </Panel>
  );

  if (gate === "no-org") {
    return (
      <Panel>
        <Empty icon={Building2} title="No perteneces a ninguna empresa" description="La confirmación del dueño se configura desde la cuenta de la empresa." />
      </Panel>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {header}
      {error ? <Banner tone="error" onDismiss={() => setError(null)}>{error}</Banner> : null}
      {flash ? <Banner tone="ok" onDismiss={() => setFlash(null)}>{flash}</Banner> : null}

      {loading && cycles.length === 0 ? (
        <Loading label="Cargando confirmaciones…" />
      ) : gate === "disabled" ? (
        <Panel>
          <Empty
            icon={Mail}
            title="La confirmación por correo aún no está activa"
            description="Cuando se active para tu empresa, aquí podrás programar el correo semanal al dueño y ver lo que aprobó."
          />
        </Panel>
      ) : gate === "forbidden" ? (
        <Panel>
          <Empty icon={Mail} title="Tu rol no puede gestionar estas confirmaciones" description="Solo quien administra las horas de la empresa puede programar el correo al dueño." />
        </Panel>
      ) : (
        <>
          <StatGrid>
            <Stat label="Ciclos abiertos" value={open.length} tone="brand" />
            <Stat label="Esperan al dueño" value={waiting.length} tone={waiting.length ? "warn" : "muted"} hint="Ya enviados y sin respuesta completa" />
            <Stat label="Atrasados" value={open.filter((c) => c.overdue).length} tone={open.some((c) => c.overdue) ? "warn" : "muted"} />
            <Stat label="Con horas devueltas" value={returned.length} tone={returned.length ? "error" : "muted"} hint="Necesitan tu revisión" />
          </StatGrid>

          <Banner tone="brand">
            El pago del viernes sigue su curso aunque el dueño no haya respondido. Esta confirmación queda como registro para la relación con el dueño.
          </Banner>

          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", alignItems: "start" }}>
            <CreateCyclePanel
              key={orgId}
              orgId={orgId}
              crews={crews}
              busy={busy === "create"}
              onCreate={(input) =>
                run("create", async () => {
                  const created = await createOwnerCycle(orgId, input);
                  setFlash(`Listo. El primer correo a ${input.owner.email} está programado para ${formatDate(created.firstSendAt, true)}.`);
                  await load();
                  setSelected(created.cycleId);
                })
              }
            />
            <Panel title="Ciclos" icon={CalendarCheck}>
              {cycles.length === 0 ? (
                <Empty icon={CalendarCheck} title="Todavía no hay ciclos" description="Crea el primero: elige la cuadrilla, el jueves del correo y el plan de la semana siguiente." />
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                  {cycles.map((cycle) => (
                    <CycleRow key={cycle.cycleId} cycle={cycle} crewName={crewName(cycle.crewId)} active={selected === cycle.cycleId} onOpen={() => setSelected(cycle.cycleId)} />
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {selected ? (
            <CycleDetail
              key={selected}
              orgId={orgId}
              cycleId={selected}
              crewName={crewName}
              busy={busy}
              onClose={() => setSelected(null)}
              onSend={(cycle) =>
                run("send", async () => {
                  const outcome = await sendOwnerCycleNow(orgId, cycle.cycleId);
                  setFlash(
                    outcome.delivered
                      ? `${outcome.kind === "weekly" ? "Correo semanal" : "Recordatorio"} enviado a ${cycle.ownerEmail}.`
                      : `El correo quedó registrado pero el proveedor no confirmó la entrega a ${cycle.ownerEmail}. Revisa la dirección.`
                  );
                  await load();
                  setSelected(cycle.cycleId);
                })
              }
              onPause={(cycle) =>
                run("pause", async () => {
                  await pauseOwnerCycleReminders(orgId, cycle.cycleId);
                  setFlash(`Recordatorios pausados para ${cycle.ownerFirstName}. El enlace del último correo sigue sirviendo.`);
                  await load();
                  setSelected(cycle.cycleId);
                })
              }
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function CycleRow({ cycle, crewName, active, onOpen }: { cycle: OwnerCycleSummary; crewName: string; active: boolean; onOpen: () => void }) {
  const summary = TIMESHEET_SUMMARY[cycle.timesheet] ?? TIMESHEET_SUMMARY.EMPTY;
  const next = cycleNextStep(cycle);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        style={{
          width: "100%",
          textAlign: "left",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: 12,
          borderRadius: 12,
          border: `1px solid ${active ? "var(--brand)" : "var(--border)"}`,
          background: "var(--bg)",
          color: "var(--ink)",
          cursor: "pointer"
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 14 }}>{crewName}</strong>
            <span style={{ fontSize: 12, color: "var(--muted)" }}>{dayLabel(cycle.cycleDate, true)}</span>
            <span style={{ fontSize: 12, color: "var(--faint)" }}>· {cycle.ownerFirstName}</span>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Pill tone={summary.tone}>{summary.label}</Pill>
            {cycle.plan.total > 0 ? (
              <Pill tone={cycle.plan.pending > 0 ? "warn" : "ok"}>
                Plan {cycle.plan.total - cycle.plan.pending - cycle.plan.expired}/{cycle.plan.total}
              </Pill>
            ) : null}
            {cycle.overdue && cycle.status !== "SETTLED" ? <Pill tone="warn">Atrasado</Pill> : null}
            {cycle.paused ? <Pill tone="muted">Pausado</Pill> : null}
          </div>
          <span style={{ fontSize: 12, color: `var(--${next.tone === "brand" ? "muted" : next.tone})` }}>{next.text}</span>
        </div>
        <ChevronRight size={16} style={{ color: "var(--faint)", flexShrink: 0 }} aria-hidden />
      </button>
    </li>
  );
}

function CreateCyclePanel({
  orgId,
  crews,
  busy,
  onCreate
}: {
  orgId: string;
  crews: Crew[];
  busy: boolean;
  onCreate: (input: { crewId: string; scopeBindingId: string; cycleDate: string; timeZone: string; owner: { email: string; firstName: string }; plan: Array<{ day: string; start: string }> }) => void;
}) {
  const [timeZone, setTimeZone] = useState(defaultZone);
  const thursdays = useMemo(() => upcomingThursdays(timeZone), [timeZone]);
  const [crewId, setCrewId] = useState("");
  const [scopeId, setScopeId] = useState("");
  const [scopes, setScopes] = useState<Array<{ bindingId: string; label: string }>>([]);
  const [scopeState, setScopeState] = useState<"initial" | "loading" | "ready" | "error">("initial");
  useEffect(() => {
    if (!crewId) return;
    const stop = new AbortController();
    fetch(`/api/semse/organizations/${encodeURIComponent(orgId)}/owner-review/cycles?view=scopes&crewId=${encodeURIComponent(crewId)}`, { signal: stop.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("No se pudieron cargar las obras.");
        const payload = await res.json();
        if (!Array.isArray(payload.data)) throw new Error("Respuesta inválida.");
        if (!stop.signal.aborted) { setScopes(payload.data); setScopeState("ready"); }
      })
      .catch(() => { if (!stop.signal.aborted) setScopeState("error"); });
    return () => stop.abort();
  }, [crewId, orgId]);
  const [cycleDate, setCycleDate] = useState("");
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  // Plan days are Friday … next Thursday. Weekdays start checked; the weekend does not.
  const [plan, setPlan] = useState<Record<number, { on: boolean; start: string }>>(() =>
    Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i, { on: i !== 1 && i !== 2, start: DEFAULT_START }]))
  );
  const [confirming, setConfirming] = useState(false);

  const date = thursdays.includes(cycleDate) ? cycleDate : thursdays[0];
  const planDays = Array.from({ length: 7 }, (_, i) => addDays(date, i + 1));
  const chosen = planDays.flatMap((day, i) => (plan[i]?.on ? [{ day, start: plan[i].start }] : []));
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const ready = Boolean(crewId) && scopes.some((scope) => scope.bindingId === scopeId) && firstName.trim().length > 0 && emailOk;
  const zoneLabel = TIME_ZONES.find((z) => z.id === timeZone)?.label ?? timeZone;
  const input = { crewId, scopeBindingId: scopeId, cycleDate: date, timeZone, owner: { email: email.trim(), firstName: firstName.trim() }, plan: chosen };

  return (
    <Panel title="Nuevo ciclo" icon={Plus}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) setConfirming(true);
        }}
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        <Field label="Cuadrilla" hint={crews.length ? undefined : "No hay cuadrillas activas. Créalas en «Obras y cuadrillas»."}>
          <select value={crewId} onChange={(e) => { setCrewId(e.target.value); setScopeId(""); setScopes([]); setScopeState(e.target.value ? "loading" : "initial"); }} required style={inputStyle}>
            <option value="">Selecciona una cuadrilla…</option>
            {crews.map((c) => (
              <option key={c.crewId} value={c.crewId}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Obra" hint={scopeState === "error" ? "No se pudieron cargar las obras." : scopeState === "loading" ? "Cargando obras…" : scopeState === "ready" && !scopes.length ? "La cuadrilla no tiene una obra vinculada." : "El informe incluye solo las horas vinculadas a esta obra. Las horas manuales sin obra siguen en la planilla de cuadrilla."}>
          <select value={scopeId} onChange={(e) => setScopeId(e.target.value)} disabled={!scopes.length} required style={inputStyle}>
            <option value="">Selecciona una obra.</option>
            {scopes.map((scope) => <option key={scope.bindingId} value={scope.bindingId}>{scope.label}</option>)}
          </select>
        </Field>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
          <Field label="Jueves del correo" hint="Sale a las 12:00 con las horas de jueves a miércoles.">
            <select value={date} onChange={(e) => setCycleDate(e.target.value)} style={inputStyle}>
              {thursdays.map((d) => (
                <option key={d} value={d}>
                  {dayLabel(d, true)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Zona horaria">
            <select value={timeZone} onChange={(e) => setTimeZone(e.target.value)} style={inputStyle}>
              {TIME_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
          <Field label="Nombre del dueño">
            <input value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={60} required style={inputStyle} placeholder="Ej. Ana" autoComplete="off" />
          </Field>
          <Field label="Correo del dueño" hint="No necesita cuenta: responde desde el correo.">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} required style={inputStyle} placeholder="dueno@empresa.com" autoComplete="off" />
          </Field>
        </div>

        <fieldset style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 12, margin: 0 }}>
          <legend style={{ padding: "0 6px", fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>Plan que el dueño confirma (viernes a jueves)</legend>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {planDays.map((day, i) => {
              const row = plan[i];
              return (
                <li key={day} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <label style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: row.on ? "var(--ink)" : "var(--faint)", cursor: "pointer" }}>
                    <input type="checkbox" checked={row.on} onChange={() => setPlan((p) => ({ ...p, [i]: { ...p[i], on: !p[i].on } }))} />
                    <span style={{ textTransform: "capitalize" }}>{dayLabel(day, true)}</span>
                  </label>
                  <select
                    aria-label={`Hora de inicio del ${dayLabel(day, true)}`}
                    value={row.start}
                    disabled={!row.on}
                    onChange={(e) => setPlan((p) => ({ ...p, [i]: { ...p[i], start: e.target.value } }))}
                    style={{ ...inputStyle, width: 110 }}
                  >
                    {START_TIMES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ul>
          <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--muted)" }}>
            Los días sin marcar no se le piden. El dueño puede confirmar, cambiar la hora (6:00 a 9:00) o decir que no se trabaja.
          </p>
        </fieldset>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button type="submit" variant="primary" icon={CalendarCheck} busy={busy} disabled={!ready}>
            Programar correo
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirming}
        title="Programar el correo al dueño"
        confirmLabel="Programar"
        busy={busy}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onCreate(input);
        }}
      >
        El jueves {dayLabel(date, true)} a las 12:00 ({zoneLabel}) le llegará a {input.owner.email} un correo con las horas de {scopes.find((scope) => scope.bindingId === scopeId)?.label ?? "la obra elegida"} y{" "}
        {chosen.length === 0 ? "ningún día de plan" : chosen.length === 1 ? "1 día de plan" : `${chosen.length} días de plan`}. Si no responde, recibe
        recordatorios hasta que conteste o los pauses.
      </ConfirmDialog>
    </Panel>
  );
}

function CycleDetail({
  orgId,
  cycleId,
  crewName,
  busy,
  onClose,
  onSend,
  onPause
}: {
  orgId: string;
  cycleId: string;
  crewName: (crewId: string) => string;
  busy: string | null;
  onClose: () => void;
  onSend: (cycle: OwnerCycleDetail) => void;
  onPause: (cycle: OwnerCycleDetail) => void;
}) {
  const [cycle, setCycle] = useState<OwnerCycleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<"send" | "pause" | null>(null);
  const [noticeDraft, setNoticeDraft] = useState("");
  const [inviteWorker, setInviteWorker] = useState("");
  const [welcomeDraft, setWelcomeDraft] = useState("");
  const [localBusy, setLocalBusy] = useState<"notice" | "invite" | "welcome" | "locale" | "ein" | null>(null);
  const [einDraft, setEinDraft] = useState({ ein: "", declaredLegalName: "", documentLegalName: "", documentKind: "" });
  const [note, setNote] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    fetchOwnerCycle(orgId, cycleId)
      .then((data) => {
        if (!alive) return;
        setCycle(data);
        setInviteWorker(data.invitation?.workerUserId ?? "");
        setWelcomeDraft(data.welcomeNote ?? "");
      })
      .catch((e: unknown) => alive && setError(explain(e, "No se pudo abrir el ciclo")));
    return () => {
      alive = false;
    };
  }, [orgId, cycleId, reloadKey]);

  async function saveNotice() {
    const body = noticeDraft.trim();
    if (body.length < 3 || localBusy) return;
    setLocalBusy("notice");
    setNote(null);
    try {
      await postOwnerCycleNotice(orgId, cycleId, body);
      setNoticeDraft("");
      setNote("Aviso guardado. Sale en el siguiente correo al dueño, con un botón para marcarlo como leído.");
      setReloadKey((key) => key + 1);
    } catch (e) {
      setError(explain(e, "No se pudo guardar el aviso"));
    } finally {
      setLocalBusy(null);
    }
  }

  async function saveEmailLocale(locale: "es" | "en") {
    if (localBusy || !cycle || (cycle.emailLocale ?? "es") === locale) return;
    setLocalBusy("locale");
    setNote(null);
    try {
      await setOwnerCycleEmailLocale(orgId, cycleId, locale);
      setNote(locale === "en" ? "Los correos al dueño y la página de sus botones saldrán en inglés." : "Los correos al dueño y la página de sus botones saldrán en español.");
      setReloadKey((key) => key + 1);
    } catch (e) {
      setError(explain(e, "No se pudo cambiar el idioma"));
    } finally {
      setLocalBusy(null);
    }
  }

  async function saveWelcomeNote() {
    if (localBusy) return;
    const text = welcomeDraft.trim();
    setLocalBusy("welcome");
    setNote(null);
    try {
      await setOwnerCycleWelcomeNote(orgId, cycleId, text || null);
      setNote(text ? "La nota irá en el primer correo, justo después del saludo." : "Sin nota de bienvenida en este ciclo.");
      setReloadKey((key) => key + 1);
    } catch (e) {
      setError(explain(e, "No se pudo guardar la nota"));
    } finally {
      setLocalBusy(null);
    }
  }

  async function saveInvitation(workerUserId: string | null) {
    if (localBusy) return;
    setLocalBusy("invite");
    setNote(null);
    try {
      const result = await setOwnerCycleInvitation(orgId, cycleId, workerUserId);
      setNote(
        workerUserId
          ? result.keyConfigured
            ? "La invitación irá al final del primer correo."
            : "Guardado, pero la invitación no saldrá hasta que se configure la clave de invitaciones en el servidor."
          : "Sin invitación en este ciclo."
      );
      setReloadKey((key) => key + 1);
    } catch (e) {
      setError(explain(e, "No se pudo guardar la invitación"));
    } finally {
      setLocalBusy(null);
    }
  }

  async function runEinAgent() {
    if (localBusy) return;
    setLocalBusy("ein");
    setNote(null);
    try {
      const kind = einDraft.documentKind;
      await prepareOwnerBusinessIdentity(orgId, cycleId, {
        ein: einDraft.ein,
        declaredLegalName: einDraft.declaredLegalName,
        documentLegalName: einDraft.documentLegalName.trim() || null,
        documentKind: kind === "IRS_CP575" || kind === "IRS_147C" || kind === "OTHER" ? kind : null,
      });
      // El EIN no se queda en pantalla: solo vuelve enmascarado en el informe.
      setEinDraft((draft) => ({ ...draft, ein: "" }));
      setNote("Informe del EIN listo. El número completo no se guardó.");
      setReloadKey((key) => key + 1);
    } catch (e) {
      setError(explain(e, "No se pudo preparar el informe del EIN"));
    } finally {
      setLocalBusy(null);
    }
  }

  const settled = cycle?.status === "SETTLED";
  const paused = cycle?.progress.paused === true;
  const integrity = cycle?.ledger.integrity;

  return (
    <Panel
      title={cycle ? `${crewName(cycle.crewId)} · ${dayLabel(cycle.cycleDate, true)}` : "Ciclo"}
      icon={CalendarCheck}
      actions={
        <Button variant="ghost" icon={X} onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      {error ? (
        <Banner tone="error">{error}</Banner>
      ) : !cycle ? (
        <Loading label="Abriendo ciclo…" />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 13, color: "var(--muted)" }}>
            <Mail size={14} aria-hidden />
            <span style={{ color: "var(--ink)", fontWeight: 600 }}>{cycle.ownerFirstName}</span>
            <span>{cycle.ownerEmail}</span>
            <span>· {cycle.sentCount === 0 ? "sin correos enviados" : cycle.sentCount === 1 ? "1 correo enviado" : `${cycle.sentCount} correos enviados`}</span>
            {cycle.lastSentAt ? <span>· último {formatDate(cycle.lastSentAt, true)}</span> : null}
          </div>

          {cycle.returnReason ? (
            <Banner tone="error">
              <strong>El dueño devolvió horas.</strong> Su motivo: «{cycle.returnReason.trim()}»
              <br />
              Revísalas con la cuadrilla y corrige lo que haga falta.
            </Banner>
          ) : null}
          {cycle.pending.overdue && !settled ? <Banner tone="warn">El dueño no respondió a tiempo. Puedes enviarle un recordatorio ahora.</Banner> : null}

          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))" }}>
            <section>
              <h3 style={sectionTitle}>Horas de la semana</h3>
              <DayList
                rows={cycle.progress.timesheet.map((row) => ({ day: row.day, ...TIMESHEET_DAY[row.state] }))}
                empty="No hay días de horas en este ciclo."
              />
            </section>
            <section>
              <h3 style={sectionTitle}>Plan de la semana siguiente</h3>
              <DayList
                rows={cycle.progress.plan.map((row) => ({ day: row.day, extra: clockLabel(row.plannedStart), ...PLAN_DAY[row.state] }))}
                empty="No se pidió plan en este ciclo."
              />
            </section>
          </div>

          {note ? <Banner tone="ok">{note}</Banner> : null}

          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))" }}>
            <section>
              <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 6 }}>
                <Megaphone size={14} aria-hidden /> Avisos
              </h3>
              {(cycle.notices ?? []).length === 0 ? (
                <p style={{ margin: "0 0 8px", fontSize: 13, color: "var(--muted)" }}>Todavía no hay avisos en este ciclo.</p>
              ) : (
                <ul style={{ listStyle: "none", margin: "0 0 10px", padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {(cycle.notices ?? []).map((notice) => (
                    <li key={notice.id} style={{ fontSize: 13, padding: "8px 10px", borderRadius: 10, border: "1px solid var(--line)" }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                        <Pill tone={notice.author === "OWNER" ? "brand" : "muted"}>{notice.author === "OWNER" ? "Del dueño" : "Tuyo"}</Pill>
                        <span style={{ color: "var(--faint)", fontSize: 12 }}>{formatDate(notice.createdAt, true)}</span>
                        {notice.author === "MANAGER" ? (
                          <span style={{ marginLeft: "auto", fontSize: 12, color: notice.acknowledgedAt ? "var(--ok, #15803d)" : "var(--muted)" }}>
                            {notice.acknowledgedAt ? "Leído" : "Sin leer"}
                          </span>
                        ) : null}
                      </div>
                      <span style={{ color: "var(--ink)" }}>{notice.body}</span>
                    </li>
                  ))}
                </ul>
              )}
              {settled ? null : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <Field label="Aviso para el dueño (va en el siguiente correo)">
                    <textarea
                      value={noticeDraft}
                      maxLength={500}
                      rows={3}
                      onChange={(event) => setNoticeDraft(event.target.value)}
                      style={{ ...inputStyle, minHeight: 72, resize: "vertical" }}
                    />
                  </Field>
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button icon={Megaphone} onClick={() => void saveNotice()} disabled={noticeDraft.trim().length < 3} busy={localBusy === "notice"}>
                      Guardar aviso
                    </Button>
                  </div>
                </div>
              )}
            </section>
            <CrewManualHoursSection orgId={orgId} cycleId={cycleId} timesheetDays={(cycle.progress?.timesheet ?? []).map((day) => day.day)} />
            <section>
              <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 6 }}>
                <Mail size={14} aria-hidden /> Idioma del correo
              </h3>
              <Field label="Idioma del correo al dueño y de la página de sus botones (la nota y los avisos van tal como los escribes)">
                <select
                  value={cycle.emailLocale ?? "es"}
                  onChange={(event) => void saveEmailLocale(event.target.value === "en" ? "en" : "es")}
                  disabled={localBusy !== null}
                  style={inputStyle}
                >
                  <option value="es">Español</option>
                  <option value="en">English</option>
                </select>
              </Field>
            </section>
            <section>
              <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 6 }}>
                <Mail size={14} aria-hidden /> Nota de bienvenida
              </h3>
              {cycle.sentCount > 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
                  {cycle.welcomeNote ? "La nota viajó en el primer correo." : "Este ciclo salió sin nota de bienvenida."}
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <Field label="Nota para el dueño (opcional, va solo en el primer correo, después del saludo)">
                    <textarea
                      value={welcomeDraft}
                      maxLength={1000}
                      rows={4}
                      onChange={(event) => setWelcomeDraft(event.target.value)}
                      style={{ ...inputStyle, minHeight: 88, resize: "vertical" }}
                    />
                  </Field>
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button
                      icon={Megaphone}
                      onClick={() => void saveWelcomeNote()}
                      disabled={welcomeDraft.trim() === (cycle.welcomeNote ?? "")}
                      busy={localBusy === "welcome"}
                    >
                      Guardar nota
                    </Button>
                  </div>
                </div>
              )}
            </section>
            <section>
              <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 6 }}>
                <UserPlus size={14} aria-hidden /> Invitación al dueño
              </h3>
              {cycle.invitation?.referral ? (
                <p style={{ margin: "0 0 8px", fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
                  <Pill tone={REFERRAL_STATUS[cycle.invitation.referral.status]?.tone ?? "muted"}>
                    {REFERRAL_STATUS[cycle.invitation.referral.status]?.label ?? cycle.invitation.referral.status}
                  </Pill>
                  <span style={{ color: "var(--muted)" }}>vence {formatDate(cycle.invitation.referral.expiresAt)}</span>
                </p>
              ) : null}
              {cycle.sentCount > 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
                  {cycle.invitation?.workerUserId ? "La invitación viajó en el primer correo." : "Este ciclo salió sin invitación."}
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <Field label="En nombre de (opcional, va al final del primer correo)">
                    <select value={inviteWorker} onChange={(event) => setInviteWorker(event.target.value)} style={inputStyle}>
                      <option value="">Sin invitación</option>
                      {(cycle.crewMembers ?? []).map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {member.displayName ?? "Trabajador sin nombre"}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {cycle.invitationKeyConfigured === false ? (
                    <span style={{ fontSize: 12, color: "var(--muted)" }}>La clave de invitaciones no está configurada: el correo saldrá sin invitación.</span>
                  ) : null}
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button
                      icon={UserPlus}
                      onClick={() => void saveInvitation(inviteWorker || null)}
                      disabled={(inviteWorker || null) === (cycle.invitation?.workerUserId ?? null)}
                      busy={localBusy === "invite"}
                    >
                      Guardar invitación
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>

          <section>
            <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 6 }}>
              <BadgeCheck size={14} aria-hidden /> Empresa del dueño (EIN)
            </h3>
            {cycle.businessIdentity ? (
              <div style={{ marginBottom: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                <p style={{ margin: 0, fontSize: 13, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Pill tone={EIN_VERDICT[cycle.businessIdentity.verdict].tone}>{EIN_VERDICT[cycle.businessIdentity.verdict].label}</Pill>
                  <span style={{ color: "var(--ink)" }}>{cycle.businessIdentity.report.maskedEin}</span>
                  <span style={{ color: "var(--muted)" }}>{formatDate(cycle.businessIdentity.createdAt, true)}</span>
                </p>
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                  {cycle.businessIdentity.report.checks.map((check) => (
                    <li key={check.id} style={{ display: "flex", gap: 8, fontSize: 12, alignItems: "baseline" }}>
                      <Pill tone={CHECK_TONE[check.outcome]}>{EIN_CHECK_LABEL[check.id] ?? check.id}</Pill>
                      <span style={{ color: "var(--muted)" }}>{check.detail}</span>
                    </li>
                  ))}
                </ul>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>
                  La firma del encargado todavía no está disponible: falta el aviso al dueño con enlace para anular y la copia para el revisor externo.
                </span>
              </div>
            ) : (
              <p style={{ margin: "0 0 8px", fontSize: 13, color: "var(--muted)" }}>
                Todavía no hay informe. El agente compara el nombre legal con el documento del IRS y busca el mismo EIN con otro nombre. No confirma nada con el IRS.
              </p>
            )}
            {cycle.businessIdentityKeyConfigured === false ? (
              <span style={{ fontSize: 12, color: "var(--muted)" }}>La clave del EIN no está configurada en el servidor: el informe no se puede preparar.</span>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 8 }}>
                <Field label="EIN (no se guarda completo)">
                  <input
                    value={einDraft.ein}
                    onChange={(event) => setEinDraft({ ...einDraft, ein: event.target.value })}
                    placeholder="12-3456789"
                    inputMode="numeric"
                    autoComplete="off"
                    spellCheck={false}
                    style={inputStyle}
                  />
                </Field>
                <Field label="Nombre legal que declaró el dueño">
                  <input value={einDraft.declaredLegalName} onChange={(event) => setEinDraft({ ...einDraft, declaredLegalName: event.target.value })} style={inputStyle} />
                </Field>
                <Field label="Nombre en el documento (opcional)">
                  <input value={einDraft.documentLegalName} onChange={(event) => setEinDraft({ ...einDraft, documentLegalName: event.target.value })} style={inputStyle} />
                </Field>
                <Field label="Documento">
                  <select value={einDraft.documentKind} onChange={(event) => setEinDraft({ ...einDraft, documentKind: event.target.value })} style={inputStyle}>
                    <option value="">Sin documento</option>
                    <option value="IRS_CP575">Carta CP 575 del IRS</option>
                    <option value="IRS_147C">Carta 147C del IRS</option>
                    <option value="OTHER">Otro documento</option>
                  </select>
                </Field>
                <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end" }}>
                  <Button
                    icon={BadgeCheck}
                    onClick={() => void runEinAgent()}
                    disabled={einDraft.ein.replace(/\D/g, "").length !== 9 || einDraft.declaredLegalName.trim().length < 2}
                    busy={localBusy === "ein"}
                  >
                    Preparar informe
                  </Button>
                </div>
              </div>
            )}
          </section>

          <section>
            <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 8 }}>
              Registro
              {integrity?.ok ? (
                <Pill tone="ok" icon={ShieldCheck}>
                  Íntegro
                </Pill>
              ) : (
                <Pill tone="error" icon={ShieldAlert}>
                  Alterado
                </Pill>
              )}
            </h3>
            {cycle.ledger.entries.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Todavía no hay movimientos.</p>
            ) : (
              <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                {cycle.ledger.entries.map((entry) => (
                  <li key={entry.seq} style={{ display: "flex", gap: 10, fontSize: 12 }}>
                    <span style={{ color: "var(--faint)", minWidth: 128 }}>{formatDate(entry.occurredAt, true)}</span>
                    <span style={{ flex: 1, color: "var(--ink)" }}>{LEDGER_EVENT[entry.eventName] ?? entry.eventName}</span>
                    <span style={{ color: "var(--muted)" }}>{LEDGER_ACTOR[entry.actor] ?? entry.actor}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Button icon={PauseCircle} onClick={() => setAsk("pause")} disabled={settled || paused} busy={busy === "pause"}>
              {paused ? "Recordatorios pausados" : "Pausar recordatorios"}
            </Button>
            <Button variant="primary" icon={Send} onClick={() => setAsk("send")} disabled={settled} busy={busy === "send"}>
              Enviar ahora
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={ask === "send"}
        title="Enviar el correo ahora"
        confirmLabel="Enviar"
        busy={busy === "send"}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          if (cycle) onSend(cycle);
        }}
      >
        Le llegará ahora a {cycle?.ownerEmail} un correo con lo que tiene pendiente. Es un correo real: no se puede deshacer.
      </ConfirmDialog>
      <ConfirmDialog
        open={ask === "pause"}
        title="Pausar los recordatorios"
        confirmLabel="Pausar"
        busy={busy === "pause"}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          if (cycle) onPause(cycle);
        }}
      >
        {cycle?.ownerFirstName} dejará de recibir recordatorios de este ciclo. El enlace del último correo sigue funcionando, y puedes mandarle uno a mano
        con «Enviar ahora».
      </ConfirmDialog>
    </Panel>
  );
}

const sectionTitle = { margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "var(--muted)" } as const;

function DayList({ rows, empty }: { rows: Array<{ day: string; tone: Tone; label: string; extra?: string }>; empty: string }) {
  if (rows.length === 0) return <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{empty}</p>;
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      {rows.map((row) => (
        <li key={row.day} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <span style={{ flex: 1, color: "var(--ink)", textTransform: "capitalize" }}>{dayLabel(row.day, true)}</span>
          {row.extra ? <span style={{ color: "var(--muted)", fontSize: 12 }}>{row.extra}</span> : null}
          <Pill tone={row.tone}>{row.label}</Pill>
        </li>
      ))}
    </ul>
  );
}
