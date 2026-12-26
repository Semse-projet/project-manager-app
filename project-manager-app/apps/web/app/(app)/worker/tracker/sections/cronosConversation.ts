/**
 * Lógica pura del asistente Cronos en /worker/tracker.
 * Las respuestas rápidas salen del estado del tracker (solo lectura).
 * El texto libre sigue yendo al Labor Chat, que tampoco muta registros.
 */

export type CronosLocale = "es" | "en";

export type CronosPromptId = "today" | "week" | "month" | "active";

/** Respuestas que salen del tracker, sin modelo y sin inventar cifras. */
export type CronosAnswerId = CronosPromptId | "yesterday" | "projects-week" | "last-entry" | "last-week" | "last-month" | "compare-week" | "compare-month";

export type CronosPeriod = "today" | "week" | "month" | "last-week" | "last-month";

export type CronosTurn =
  | { id: CronosAnswerId }
  | { id: "project-hours"; query: string; period: CronosPeriod }
  | { id: "project-list"; period: CronosPeriod };

export type CronosNamedMinutes = { name: string; minutes: number };

export type CronosLastEntry = {
  name: string;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
};

export type CronosLiveTimer = {
  status: "running" | "paused";
  label: string;
  elapsedSeconds: number;
  startedAt: string;
};

export type CronosPendingManual = {
  startedAt: string;
  seconds: number;
};

export type CronosFacts = {
  weekMinutes: number | null;
  weekEntries: number | null;
  weekChangePercent: number | null;
  weekFrom: string | null;
  weekTo: string | null;
  monthMinutes: number | null;
  monthEntries: number | null;
  monthFrom: string | null;
  monthTo: string | null;
  monthByDay: { date: string; minutes: number }[];
  monthKnown: boolean;
  weekKnown: boolean;
  liveTimer: CronosLiveTimer | null;
  /** False while the tracker has not confirmed whether a timer exists. */
  timerKnown: boolean;
  /** IANA zone of the device. Absent means UTC, so existing tests stay stable. */
  timeZone?: string;
  pendingManual: CronosPendingManual[];
  previousWeekMinutes?: number | null;
  previousMonthMinutes?: number | null;
  monthProjectDays?: { date: string; name: string; minutes: number }[] | null;
  projectWeek?: CronosNamedMinutes[] | null;
  projectMonth?: CronosNamedMinutes[] | null;
  projectLastWeek?: CronosNamedMinutes[] | null;
  projectLastMonth?: CronosNamedMinutes[] | null;
  knownProjectNames?: string[];
  lastEntry?: CronosLastEntry | null;
  lastEntryKnown?: boolean;
};

export type CronosSnapshot = {
  todayKey: string;
  yesterdayKey: string;
  yesterdayClosedMinutes: number | null;
  yesterdayTotalSeconds: number | null;
  todayClosedMinutes: number | null;
  todayLiveSeconds: number;
  todayPendingSeconds: number;
  todayTotalSeconds: number | null;
  weekClosedSeconds: number | null;
  weekCardSeconds: number | null;
  weekPendingSeconds: number;
  monthClosedSeconds: number | null;
  monthCardSeconds: number | null;
  monthPendingSeconds: number;
  weekEntries: number | null;
  weekChangePercent: number | null;
  monthEntries: number | null;
  timer: CronosLiveTimer | null;
  timerKnown: boolean;
  weekKnown: boolean;
  monthKnown: boolean;
  timeZone: string;
  projectToday: CronosNamedMinutes[] | null;
  projectWeek: CronosNamedMinutes[] | null;
  projectMonth: CronosNamedMinutes[] | null;
  projectLastWeek: CronosNamedMinutes[] | null;
  projectLastMonth: CronosNamedMinutes[] | null;
  knownProjectNames: string[];
  previousWeekMinutes: number | null;
  previousMonthMinutes: number | null;
  lastEntry: CronosLastEntry | null;
  lastEntryKnown: boolean;
};

export type CronosChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  degraded?: boolean;
  source?: "tracker" | "cronos";
};

export type CronosInline =
  | { kind: "text"; text: string }
  | { kind: "strong"; text: string }
  | { kind: "time"; text: string };

export type CronosBlock =
  | { kind: "paragraph"; inlines: CronosInline[] }
  | { kind: "list"; items: CronosInline[][] };

const MESSAGES_PREFIX = "semse_labor_chat_v1";
const THREAD_PREFIX = "semse_labor_chat_thread_v1";

const INLINE_SOURCE = String.raw`(\*\*[^*]+?\*\*|` + "`[^`]+`" + String.raw`|\b\d{1,2}:\d{2}(?::\d{2})?\b|\b\d+(?:[.,]\d+)?\s*h(?:\s+\d+\s*m(?:in)?)?\b|\b\d+\s*min\b)`;

/** Misma clave de día que el resumen cuando el tracker pide `tz`. Sin zona, UTC. */
export function utcDayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function calendarDayKey(date: Date, timeZone = "UTC"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

export function formatTrackedDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;
  return `${hours} h ${minutes} min`;
}

