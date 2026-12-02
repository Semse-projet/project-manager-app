/**
 * Modelo del gemelo de obra (ui.project-twin-3d). Puro: sin Three.js ni DOM.
 * Lo comparten las vistas 3D, 2D y lista. Nunca inventa datos ausentes.
 */

export type TwinLevelState = "paid" | "approved" | "review" | "changes" | "pending" | "unknown";

export type TwinLevel = {
  id: string;
  sequence: number;
  title: string;
  state: TwinLevelState;
  label: string;
  amount: number | null;
  evidenceCount: number | null;
};

export type TwinWeatherStatus = "FORECAST" | "IMMINENT" | "ACTIVE";

export type TwinWeather = {
  id: string;
  eventType: string;
  severity: string;
  status: TwinWeatherStatus;
  startTime: string;
  endTime: string;
  affectedTrades: string[];
};

export type ProjectTwinModel = {
  projectStatus: string;
  levels: TwinLevel[];
  completed: number;
  total: number;
  weather: TwinWeather[] | "unavailable";
  /** ui.worker-job-twin-3d: primer nivel por construir (cambios, pendiente o desconocido). */
  nextLevelId: string | null;
};

const STATE_BY_STATUS: Record<string, TwinLevelState> = {
  paid: "paid",
  approved: "approved",
  submitted: "review",
  awaiting_review: "review",
  rejected: "changes",
  draft: "pending",
};

export const TWIN_STATE_LABEL: Record<TwinLevelState, string> = {
  paid: "Pagado",
  approved: "Aprobado",
  review: "En revisión",
  changes: "Requiere cambios",
  pending: "Pendiente",
  unknown: "Desconocido",
};

const ACTIVE_WEATHER: ReadonlySet<string> = new Set(["FORECAST", "IMMINENT", "ACTIVE"]);

type Row = Record<string, unknown>;

function asRow(value: unknown): Row {
  return value && typeof value === "object" ? (value as Row) : {};
}

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toLevel(raw: unknown, index: number): TwinLevel | null {
  const row = asRow(raw);
  if (row.deletedAt) return null;
  const id = typeof row.id === "string" && row.id ? row.id : null;
  if (!id) return null;
  const state = STATE_BY_STATUS[String(row.status ?? "").toLowerCase()] ?? "unknown";
  return {
    id,
    sequence: toNumberOrNull(row.sequence) ?? index + 1,
    title: typeof row.title === "string" && row.title.trim() ? row.title : "Hito sin título",
    state,
    label: TWIN_STATE_LABEL[state],
    amount: toNumberOrNull(row.amount),
    evidenceCount: toNumberOrNull(row.evidenceCount),
  };
}

function toWeather(raw: unknown): TwinWeather | null {
  const row = asRow(raw);
  const status = String(row.status ?? "");
  if (!ACTIVE_WEATHER.has(status) || typeof row.id !== "string") return null;
  const startTime = String(row.startTime ?? "");
  if (Number.isNaN(Date.parse(startTime))) return null;
  return {
    id: row.id,
    eventType: String(row.eventType ?? ""),
    severity: String(row.severity ?? ""),
    status: status as TwinWeatherStatus,
    startTime,
    endTime: String(row.endTime ?? ""),
    affectedTrades: Array.isArray(row.affectedTrades) ? row.affectedTrades.map(String) : [],
  };
}

export function buildProjectTwinModel(
  project: unknown,
  milestones: unknown[],
  weatherAlerts: unknown[] | "unavailable",
): ProjectTwinModel {
  const levels = milestones
    .map((m, i) => toLevel(m, i))
    .filter((l): l is TwinLevel => l !== null)
    .sort((a, b) => a.sequence - b.sequence);

  const weather =
    weatherAlerts === "unavailable"
      ? "unavailable"
      : weatherAlerts
          .map(toWeather)
          .filter((w): w is TwinWeather => w !== null)
          .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));

  return {
    projectStatus: String(asRow(project).status ?? ""),
    levels,
    completed: levels.filter((l) => l.state === "paid" || l.state === "approved").length,
    total: levels.length,
    weather,
    nextLevelId: levels.find((l) => NEXT_STATES.has(l.state))?.id ?? null,
  };
}

const NEXT_STATES: ReadonlySet<TwinLevelState> = new Set(["changes", "pending", "unknown"]);

/** ui.worker-job-twin-3d (AC-WT-04): proyecto del clima a partir de los hitos de un trabajo. */
export function projectIdFromMilestones(milestones: unknown[]): string | null {
  for (const raw of milestones) {
    const projectId = asRow(raw).projectId;
    if (typeof projectId === "string" && projectId) return projectId;
  }
  return null;
}

/** Texto equivalente del gemelo para lectores de pantalla (AC-PT-10). */
export function describeProjectTwin(model: ProjectTwinModel): string {
  const parts = [`${model.completed} de ${model.total} hitos completados.`];
  for (const level of model.levels) parts.push(`Nivel ${level.sequence}: ${level.title}, ${level.label}.`);
  if (model.weather === "unavailable") parts.push("Clima no disponible.");
  else if (model.weather.length === 0) parts.push("Sin alertas de clima.");
  else parts.push(`${model.weather.length} alertas de clima activas.`);
  return parts.join(" ");
}
