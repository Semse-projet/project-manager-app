"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarX, Eye, History, RotateCcw, Send } from "lucide-react";
import {
  SurfaceApiError,
  declareOwnerDay,
  fetchOwnerCoverage,
  previewOwnerEmail,
  reopenOwnerTimesheet,
  sendOwnerCorrection,
  voidOwnerDayDeclaration,
  type OwnerCoverage,
  type OwnerDayCoverageState,
  type OwnerEmailPreview,
  type OwnerSendVersion
} from "../../app/lib/module-surfaces-api";
import { Banner, Button, Field, Pill, inputStyle, type Tone } from "../module-surface/ui";

/**
 * INC-C8-MAIL-001: conciliar la planilla desde la plataforma, sin SQL ni desarrolladores.
 *
 * - Ver, por trabajador y día, qué está registrado, qué falta y qué se declaró sin trabajo.
 *   La ausencia de registros NO es cero horas: un día solo cuenta como "no se trabajó" si se declara.
 * - Declarar descansos (toda la cuadrilla o un trabajador) y ausencias, con motivo; anular con motivo.
 * - Ver la vista previa exacta del correo que saldría ahora (los enlaces van tachados).
 * - Reabrir una planilla ya aprobada o devuelta y mandar ya una versión corregida, con motivo.
 * - Ver las versiones enviadas, que nunca se sobrescriben.
 *
 * Las horas se agregan o anulan en "Horas registradas por el encargado" (la sección de al lado).
 */