export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remain = seconds % 60;
  return [hours, minutes, remain].map((part) => String(part).padStart(2, "0")).join(":");
}

export function cronosStorageKeys(userId: string | null | undefined): { messages: string; thread: string } | null {
  const trimmed = userId?.trim();
  if (!trimmed) return null;
  const safe = trimmed.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  if (!safe) return null;
  return {
    messages: `${MESSAGES_PREFIX}:${safe}`,
    thread: `${THREAD_PREFIX}:${safe}`,
  };
}

export function removeLegacyCronosKeys(storage: { removeItem(key: string): void }): void {
  storage.removeItem(MESSAGES_PREFIX);
  storage.removeItem(THREAD_PREFIX);
}

export function clearCronosStorage(storage: {
  length: number;
  key(index: number): string | null;
  removeItem(key: string): void;
}): void {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key) continue;
    if (
      key === MESSAGES_PREFIX
      || key === THREAD_PREFIX
      || key.startsWith(`${MESSAGES_PREFIX}:`)
      || key.startsWith(`${THREAD_PREFIX}:`)
    ) {
      keys.push(key);
    }
  }
  for (const key of keys) storage.removeItem(key);
}

export function createCronosThreadId(now = Date.now()): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `thread-${now}`;
}

export function parseStoredCronosMessages(raw: string | null): CronosChatMessage[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const messages: CronosChatMessage[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      if (row.id === "welcome") continue;
      if (row.role !== "user" && row.role !== "assistant") continue;
      if (typeof row.content !== "string" || row.content.trim().length === 0) continue;
      const timestamp = typeof row.timestamp === "number" && Number.isFinite(row.timestamp) ? row.timestamp : Date.now();
      const message: CronosChatMessage = {
        id: typeof row.id === "string" && row.id.trim() ? row.id : `restored-${timestamp}`,
        role: row.role,
        content: row.content,
        timestamp,
      };
      if (row.degraded === true) message.degraded = true;
      if (row.source === "tracker" || row.source === "cronos") message.source = row.source;
      messages.push(message);
    }
    return messages.slice(-60);
  } catch {
    return [];
  }
}

export function isNearBottom(scrollTop: number, scrollHeight: number, clientHeight: number, threshold = 96): boolean {
  if (scrollHeight <= clientHeight) return true;
  return scrollHeight - scrollTop - clientHeight <= threshold;
}

export function shouldAppendUserTurn(
  messages: { role: string; content: string }[],
  text: string,
  retry: boolean,
): boolean {
  if (!retry) return true;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "user") return message.content !== text;
  }
  return true;
}

/** Keep turns typed before history finished loading; stored history stays first. */
export function mergeHydratedMessages(
  stored: CronosChatMessage[],
  pending: CronosChatMessage[],
): CronosChatMessage[] {
  if (pending.length === 0) return stored;
  const storedIds = new Set(stored.map((message) => message.id));
  const extras = pending.filter((message) => !storedIds.has(message.id));
  return [...stored, ...extras].slice(-60);
}

export function matchCronosPrompt(
  text: string,
  prompts: { id: CronosPromptId; label: string }[],
): CronosPromptId | null {
  const normalized = normalizeCronosQuestion(text);
  if (!normalized) return null;
  return prompts.find((prompt) => normalizeCronosQuestion(prompt.label) === normalized)?.id ?? null;
}

const OPEN_ENDED = /\b(por que|why|consejo|recomend|should|que hago|what should|legal|nomina|impuesto)\b/;
const MUTATION = /\b(iniciar|inicia|empezar|empieza|detener|deten|pausar|editar|edita|borrar|borra|eliminar|stop|pause|edit|delete)\b/;
const HOURS = /\b(hora|horas|hour|hours|tiempo|time|llevo|trabaje|worked|trabajo)\b/;

