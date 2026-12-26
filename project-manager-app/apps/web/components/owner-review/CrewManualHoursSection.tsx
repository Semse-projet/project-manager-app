"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, Plus, X } from "lucide-react";
import {
  SurfaceApiError,
  addOwnerRosterWorker,
  fetchOwnerManualHours,
  recordOwnerManualHours,
  removeOwnerRosterWorker,
  voidOwnerManualHours,
  type OwnerManualHours
} from "../../app/lib/module-surfaces-api";
import { Banner, Button, Field, Pill, inputStyle } from "../module-surface/ui";

/**
 * Horas que el encargado registra por los trabajadores de la cuadrilla (spec §13).
 * Para quien no tiene cuenta o no registra desde el Time Tracker. Las horas son netas:
 * el descanso que se indique se resta una vez. En la planilla del dueño cuentan como
 * "registradas por el encargado". Una fila no se edita: se anula y se registra otra.
 */

const REASONS: Record<string, string> = {
  INVALID_NAME: "Escribe el nombre del trabajador (hasta 80 caracteres).",
  DUPLICATE_NAME: "Ya hay un trabajador con ese nombre en la cuadrilla.",
  INVALID_DATE: "La fecha no es válida.",
  INVALID_TIME: "Las horas deben ir como HH:mm.",
  END_NOT_AFTER_START: "La salida debe ser después de la entrada, el mismo día.",
  INVALID_BREAK: "El descanso debe ser cero o más minutos.",
  NO_WORKED_TIME: "Con ese descanso no queda tiempo trabajado.",
  SHIFT_TOO_LONG: "Una jornada no puede pasar de 16 horas.",
  IN_FUTURE: "Solo se registran jornadas que ya terminaron.",
  TOO_OLD: "Solo se registran jornadas de los últimos 60 días.",
  WORKER_NOT_IN_CREW: "Uno de los trabajadores ya no está en la cuadrilla.",
  DAY_ALREADY_APPROVED: "El dueño ya aprobó ese día: sus horas ya no se cambian.",
  OVERLAP: "Uno de los trabajadores ya tiene horas registradas que se cruzan con esa jornada.",
  WORKER_NOT_FOUND: "Ese trabajador ya no está en la cuadrilla.",
  ENTRY_NOT_FOUND: "Esas horas ya no existen o ya se anularon."
};

function explain(error: unknown, fallback: string): string {
  if (error instanceof SurfaceApiError) return REASONS[error.message] ?? error.message;
  return error instanceof Error ? error.message : fallback;
}

function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString("es", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}

function clockLabel(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleTimeString("es", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false });
}

function hoursLabel(minutes: number): string {
  return `${(minutes / 60).toFixed(minutes % 60 === 0 ? 0 : 1)} h`;
}

const sectionTitle = { margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "var(--muted)" } as const;