const REASONS: Record<string, string> = {
  INVALID_DAY: "Ese día no es válido o todavía no terminó.",
  TOO_OLD: "Solo se concilian días de los últimos 60 días.",
  ABSENCE_NEEDS_WORKER: "Una ausencia es de un trabajador: elige quién.",
  WORKER_NOT_IN_CREW: "Ese trabajador no es de la cuadrilla.",
  DAY_ALREADY_APPROVED: "El dueño ya aprobó ese día. Reabre la planilla para corregirlo.",
  ALREADY_DECLARED: "Ese día ya está declarado para esa persona (o para toda la cuadrilla).",
  DECLARATION_NOT_FOUND: "Esa declaración ya no existe o ya se anuló.",
  NOTHING_TO_REOPEN: "La planilla ya está pendiente: no hay nada que reabrir.",
  REASON_INVALID: "Escribe un motivo de 3 a 500 caracteres.",
  CORRECTION_REASON_INVALID: "Escribe un motivo de 3 a 500 caracteres.",
  NOTHING_SENT_YET: "Todavía no salió ningún correo de este ciclo: usa \"Enviar ahora\".",
  PERIOD_OPEN: "La semana de la planilla todavía no cerró.",
  SETTLED: "El ciclo está cerrado. Reabre la planilla para corregirla.",
  NOTHING_PENDING: "No hay nada pendiente que mandar. Si quieres corregir una planilla ya respondida, reábrela primero.",
  CYCLE_CHANGED: "Alguien cambió este ciclo al mismo tiempo. Vuelve a intentarlo."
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

const hours = (seconds: number) => `${(seconds / 3600).toFixed(seconds % 3600 === 0 ? 0 : 1)} h`;

const CELL: Record<OwnerDayCoverageState, { label: string; tone: Tone }> = {
  WORKED: { label: "", tone: "ok" },
  REST_CONFIRMED: { label: "Descanso", tone: "muted" },
  ABSENT_CONFIRMED: { label: "Ausente", tone: "muted" },
  MISSING: { label: "Falta", tone: "warn" }
};

const STATE_TEXT: Record<string, { tone: Tone; text: string }> = {
  COMPLETE: { tone: "ok", text: "Completa: cada trabajador tiene horas o un día declarado sin trabajo." },
  CONFIRMED_ZERO: { tone: "ok", text: "Cero confirmado: todos los días están declarados sin trabajo." },
  INCOMPLETE: { tone: "warn", text: "Incompleta: faltan días. No se puede aprobar hasta completarla." },
  NO_RECORDS: { tone: "error", text: "Sin registros: falta toda la información. El envío automático la retiene; no salen cero horas como si fueran un hecho." }
};

const sectionTitle = { margin: "0 0 8px", fontSize: 13, fontWeight: 700, color: "var(--muted)" } as const;
const cellStyle = { padding: "6px 8px", borderBottom: "1px solid var(--line)", fontSize: 13, textAlign: "center" as const, whiteSpace: "nowrap" as const };

export function TimesheetReconciliationSection({
  orgId,
  cycleId,
  ownerEmail,
  sentCount,
  timesheetAnswered,
  versions,
  onChanged
}: {
  orgId: string;
  cycleId: string;
  ownerEmail: string;
  sentCount: number;
  /** true si la planilla ya está aprobada o devuelta (hay que reabrirla para corregir). */
  timesheetAnswered: boolean;
  versions: OwnerSendVersion[];
  onChanged: () => void;
}) {
  const [data, setData] = useState<OwnerCoverage | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [declaration, setDeclaration] = useState({ dayKey: "", workerRef: "", kind: "REST" as "REST" | "ABSENT", reason: "" });
  const [voidReason, setVoidReason] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [preview, setPreview] = useState<OwnerEmailPreview | null>(null);
  const [checked, setChecked] = useState(false);
  const [openVersion, setOpenVersion] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetchOwnerCoverage(orgId, cycleId)
      .then((value) => {
        if (!alive) return;
        setData(value);
        setDeclaration((current) => ({ ...current, dayKey: current.dayKey || value.days[0] || "" }));
      })
      .catch((e: unknown) => alive && setError(explain(e, "No se pudo cargar la conciliación")));
    return () => {
      alive = false;
    };
  }, [orgId, cycleId, reloadKey]);

  const names = useMemo(() => new Map((data?.coverage?.workers ?? []).map((worker) => [worker.workerRef, worker.displayName || "Sin nombre"])), [data]);

  async function run(key: string, action: () => Promise<unknown>, success: string) {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      await action();
      setNote(success);
      setPreview(null);
      setChecked(false);
      setReloadKey((value) => value + 1);
      onChanged();
    } catch (e: unknown) {
      setError(explain(e, "No se pudo completar"));
    } finally {
      setBusy(null);
    }
  }

  async function loadPreview() {
    setBusy("preview");
    setError(null);
    try {
      setPreview(await previewOwnerEmail(orgId, cycleId, correctionReason.trim() || null));
      setChecked(false);
    } catch (e: unknown) {
      setError(explain(e, "No se pudo armar la vista previa"));
    } finally {
      setBusy(null);
    }
  }

  const state = data?.coverage ? STATE_TEXT[data.coverage.state] : null;
  const reasonOk = correctionReason.trim().length >= 3;

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-label="Conciliación de la planilla">
      <h3 style={{ ...sectionTitle, display: "flex", alignItems: "center", gap: 6 }}>
        <CalendarX size={14} aria-hidden /> Conciliación de la planilla
      </h3>
      {error ? <Banner tone="error" onDismiss={() => setError(null)}>{error}</Banner> : null}
      {note ? <Banner tone="ok" onDismiss={() => setNote(null)}>{note}</Banner> : null}
      {state ? <Banner tone={state.tone}>{state.text}</Banner> : null}
      {data && !data.coverage ? <Banner tone="warn">No se pudo saber quién debía trabajar en este período.</Banner> : null}

      {data?.coverage ? (
        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", minWidth: "100%" }}>
            <thead>
              <tr>
                <th style={{ ...cellStyle, textAlign: "left" }}>Trabajador</th>
                {data.days.map((day) => (
                  <th key={day} style={cellStyle} scope="col">
                    {dayLabel(day)}
                  </th>
                ))}
                <th style={cellStyle}>Total</th>
              </tr>
            </thead>
            <tbody>
              {data.coverage.workers.map((worker) => (
                <tr key={worker.workerRef}>
                  <th scope="row" style={{ ...cellStyle, textAlign: "left" }}>
                    {worker.displayName || "Sin nombre"}
                  </th>
                  {data.days.map((day) => {
                    const cell = worker.days.find((row) => row.dayKey === day);
                    if (!cell) return <td key={day} style={{ ...cellStyle, color: "var(--muted)" }}>—</td>;
                    const look = CELL[cell.state];
                    return (
                      <td key={day} style={cellStyle}>
                        <Pill tone={look.tone}>{cell.state === "WORKED" ? hours(cell.workedSeconds) : look.label}</Pill>
                      </td>
                    );
                  })}
                  <td style={{ ...cellStyle, fontWeight: 700 }}>{hours(worker.workedSeconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--muted)" }}>
            Total de la semana: {hours(data.totalWorkedSeconds)}. «Falta» = no hay horas ni un día declarado sin trabajo. Agrega las horas en la sección «Horas registradas por el encargado» o declara el día abajo.
          </p>
        </div>
      ) : null}

      {data ? (
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", alignItems: "end" }}>
          <Field label="Día">
            <select value={declaration.dayKey} onChange={(event) => setDeclaration({ ...declaration, dayKey: event.target.value })} style={inputStyle}>
              {data.days.map((day) => (
                <option key={day} value={day}>
                  {dayLabel(day)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quién">
            <select value={declaration.workerRef} onChange={(event) => setDeclaration({ ...declaration, workerRef: event.target.value })} style={inputStyle}>
              <option value="">Toda la cuadrilla</option>
              {[...names.entries()].map(([ref, name]) => (
                <option key={ref} value={ref}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Qué pasó">
            <select value={declaration.kind} onChange={(event) => setDeclaration({ ...declaration, kind: event.target.value === "ABSENT" ? "ABSENT" : "REST" })} style={inputStyle}>
              <option value="REST">Descanso (no se trabajó)</option>
              <option value="ABSENT">Ausencia (no vino)</option>
            </select>
          </Field>
          <Field label="Motivo (opcional)">
            <input value={declaration.reason} maxLength={300} onChange={(event) => setDeclaration({ ...declaration, reason: event.target.value })} style={inputStyle} />
          </Field>
          <Button
            icon={CalendarX}
            busy={busy === "declare"}
            disabled={!declaration.dayKey || (declaration.kind === "ABSENT" && !declaration.workerRef)}
            onClick={() =>
              void run(
                "declare",
                () => declareOwnerDay(orgId, cycleId, { dayKey: declaration.dayKey, kind: declaration.kind, workerRef: declaration.workerRef || null, reason: declaration.reason.trim() || null }),
                "Día declarado. La planilla se recalcula sola."
              )
            }
          >
            Declarar día sin trabajo
          </Button>
        </div>
      ) : null}

      {data && data.declarations.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 13, color: "var(--muted)" }}>Días declarados sin trabajo en esta semana (anular deja constancia):</span>
          <Field label="Motivo para anular">
            <input value={voidReason} maxLength={300} onChange={(event) => setVoidReason(event.target.value)} style={inputStyle} />
          </Field>
          {data.declarations.map((row) => (
            <div key={row.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Pill tone="muted">{row.kind === "REST" ? "Descanso" : "Ausencia"}</Pill>
              <span style={{ fontSize: 14 }}>
                {dayLabel(row.dayKey)} · {row.workerRef ? names.get(row.workerRef) ?? "Trabajador" : "Toda la cuadrilla"}
              </span>
              <Button variant="ghost" busy={busy === `void-${row.id}`} disabled={voidReason.trim().length < 3} onClick={() => void run(`void-${row.id}`, () => voidOwnerDayDeclaration(orgId, cycleId, row.id, voidReason.trim()), "Declaración anulada.")}>
                Anular
              </Button>
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
        <h4 style={{ ...sectionTitle, margin: 0 }}>Revisar y corregir el correo al dueño</h4>
        <Field label={`Motivo de la corrección (va en el correo a ${ownerEmail})`} hint="Ejemplo: faltaban las horas del 10 al 12 de diciembre.">
          <textarea value={correctionReason} maxLength={500} rows={2} onChange={(event) => setCorrectionReason(event.target.value)} style={{ ...inputStyle, minHeight: 56, resize: "vertical" }} />
        </Field>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {timesheetAnswered ? (
            <Button icon={RotateCcw} busy={busy === "reopen"} disabled={!reasonOk} onClick={() => void run("reopen", () => reopenOwnerTimesheet(orgId, cycleId, correctionReason.trim()), "Planilla reabierta. La respuesta anterior del dueño queda en el historial.")}>
              Reabrir la planilla
            </Button>
          ) : null}
          <Button icon={Eye} busy={busy === "preview"} onClick={() => void loadPreview()}>
            Ver vista previa
          </Button>
        </div>
        {preview ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Banner tone={preview.approvable ? "ok" : "warn"}>
              {preview.approvable ? "El dueño podrá aprobarla." : "Incompleta: el correo sale sin botón de aprobar y lo dice expresamente."} Para: {ownerEmail}. Asunto: «{preview.subject}». Adjuntos: {preview.attachments.map((file) => file.filename).join(", ") || "ninguno"}.
            </Banner>
            <iframe title="Vista previa del correo" sandbox="" srcDoc={preview.html} style={{ width: "100%", height: 480, border: "1px solid var(--line)", borderRadius: 8, background: "#fff" }} />
            {sentCount > 0 ? (
              <>
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                  <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
                  Revisé el destinatario y el contenido. Mandar esta versión corregida ahora (reemplaza la anterior y anula sus enlaces).
                </label>
                <div>
                  <Button
                    variant="primary"
                    icon={Send}
                    busy={busy === "send"}
                    disabled={!checked || !reasonOk}
                    onClick={() => void run("send", () => sendOwnerCorrection(orgId, cycleId, correctionReason.trim()), "Versión corregida enviada. Queda en el historial de versiones.")}
                  >
                    Enviar versión corregida
                  </Button>
                </div>
              </>
            ) : (
              <span style={{ fontSize: 13, color: "var(--muted)" }}>Este ciclo todavía no mandó correo: usa «Enviar ahora» arriba.</span>
            )}
          </div>
        ) : null}
      </div>

      {versions.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
          <h4 style={{ ...sectionTitle, margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
            <History size={14} aria-hidden /> Versiones enviadas (no se modifican)
          </h4>
          {versions.map((version) => (
            <div key={version.sendSeq} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <button
                type="button"
                onClick={() => setOpenVersion(openVersion === version.sendSeq ? null : version.sendSeq)}
                style={{ textAlign: "left", background: "transparent", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: 14 }}
              >
                #{version.sendSeq + 1} · {version.kind === "correction" ? "Corrección" : version.kind === "weekly" ? "Correo del jueves" : "Recordatorio"} ·{" "}
                {new Date(version.createdAt).toLocaleString("es")} · huella {version.manifestSha256.slice(0, 12)}…
                {version.correctionReason ? ` · motivo: ${version.correctionReason}` : ""}
              </button>
              {openVersion === version.sendSeq ? (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, margin: 0, padding: 8, border: "1px solid var(--line)", borderRadius: 6 }}>{version.textRedacted}</pre>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