/** Preguntas cortas de horas que se pueden contestar con el snapshot del tracker. */
export function interpretCronosQuestion(text: string): CronosTurn | null {
  const question = normalizeCronosQuestion(text);
  if (!question || question.length > 160) return null;
  if (OPEN_ENDED.test(question) || MUTATION.test(question)) return null;
  if (/\b(vs|versus|contra|compar)\b/.test(question) && /\b(semana|week)\b/.test(question)) return { id: "compare-week" };
  if (/\b(vs|versus|contra|compar)\b/.test(question) && /\b(mes|month)\b/.test(question)) return { id: "compare-month" };
  if (/\b(ultimo|ultima|last)\b/.test(question) && /\b(registro|entrada|entry)\b/.test(question)) return { id: "last-entry" };
  if (/\b(en que proyectos|que proyectos|which projects|por proyecto)\b/.test(question)
    || (/\b(proyecto|proyectos|project|projects)\b/.test(question) && /\b(mas|most|cual|which|desglose|breakdown)\b/.test(question))) {
    return { id: "project-list", period: periodOf(question) };
  }
  if (/\b(semana pasada|last week)\b/.test(question)) return { id: "last-week" };
  if (/\b(mes pasado|last month)\b/.test(question)) return { id: "last-month" };
  const named = extractProjectQuery(question);
  if (named) return { id: "project-hours", query: named.query, period: named.period };
  if (/\b(ayer|yesterday)\b/.test(question) && (HOURS.test(question) || /\b(cuanto|how many|how much)\b/.test(question))) return { id: "yesterday" };
  if (/\b(timer|cronometro|temporizador)\b/.test(question) || /\bcuanto lleva (este )?timer\b/.test(question)) return { id: "active" };
  if (/\b(esta semana|this week|semana actual|resumen de la semana)\b/.test(question) || (/\b(semana|week)\b/.test(question) && (HOURS.test(question) || /\bresumen\b/.test(question)))) {
    return { id: "week" };
  }
  if (/\b(este mes|this month|mes actual|resumen del mes)\b/.test(question) || (/\b(mes|month)\b/.test(question) && (HOURS.test(question) || /\bresumen\b/.test(question)))) {
    return { id: "month" };
  }
  if (/\b(hoy|today)\b/.test(question) && (HOURS.test(question) || /\b(cuanto|how many|how much|how long)\b/.test(question))) return { id: "today" };
  return null;
}

export function classifyCronosQuestion(text: string): CronosAnswerId | "project-list" | "project-hours" | null {
  const turn = interpretCronosQuestion(text);
  return turn?.id ?? null;
}

export function cronosOfflineNotice(locale: CronosLocale): string {
  return locale === "en"
    ? "The on-server assistant isn't available right now, so I won't invent an answer. Use the quick questions for today, this week, this month, or the timer. Those use the hours already on this screen."
    : "El asistente del servidor no está disponible ahora, así que no voy a inventar una respuesta. Usa las preguntas rápidas de hoy, esta semana, este mes o el timer. Esas salen de las horas que ya ves en esta pantalla.";
}

