/**
 * Lógica pura del asistente Cronos en /worker/tracker.
 * Las respuestas rápidas salen del estado del tracker (solo lectura).
 * El texto libre sigue yendo al Labor Chat, que tampoco muta registros.
 */

export type CronosLocale = "es" | "en";

export type CronosPromptId = "today" | "week" | "month" | "active";

/** Respuestas que salen del tracker, sin modelo y sin inventar cifras. */
export type CronosAnswerId = CronosPromptId | "yesterday" | "no-project-split" | "no-last-entry" | "no-previous-period";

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

/** Preguntas cortas de horas que se pueden contestar con el mismo snapshot que los botones. */
export function classifyCronosQuestion(text: string): CronosAnswerId | null {
  const question = normalizeCronosQuestion(text);
  if (!question || question.length > 160) return null;
  if (OPEN_ENDED.test(question) || MUTATION.test(question)) return null;
  if (/\b(semana pasada|last week|mes pasado|last month)\b/.test(question)) return "no-previous-period";
  if (/\b(ultimo|ultima|last)\b/.test(question) && /\b(registro|entrada|entry|session)\b/.test(question)) return "no-last-entry";
  if (/\b(proyecto|proyectos|project|projects)\b/.test(question) && (HOURS.test(question) || /\b(mas|most|cual|which)\b/.test(question))) {
    return "no-project-split";
  }
  if (/\b(ayer|yesterday)\b/.test(question) && (HOURS.test(question) || /\b(cuanto|how many|how much)\b/.test(question))) return "yesterday";
  if (/\b(timer|cronometro|temporizador)\b/.test(question) || /\bcuanto lleva (este )?timer\b/.test(question)) return "active";
  if (/\b(esta semana|this week|semana actual|resumen de la semana)\b/.test(question) || (/\b(semana|week)\b/.test(question) && (HOURS.test(question) || /\bresumen\b/.test(question)))) {
    return "week";
  }
  if (/\b(este mes|this month|mes actual|resumen del mes)\b/.test(question) || (/\b(mes|month)\b/.test(question) && (HOURS.test(question) || /\bresumen\b/.test(question)))) {
    return "month";
  }
  if (/\b(hoy|today)\b/.test(question) && (HOURS.test(question) || /\b(cuanto|how many|how much|how long)\b/.test(question))) return "today";
  return null;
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
    .replace(/[¿?¡!.,;:]/g, " ")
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
    case "no-project-split":
      return locale === "en"
        ? "I don't have a per-project split in this answer. Open Projects or Entries. I won't invent a total."
        : "No tengo el desglose por proyecto en esta respuesta. Ábrelo en Proyectos o Registros. No voy a inventar un total.";
    case "no-last-entry":
      return locale === "en"
        ? "I don't have the last entry loaded here. Open Entries to see it. I won't invent one."
        : "No tengo aquí el último registro. Ábrelo en Registros. No voy a inventar uno.";
    case "no-previous-period":
      return locale === "en"
        ? "I can read this week and this month from this screen. I don't have a separate total for the previous week or month, so I won't invent it."
        : "Desde aquí puedo leer esta semana y este mes. No tengo un total aparte de la semana o el mes anterior, así que no lo invento.";
    default:
      return answerActive(locale, snapshot);
  }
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