export function CrewManualHoursSection({ orgId, cycleId, timesheetDays }: { orgId: string; cycleId: string; timesheetDays: string[] }) {
  const [data, setData] = useState<OwnerManualHours | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [newName, setNewName] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [form, setForm] = useState({ date: timesheetDays[0] ?? "", start: "08:00", end: "18:00", breakMinutes: "0" });

  useEffect(() => {
    let alive = true;
    fetchOwnerManualHours(orgId, cycleId)
      .then((value) => alive && setData(value))
      .catch((e: unknown) => alive && setError(explain(e, "No se pudieron cargar las horas")));
    return () => {
      alive = false;
    };
  }, [orgId, cycleId, reloadKey]);

  const inPeriod = useMemo(() => new Set(timesheetDays), [timesheetDays]);
  const periodMinutes = useMemo(
    () => (data?.entries ?? []).filter((entry) => inPeriod.has(entry.dayKey)).reduce((sum, entry) => sum + entry.workedMinutes, 0),
    [data, inPeriod]
  );

  async function run(key: string, action: () => Promise<string>) {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      setNote(await action());
      setReloadKey((value) => value + 1);
    } catch (e) {
      setError(explain(e, "No se pudo guardar"));
    } finally {
      setBusy(null);
    }
  }

  const breakMinutes = Number(form.breakMinutes);
  const canRecord = selected.size > 0 && Boolean(form.date) && Number.isInteger(breakMinutes) && breakMinutes >= 0;

  return (
    <section>
      <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 6 }}>
        <Clock size={14} aria-hidden /> Horas registradas por el encargado
      </h3>
      <p style={{ margin: "0 0 8px", fontSize: 12, color: "var(--muted)" }}>
        Para trabajadores sin cuenta o que no registran desde el Time Tracker. Las horas son netas y el dueño las ve como registradas por ti. No
        registres aquí a quien ya registra sus horas en el Time Tracker, o se contarán dos veces.
      </p>
      {error ? (
        <Banner tone="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      ) : null}
      {note ? (
        <Banner tone="ok" onDismiss={() => setNote(null)}>
          {note}
        </Banner>
      ) : null}
      {!data ? null : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>Trabajadores</span>
            {data.roster.length === 0 ? (
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--muted)" }}>Todavía no agregaste trabajadores.</p>
            ) : (
              <ul style={{ listStyle: "none", margin: "4px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: 6 }}>
                {data.roster.map((worker) => (
                  <li key={worker.id} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={selected.has(worker.id)}
                        onChange={(event) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(worker.id);
                            else next.delete(worker.id);
                            return next;
                          })
                        }
                      />
                      {worker.displayName}
                    </label>
                    <button
                      type="button"
                      aria-label={`Quitar a ${worker.displayName}`}
                      onClick={() =>
                        void run(`remove:${worker.id}`, async () => {
                          await removeOwnerRosterWorker(orgId, cycleId, worker.id);
                          setSelected((current) => {
                            const next = new Set(current);
                            next.delete(worker.id);
                            return next;
                          });
                          return `${worker.displayName} salió de la cuadrilla. Sus horas ya registradas se quedan.`;
                        })
                      }
                      style={{ border: "none", background: "transparent", cursor: "pointer", color: "var(--muted)", padding: 0 }}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <input
                value={newName}
                maxLength={80}
                placeholder="Nombre del trabajador"
                aria-label="Nombre del trabajador"
                onChange={(event) => setNewName(event.target.value)}
                style={{ ...inputStyle, flex: 1 }}
              />
              <Button
                icon={Plus}
                disabled={!newName.trim()}
                busy={busy === "add"}
                onClick={() =>
                  void run("add", async () => {
                    const result = await addOwnerRosterWorker(orgId, cycleId, newName.trim());
                    setNewName("");
                    return `${result.displayName} quedó en la cuadrilla.`;
                  })
                }
              >
                Agregar
              </Button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8 }}>
            <Field label="Día">
              <input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} style={inputStyle} />
            </Field>
            <Field label="Entrada">
              <input type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} style={inputStyle} />
            </Field>
            <Field label="Salida">
              <input type="time" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} style={inputStyle} />
            </Field>
            <Field label="Descanso (min)" hint="0 si las horas ya son netas">
              <input
                type="number"
                min={0}
                max={600}
                value={form.breakMinutes}
                onChange={(event) => setForm({ ...form, breakMinutes: event.target.value })}
                style={inputStyle}
              />
            </Field>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button
              variant="primary"
              icon={Clock}
              disabled={!canRecord}
              busy={busy === "record"}
              onClick={() =>
                void run("record", async () => {
                  const result = await recordOwnerManualHours(orgId, cycleId, {
                    rosterWorkerIds: [...selected],
                    date: form.date,
                    start: form.start,
                    end: form.end,
                    breakMinutes
                  });
                  return `Registradas ${hoursLabel(result.workedMinutes)} el ${dayLabel(result.dayKey)} para ${result.workers} ${result.workers === 1 ? "trabajador" : "trabajadores"}.`;
                })
              }
            >
              Registrar para {selected.size} {selected.size === 1 ? "trabajador" : "trabajadores"}
            </Button>
          </div>

          <div>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>
              Registradas (esta planilla: {hoursLabel(periodMinutes)})
            </span>
            {data.entries.length === 0 ? (
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--muted)" }}>Sin horas registradas en los últimos 60 días.</p>
            ) : (
              <ul style={{ listStyle: "none", margin: "4px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                {[...data.entries].reverse().map((entry) => (
                  <li key={entry.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <span style={{ flex: 1, color: "var(--ink)" }}>
                      <span style={{ textTransform: "capitalize" }}>{dayLabel(entry.dayKey)}</span> · {entry.workerName ?? "Trabajador"} ·{" "}
                      {clockLabel(entry.startedAt, data.timeZone)}–{clockLabel(entry.endedAt, data.timeZone)}
                      {entry.breakMinutes > 0 ? ` (−${entry.breakMinutes} min)` : ""}
                    </span>
                    <span style={{ color: "var(--muted)" }}>{hoursLabel(entry.workedMinutes)}</span>
                    {inPeriod.has(entry.dayKey) ? <Pill tone="brand">esta planilla</Pill> : null}
                    {entry.locked ? (
                      <Pill tone="ok">aprobado</Pill>
                    ) : (
                      <Button
                        busy={busy === `void:${entry.id}`}
                        onClick={() => {
                          const reason = window.prompt("¿Por qué anulas estas horas? (se guarda en el registro)");
                          if (!reason || reason.trim().length < 3) return;
                          void run(`void:${entry.id}`, async () => {
                            await voidOwnerManualHours(orgId, cycleId, entry.id, reason.trim());
                            return "Horas anuladas. Si eran un error de captura, registra la jornada correcta.";
                          });
                        }}
                      >
                        Anular
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