export function normalizeCronosQuestion(text: string): string {
  return text
    .trim()
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[¿?¡!.,;:()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildCronosSnapshot(facts: CronosFacts, now = new Date()): CronosSnapshot {
  const timeZone = facts.timeZone || "UTC";
  const todayKey = calendarDayKey(now, timeZone);
  const yesterdayKey = previousCalendarDay(todayKey);
  const timer = facts.liveTimer;
  let todayLiveSeconds = 0;
  let yesterdayLiveSeconds = 0;
  if (timer) {
    const started = new Date(timer.startedAt);
    if (!Number.isNaN(started.getTime())) {
      const startedKey = calendarDayKey(started, timeZone);
      const elapsed = Math.max(0, Math.round(timer.elapsedSeconds));
      if (startedKey === todayKey) todayLiveSeconds = elapsed;
      if (startedKey === yesterdayKey) yesterdayLiveSeconds = elapsed;
    }
  }

  let todayPendingSeconds = 0;
  let yesterdayPendingSeconds = 0;
  let weekPendingSeconds = 0;
  let monthPendingSeconds = 0;
  for (const item of facts.pendingManual) {
    const seconds = Math.max(0, Math.round(item.seconds));
    const day = item.startedAt.slice(0, 10);
    if (day === todayKey) todayPendingSeconds += seconds;
    if (day === yesterdayKey) yesterdayPendingSeconds += seconds;
    if (dayInRange(day, facts.weekFrom, facts.weekTo)) weekPendingSeconds += seconds;
    if (dayInRange(day, facts.monthFrom, facts.monthTo)) monthPendingSeconds += seconds;
  }

  const todayClosedMinutes = facts.monthKnown
    ? (facts.monthByDay.find((day) => day.date === todayKey)?.minutes ?? 0)
    : null;
  const yesterdayClosedMinutes = facts.monthKnown
    ? (facts.monthByDay.find((day) => day.date === yesterdayKey)?.minutes ?? 0)
    : null;
  const todayTotalSeconds = todayClosedMinutes == null && todayLiveSeconds === 0 && todayPendingSeconds === 0
    ? null
    : (todayClosedMinutes ?? 0) * 60 + todayLiveSeconds + todayPendingSeconds;
  const yesterdayTotalSeconds = yesterdayClosedMinutes == null && yesterdayLiveSeconds === 0 && yesterdayPendingSeconds === 0
    ? null
    : (yesterdayClosedMinutes ?? 0) * 60 + yesterdayLiveSeconds + yesterdayPendingSeconds;

  const weekClosedSeconds = facts.weekKnown && facts.weekMinutes != null ? Math.round(facts.weekMinutes * 60) : null;
  const liveSeconds = timer ? Math.max(0, Math.round(timer.elapsedSeconds)) : 0;
  const weekCardSeconds = weekClosedSeconds == null ? null : weekClosedSeconds + liveSeconds;
  const monthClosedSeconds = facts.monthKnown && facts.monthMinutes != null ? Math.round(facts.monthMinutes * 60) : null;
  const monthCardSeconds = monthClosedSeconds == null ? null : monthClosedSeconds + liveSeconds;

  return {
    todayKey,
    yesterdayKey,
    yesterdayClosedMinutes,
    yesterdayTotalSeconds,
    todayClosedMinutes,
    todayLiveSeconds,
    todayPendingSeconds,
    todayTotalSeconds,
    weekClosedSeconds,
    weekCardSeconds,
    weekPendingSeconds,
    monthClosedSeconds,
    monthCardSeconds,
    monthPendingSeconds,
    weekEntries: facts.weekEntries,
    weekChangePercent: facts.weekChangePercent,
    monthEntries: facts.monthEntries,
    timer,
    timerKnown: facts.timerKnown || timer != null,
    weekKnown: facts.weekKnown,
    monthKnown: facts.monthKnown,
    timeZone,
    projectToday: facts.monthProjectDays == null ? null : sumNamedMinutes(facts.monthProjectDays.filter((row) => row.date === todayKey)),
    projectWeek: facts.projectWeek ?? null,
    projectMonth: facts.projectMonth ?? null,
    projectLastWeek: facts.projectLastWeek ?? null,
    projectLastMonth: facts.projectLastMonth ?? null,
    knownProjectNames: facts.knownProjectNames ?? [],
    previousWeekMinutes: facts.previousWeekMinutes ?? null,
    previousMonthMinutes: facts.previousMonthMinutes ?? null,
    lastEntry: facts.lastEntry ?? null,
    lastEntryKnown: facts.lastEntryKnown ?? false,
  };
}

export function answerCronosPrompt(id: CronosAnswerId, locale: CronosLocale, snapshot: CronosSnapshot): string {
  switch (id) {
    case "today":
      return answerToday(locale, snapshot);
    case "yesterday":
      return answerYesterday(locale, snapshot);
    case "week":
      return answerWeek(locale, snapshot);
    case "month":
      return answerMonth(locale, snapshot);
    case "active":
      return answerActive(locale, snapshot);
    case "projects-week":
      return answerProjectList("week", locale, snapshot);
    case "last-entry":
      return answerLastEntry(locale, snapshot);
    case "last-week":
      return answerPreviousPeriod("week", locale, snapshot);
    case "last-month":
      return answerPreviousPeriod("month", locale, snapshot);
    case "compare-week":
      return answerComparison("week", locale, snapshot);
    case "compare-month":
      return answerComparison("month", locale, snapshot);
    default:
      return answerActive(locale, snapshot);
  }
}

export function answerCronosTurn(turn: CronosTurn, locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (turn.id === "project-hours") return answerProjectHours(turn.query, turn.period, locale, snapshot);
  if (turn.id === "project-list") return answerProjectList(turn.period, locale, snapshot);
  return answerCronosPrompt(turn.id, locale, snapshot);
}

export function parseCronosMessage(content: string): CronosBlock[] {
  const blocks: CronosBlock[] = [];
  let list: CronosInline[][] | null = null;
  const flushList = () => {
    if (list && list.length > 0) blocks.push({ kind: "list", items: list });
    list = null;
  };

  for (const line of content.replace(/\r\n/g, "\n").split("\n")) {
    if (line.trim().length === 0) {
      flushList();
      continue;
    }
    const listMatch = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (listMatch) {
      list ??= [];
      list.push(parseInlines(listMatch[1] ?? ""));
      continue;
    }
    flushList();
    blocks.push({ kind: "paragraph", inlines: parseInlines(line) });
  }
  flushList();
  return blocks;
}

function sumNamedMinutes(rows: { name: string; minutes: number }[]): CronosNamedMinutes[] {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.name, (totals.get(row.name) ?? 0) + row.minutes);
  return [...totals.entries()]
    .map(([name, minutes]) => ({ name, minutes }))
    .sort((left, right) => right.minutes - left.minutes || left.name.localeCompare(right.name));
}

export function foldCronosName(value: string): string {
  return value.trim().toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ");
}

export function matchProjectNames(query: string, names: string[]): { status: "one" | "many" | "none"; names: string[] } {
  const folded = foldCronosName(query);
  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  if (!folded) return { status: "none", names: unique };
  const exact = unique.filter((name) => foldCronosName(name) === folded);
  if (exact.length === 1) return { status: "one", names: exact };
  if (exact.length > 1) return { status: "many", names: exact };
  const partial = unique.filter((name) => {
    const foldedName = foldCronosName(name);
    return foldedName.includes(folded) || (foldedName.length >= 3 && folded.includes(foldedName));
  });
  if (partial.length === 1) return { status: "one", names: partial };
  if (partial.length > 1) return { status: "many", names: partial };
  return { status: "none", names: unique };
}

function periodOf(question: string): CronosPeriod {
  if (/\b(semana pasada|last week)\b/.test(question)) return "last-week";
  if (/\b(mes pasado|last month)\b/.test(question)) return "last-month";
  if (/\b(hoy|today)\b/.test(question)) return "today";
  if (/\b(este mes|this month)\b/.test(question) || /\bmes\b/.test(question)) return "month";
  if (/\b(semana|week)\b/.test(question)) return "week";
  return "week";
}

function extractProjectQuery(question: string): { query: string; period: CronosPeriod } | null {
  const match = question.match(/\b(?:en|on)\s+(.+)$/);
  if (!match?.[1]) return null;
  let rest = match[1].trim();
  let period: CronosPeriod = "week";
  const trailing: Array<[RegExp, CronosPeriod]> = [
    [/\s+(semana pasada|last week)$/, "last-week"],
    [/\s+(mes pasado|last month)$/, "last-month"],
    [/\s+(esta semana|this week)$/, "week"],
    [/\s+(este mes|this month)$/, "month"],
    [/\s+(hoy|today)$/, "today"],
  ];
  for (const [pattern, found] of trailing) {
    if (pattern.test(rest)) {
      period = found;
      rest = rest.replace(pattern, "").trim();
      break;
    }
  }
  if (!rest || /^(el proyecto|the project|proyecto|project)$/.test(rest)) return null;
  return { query: rest, period };
}

function periodRows(period: CronosPeriod, snapshot: CronosSnapshot): CronosNamedMinutes[] | null {
  switch (period) {
    case "today": return snapshot.projectToday;
    case "week": return snapshot.projectWeek;
    case "month": return snapshot.projectMonth;
    case "last-week": return snapshot.projectLastWeek;
    case "last-month": return snapshot.projectLastMonth;
    default: return null;
  }
}

function periodName(period: CronosPeriod, locale: CronosLocale): string {
  const es: Record<CronosPeriod, string> = {
    today: "hoy",
    week: "esta semana",
    month: "este mes",
    "last-week": "la semana pasada",
    "last-month": "el mes pasado",
  };
  const en: Record<CronosPeriod, string> = {
    today: "today",
    week: "this week",
    month: "this month",
    "last-week": "last week",
    "last-month": "last month",
  };
  return locale === "en" ? en[period] : es[period];
}

function formatWhen(iso: string, timeZone: string, locale: CronosLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-MX", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function answerProjectList(period: CronosPeriod, locale: CronosLocale, snapshot: CronosSnapshot): string {
  const rows = periodRows(period, snapshot);
  const label = periodName(period, locale);
  if (rows == null) {
    return locale === "en"
      ? `I don't have project hours for ${label} yet.`
      : `Todavía no tengo las horas por proyecto de ${label}.`;
  }
  if (rows.length === 0) {
    return locale === "en"
      ? `No closed hours by project for ${label}.`
      : `No tengo horas cerradas por proyecto en ${label}.`;
  }
  const lines = rows.map((row) => `- ${row.name}: **${formatTrackedDuration(row.minutes * 60)}**`);
  return locale === "en"
    ? `Closed hours by project for ${label}:\n${lines.join("\n")}`
    : `Horas cerradas por proyecto en ${label}:\n${lines.join("\n")}`;
}

function answerProjectHours(query: string, period: CronosPeriod, locale: CronosLocale, snapshot: CronosSnapshot): string {
  const rows = periodRows(period, snapshot);
  const label = periodName(period, locale);
  if (rows == null) {
    return locale === "en"
      ? `I don't have project hours for ${label} yet.`
      : `Todavía no tengo las horas por proyecto de ${label}.`;
  }
  const pool = snapshot.knownProjectNames.length > 0 ? snapshot.knownProjectNames : rows.map((row) => row.name);
  const match = matchProjectNames(query, pool);
  if (match.status === "many") {
    const listed = match.names.map((name) => `- ${name}`).join("\n");
    return locale === "en"
      ? `That name matches more than one project. Which one?\n${listed}`
      : `Ese nombre coincide con más de un proyecto. ¿Cuál?\n${listed}`;
  }
  if (match.status === "none") {
    const listed = (match.names.length > 0 ? match.names : pool).map((name) => `- ${name}`).join("\n");
    return locale === "en"
      ? `I don't have a project named like that.${listed ? `\n${listed}` : ""}`
      : `No encuentro un proyecto con ese nombre.${listed ? `\n${listed}` : ""}`;
  }
  const name = match.names[0] ?? query;
  const minutes = rows.filter((row) => foldCronosName(row.name) === foldCronosName(name)).reduce((sum, row) => sum + row.minutes, 0);
  return locale === "en"
    ? `**${name}** has **${formatTrackedDuration(minutes * 60)}** in closed entries for ${label}.`
    : `**${name}** lleva **${formatTrackedDuration(minutes * 60)}** en registros cerrados de ${label}.`;
}

function answerLastEntry(locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (!snapshot.lastEntryKnown) {
    return locale === "en"
      ? "I don't have your last entry yet."
      : "Todavía no tengo tu último registro.";
  }
  if (!snapshot.lastEntry) {
    return locale === "en"
      ? "You don't have a closed entry yet."
      : "No tengo un último registro cerrado.";
  }
  const entry = snapshot.lastEntry;
  const started = formatWhen(entry.startedAt, snapshot.timeZone, locale);
  const ended = entry.endedAt ? formatWhen(entry.endedAt, snapshot.timeZone, locale) : (locale === "en" ? "no end time" : "sin hora de fin");
  const duration = entry.durationMinutes == null
    ? (locale === "en" ? "duration not recorded" : "duración no registrada")
    : `**${formatTrackedDuration(entry.durationMinutes * 60)}**`;
  return locale === "en"
    ? `Last entry: **${entry.name}**.\nStarted ${started}. Ended ${ended}.\nDuration: ${duration}.`
    : `Último registro: **${entry.name}**.\nEmpezó ${started}. Terminó ${ended}.\nDuración: ${duration}.`;
}

function answerPreviousPeriod(kind: "week" | "month", locale: CronosLocale, snapshot: CronosSnapshot): string {
  const minutes = kind === "week" ? snapshot.previousWeekMinutes : snapshot.previousMonthMinutes;
  if (minutes == null) {
    return locale === "en"
      ? `I don't have ${kind === "week" ? "last week" : "last month"} yet.`
      : `Todavía no tengo ${kind === "week" ? "la semana pasada" : "el mes pasado"}.`;
  }
  const duration = `**${formatTrackedDuration(minutes * 60)}**`;
  return locale === "en"
    ? `${kind === "week" ? "Last week" : "Last month"}: ${duration} in closed entries.`
    : `${kind === "week" ? "Semana pasada" : "Mes pasado"}: ${duration} en registros cerrados.`;
}

function answerComparison(kind: "week" | "month", locale: CronosLocale, snapshot: CronosSnapshot): string {
  const currentSeconds = kind === "week" ? snapshot.weekClosedSeconds : snapshot.monthClosedSeconds;
  const previous = kind === "week" ? snapshot.previousWeekMinutes : snapshot.previousMonthMinutes;
  if (currentSeconds == null || previous == null) {
    return locale === "en"
      ? "I don't have both periods yet, so I won't invent the difference."
      : "Todavía no tengo los dos periodos, así que no invento la diferencia.";
  }
  const current = Math.round(currentSeconds / 60);
  const delta = current - previous;
  const direction = delta === 0
    ? (locale === "en" ? "the same as" : "igual que")
    : delta > 0
      ? (locale === "en" ? "more than" : "más que")
      : (locale === "en" ? "less than" : "menos que");
  const currentLabel = kind === "week" ? (locale === "en" ? "This week" : "Esta semana") : (locale === "en" ? "This month" : "Este mes");
  const previousLabel = kind === "week" ? (locale === "en" ? "Last week" : "Semana pasada") : (locale === "en" ? "Last month" : "Mes pasado");
  return locale === "en"
    ? `${currentLabel}: **${formatTrackedDuration(current * 60)}** in closed entries.\n${previousLabel}: **${formatTrackedDuration(previous * 60)}**.\nThat is **${formatTrackedDuration(Math.abs(delta) * 60)}** ${direction} the previous period.`
    : `${currentLabel}: **${formatTrackedDuration(current * 60)}** en registros cerrados.\n${previousLabel}: **${formatTrackedDuration(previous * 60)}**.\nSon **${formatTrackedDuration(Math.abs(delta) * 60)}** ${direction} el periodo anterior.`;
}

function answerYesterday(locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (snapshot.yesterdayTotalSeconds == null) {
    return locale === "en"
      ? "I don't have yesterday's saved hours yet. Open Summary or ask again in a moment."
      : "Todavía no tengo las horas de ayer. Abre Resumen o pregunta de nuevo en un momento.";
  }
  const lines = [
    locale === "en"
      ? `Yesterday: **${formatTrackedDuration(snapshot.yesterdayTotalSeconds)}** saved.`
      : `Ayer: **${formatTrackedDuration(snapshot.yesterdayTotalSeconds)}** guardadas.`,
  ];
  if (!snapshot.monthKnown) {
    lines.push(locale === "en"
      ? "The saved-hours summary has not loaded, so this only reflects what is still on this phone."
      : "El resumen de horas guardadas no cargó, así que esto solo refleja lo que sigue en este teléfono.");
  }
  return lines.join("\n\n");
}

function previousCalendarDay(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function answerToday(locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (snapshot.todayTotalSeconds == null) {
    return locale === "en"
      ? "I don't have today's hours yet. Open Summary or ask again in a moment."
      : "Todavía no tengo las horas de hoy. Abre Resumen o pregunta de nuevo en un momento.";
  }

  const lines = [
    locale === "en"
      ? `Today you have **${formatTrackedDuration(snapshot.todayTotalSeconds)}**.`
      : `Hoy llevas **${formatTrackedDuration(snapshot.todayTotalSeconds)}**.`,
  ];
  const parts: string[] = [];
  if ((snapshot.todayClosedMinutes ?? 0) > 0) {
    const closed = formatTrackedDuration((snapshot.todayClosedMinutes ?? 0) * 60);
    parts.push(locale === "en" ? `${closed} already saved` : `${closed} ya guardadas`);
  }
  if (snapshot.todayLiveSeconds > 0 && snapshot.timer) {
    const label = safeLabel(snapshot.timer.label, locale === "en" ? "current timer" : "timer actual");
    const live = formatTrackedDuration(snapshot.todayLiveSeconds);
    parts.push(locale === "en" ? `${live} on the current timer (${label})` : `${live} del timer en curso (${label})`);
  }
  if (snapshot.todayPendingSeconds > 0) {
    const pending = formatTrackedDuration(snapshot.todayPendingSeconds);
    parts.push(locale === "en"
      ? `${pending} on this phone, waiting to sync`
      : `${pending} en este teléfono, pendientes de sincronizar`);
  }
  if (parts.length > 0) {
    lines.push(locale === "en" ? `That includes ${parts.join(", ")}.` : `Incluye ${parts.join(", ")}.`);
  }
  if (snapshot.timer && snapshot.todayLiveSeconds === 0) {
    const label = safeLabel(snapshot.timer.label, locale === "en" ? "current timer" : "timer actual");
    lines.push(locale === "en"
      ? `The timer on ${label} shows **${formatTrackedDuration(snapshot.timer.elapsedSeconds)}** (${formatClock(snapshot.timer.elapsedSeconds)}), but it did not start today, so it is not added to today's total.`
      : `El timer de ${label} marca **${formatTrackedDuration(snapshot.timer.elapsedSeconds)}** (${formatClock(snapshot.timer.elapsedSeconds)}), pero no empezó hoy, así que no lo sumo al total de hoy.`);
  }
  if (!snapshot.monthKnown) {
    lines.push(locale === "en"
      ? "The saved-hours summary has not loaded, so this only reflects the timer on screen and anything still on this phone."
      : "El resumen de horas guardadas no cargó, así que esto solo refleja el timer en pantalla y lo que sigue en este teléfono.");
  }
  return lines.join("\n\n");
}

function answerWeek(locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (snapshot.weekCardSeconds == null) {
    const aside = timerAside(locale, snapshot);
    return [locale === "en" ? "I don't have the weekly summary yet." : "Todavía no tengo el resumen de la semana.", aside]
      .filter(Boolean)
      .join("\n\n");
  }
  const closed = snapshot.weekClosedSeconds ?? 0;
  const live = snapshot.timer ? Math.max(0, Math.round(snapshot.timer.elapsedSeconds)) : 0;
  const entries = snapshot.weekEntries != null ? ` (${snapshot.weekEntries})` : "";
  const lines = [
    locale === "en"
      ? `This week: **${formatTrackedDuration(snapshot.weekCardSeconds)}**.`
      : `Esta semana: **${formatTrackedDuration(snapshot.weekCardSeconds)}**.`,
    locale === "en"
      ? `The “This week” card uses the same total: ${formatTrackedDuration(closed)} in closed entries${entries}${live > 0 ? ` plus ${formatTrackedDuration(live)} on the current timer` : ""}.`
      : `La tarjeta «Esta semana» usa el mismo total: ${formatTrackedDuration(closed)} en registros cerrados${entries}${live > 0 ? ` más ${formatTrackedDuration(live)} del timer en curso` : ""}.`,
  ];
  if (snapshot.weekChangePercent != null) {
    lines.push(locale === "en"
      ? `${formatChange(snapshot.weekChangePercent)} versus the previous week, counting closed entries only.`
      : `${formatChange(snapshot.weekChangePercent)} frente a la semana anterior, contando solo registros cerrados.`);
  }
  if (snapshot.weekPendingSeconds > 0) {
    lines.push(locale === "en"
      ? `There are also **${formatTrackedDuration(snapshot.weekPendingSeconds)}** on this phone that have not synced, so they are not in that card.`
      : `También hay **${formatTrackedDuration(snapshot.weekPendingSeconds)}** en este teléfono sin sincronizar, y no entran en esa tarjeta.`);
  }
  return lines.join("\n\n");
}

function answerMonth(locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (snapshot.monthCardSeconds == null) {
    const aside = timerAside(locale, snapshot);
    return [locale === "en" ? "I don't have the monthly summary yet." : "Todavía no tengo el resumen del mes.", aside]
      .filter(Boolean)
      .join("\n\n");
  }
  const closed = snapshot.monthClosedSeconds ?? 0;
  const live = snapshot.timer ? Math.max(0, Math.round(snapshot.timer.elapsedSeconds)) : 0;
  const entries = snapshot.monthEntries != null ? ` (${snapshot.monthEntries})` : "";
  const lines = [
    locale === "en"
      ? `This month: **${formatTrackedDuration(snapshot.monthCardSeconds)}**.`
      : `Este mes: **${formatTrackedDuration(snapshot.monthCardSeconds)}**.`,
    locale === "en"
      ? `The “This month” card uses the same total: ${formatTrackedDuration(closed)} in closed entries${entries}${live > 0 ? ` plus ${formatTrackedDuration(live)} on the current timer` : ""}.`
      : `La tarjeta «Este mes» usa el mismo total: ${formatTrackedDuration(closed)} en registros cerrados${entries}${live > 0 ? ` más ${formatTrackedDuration(live)} del timer en curso` : ""}.`,
  ];
  if (snapshot.monthPendingSeconds > 0) {
    lines.push(locale === "en"
      ? `There are also **${formatTrackedDuration(snapshot.monthPendingSeconds)}** on this phone that have not synced, so they are not in that card.`
      : `También hay **${formatTrackedDuration(snapshot.monthPendingSeconds)}** en este teléfono sin sincronizar, y no entran en esa tarjeta.`);
  }
  return lines.join("\n\n");
}

function answerActive(locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (!snapshot.timer && !snapshot.timerKnown) {
    return locale === "en"
      ? "I can't confirm whether a timer is running yet. Check the Timer tab or ask again in a moment."
      : "Todavía no puedo confirmar si hay un timer en curso. Revisa la pestaña Timer o pregunta de nuevo en un momento.";
  }
  if (!snapshot.timer) {
    return locale === "en"
      ? "You don't have an active timer right now."
      : "No tienes un timer activo ahora mismo.";
  }
  const label = safeLabel(snapshot.timer.label, locale === "en" ? "current timer" : "timer actual");
  const clock = `**${formatClock(snapshot.timer.elapsedSeconds)}**`;
  const duration = `**${formatTrackedDuration(snapshot.timer.elapsedSeconds)}**`;
  if (locale === "en") {
    return snapshot.timer.status === "paused"
      ? `Your timer is paused on **${label}**: ${clock} (${duration}).`
      : `Your timer is running on **${label}**: ${clock} (${duration}).`;
  }
  return snapshot.timer.status === "paused"
    ? `Tu timer está en pausa en **${label}**: ${clock} (${duration}).`
    : `Tu timer está corriendo en **${label}**: ${clock} (${duration}).`;
}

function timerAside(locale: CronosLocale, snapshot: CronosSnapshot): string {
  if (!snapshot.timer) return "";
  const label = safeLabel(snapshot.timer.label, locale === "en" ? "current timer" : "timer actual");
  const clock = `**${formatClock(snapshot.timer.elapsedSeconds)}**`;
  const duration = `**${formatTrackedDuration(snapshot.timer.elapsedSeconds)}**`;
  if (locale === "en") {
    return snapshot.timer.status === "paused"
      ? `The timer on ${label} is paused at ${clock} (${duration}).`
      : `The timer on ${label} is running at ${clock} (${duration}).`;
  }
  return snapshot.timer.status === "paused"
    ? `El timer de ${label} está en pausa en ${clock} (${duration}).`
    : `El timer de ${label} va en ${clock} (${duration}).`;
}

function formatChange(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded}%`;
}

function safeLabel(label: string, fallback: string): string {
  const cleaned = label.replace(/[*`]/g, "").replace(/\s+/g, " ").trim();
  return cleaned || fallback;
}

function dayInRange(day: string, from: string | null, to: string | null): boolean {
  if (!from || !to || day.length < 10) return false;
  return day >= from.slice(0, 10) && day <= to.slice(0, 10);
}

function parseInlines(line: string): CronosInline[] {
  const inlines: CronosInline[] = [];
  const expression = new RegExp(INLINE_SOURCE, "gi");
  let last = 0;
  for (const match of line.matchAll(expression)) {
    const index = match.index ?? 0;
    if (index > last) inlines.push({ kind: "text", text: line.slice(last, index) });
    const token = match[0] ?? "";
    if (token.startsWith("**") && token.endsWith("**")) {
      const inner = token.slice(2, -2);
      inlines.push(isTimeToken(inner) ? { kind: "time", text: inner } : { kind: "strong", text: inner });
    } else if (token.startsWith("`") && token.endsWith("`")) {
      inlines.push({ kind: "text", text: token.slice(1, -1) });
    } else {
      inlines.push({ kind: "time", text: token });
    }
    last = index + token.length;
  }
  if (last < line.length) inlines.push({ kind: "text", text: line.slice(last) });
  if (inlines.length === 0) inlines.push({ kind: "text", text: line });
  return inlines;
}

function isTimeToken(value: string): boolean {
  return /^(?:\d{1,2}:\d{2}(?::\d{2})?|\d+(?:[.,]\d+)?\s*h(?:\s+\d+\s*m(?:in)?)?|\d+\s*min)$/i.test(value.trim());
}
