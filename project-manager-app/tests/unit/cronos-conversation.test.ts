import assert from "node:assert/strict";
import test from "node:test";
import {
  answerCronosPrompt,
  buildCronosSnapshot,
  classifyCronosQuestion,
  clearCronosStorage,
  cronosStorageKeys,
  formatClock,
  formatTrackedDuration,
  isNearBottom,
  matchCronosPrompt,
  mergeHydratedMessages,
  parseCronosMessage,
  parseStoredCronosMessages,
  removeLegacyCronosKeys,
  shouldAppendUserTurn,
  type CronosFacts,
} from "../../apps/web/app/(app)/worker/tracker/sections/cronosConversation.ts";

const NOW = new Date("2026-12-05T18:00:00.000Z");

const FACTS: CronosFacts = {
  weekMinutes: 150,
  weekEntries: 3,
  weekChangePercent: 8,
  weekFrom: "2026-12-01T00:00:00.000Z",
  weekTo: "2026-12-07T00:00:00.000Z",
  monthMinutes: 600,
  monthEntries: 10,
  monthFrom: "2026-11-06T00:00:00.000Z",
  monthTo: "2026-12-05T00:00:00.000Z",
  monthByDay: [{ date: "2026-12-05", minutes: 90 }],
  monthKnown: true,
  weekKnown: true,
  liveTimer: {
    status: "running",
    label: "Obra Pérez",
    elapsedSeconds: 3900,
    startedAt: "2026-12-05T15:00:00.000Z",
  },
  timerKnown: true,
  pendingManual: [{ startedAt: "2026-12-05T08:00:00", seconds: 1800 }],
};

test("formats durations and clocks the way the timer tab reads", () => {
  assert.equal(formatTrackedDuration(0), "0 min");
  assert.equal(formatTrackedDuration(90), "1 min");
  assert.equal(formatTrackedDuration(3600), "1 h");
  assert.equal(formatTrackedDuration(3900), "1 h 5 min");
  assert.equal(formatClock(3900), "01:05:00");
});

test("today, week, and active answers use tracker numbers and do not claim a mutation", () => {
  const snapshot = buildCronosSnapshot(FACTS, NOW);
  assert.equal(snapshot.todayClosedMinutes, 90);
  assert.equal(snapshot.todayLiveSeconds, 3900);
  assert.equal(snapshot.todayPendingSeconds, 1800);
  assert.equal(snapshot.todayTotalSeconds, 11100);
  assert.equal(snapshot.weekCardSeconds, 12900);

  const today = answerCronosPrompt("today", "es", snapshot);
  assert.match(today, /Hoy llevas \*\*3 h 5 min\*\*/);
  assert.match(today, /Obra Pérez/);
  assert.match(today, /pendientes de sincronizar/);
  assert.doesNotMatch(today, /he iniciado|I started|timer started/i);

  const week = answerCronosPrompt("week", "es", snapshot);
  assert.match(week, /Esta semana: \*\*3 h 35 min\*\*/);
  assert.match(week, /\+8%/);
  assert.match(week, /sin sincronizar/);

  const month = answerCronosPrompt("month", "en", snapshot);
  assert.match(month, /This month: \*\*11 h 5 min\*\*/);

  const active = answerCronosPrompt("active", "en", snapshot);
  assert.match(active, /running on \*\*Obra Pérez\*\*/);
  assert.match(active, /01:05:00/);
  assert.doesNotMatch(active, /I started|stopped the timer/);
});

test("a timer that started on another UTC day is not added to today", () => {
  const snapshot = buildCronosSnapshot({
    ...FACTS,
    pendingManual: [],
    liveTimer: { ...FACTS.liveTimer!, startedAt: "2026-12-04T15:00:00.000Z" },
  }, NOW);
  assert.equal(snapshot.todayLiveSeconds, 0);
  assert.equal(snapshot.todayTotalSeconds, 90 * 60);
  const answer = answerCronosPrompt("today", "es", snapshot);
  assert.match(answer, /no empezó hoy/);
  assert.match(answer, /01:05:00/);
});

test("missing summaries stay honest and an idle timer is explicit", () => {
  const snapshot = buildCronosSnapshot({
    ...FACTS,
    weekKnown: false,
    monthKnown: false,
    weekMinutes: null,
    monthMinutes: null,
    monthByDay: [],
    liveTimer: null,
    pendingManual: [],
  }, NOW);
  assert.equal(snapshot.todayTotalSeconds, null);
  assert.match(answerCronosPrompt("today", "es", snapshot), /Todavía no tengo las horas de hoy/);
  assert.match(answerCronosPrompt("week", "en", snapshot), /don't have the weekly summary/);
  assert.match(answerCronosPrompt("active", "es", snapshot), /No tienes un timer activo/);
});

test("today follows the clock passed in, so a stale memo cannot keep yesterday", () => {
  const beforeMidnight = buildCronosSnapshot(FACTS, new Date("2026-12-05T23:59:00.000Z"));
  const afterMidnight = buildCronosSnapshot(FACTS, new Date("2026-12-06T00:01:00.000Z"));
  assert.equal(beforeMidnight.todayKey, "2026-12-05");
  assert.equal(afterMidnight.todayKey, "2026-12-06");
  assert.match(answerCronosPrompt("today", "es", beforeMidnight), /3 h 5 min/);
  assert.equal(afterMidnight.todayTotalSeconds, 0);
  assert.match(answerCronosPrompt("today", "es", afterMidnight), /Hoy llevas \*\*0 min\*\*/);
  assert.doesNotMatch(answerCronosPrompt("today", "es", afterMidnight), /3 h 5 min/);
});

test("an unconfirmed timer is not reported as idle", () => {
  const unknown = buildCronosSnapshot({ ...FACTS, liveTimer: null, timerKnown: false }, NOW);
  const answer = answerCronosPrompt("active", "es", unknown);
  assert.match(answer, /no puedo confirmar/);
  assert.doesNotMatch(answer, /No tienes un timer activo/);

  const idle = buildCronosSnapshot({ ...FACTS, liveTimer: null, timerKnown: true }, NOW);
  assert.match(answerCronosPrompt("active", "es", idle), /No tienes un timer activo/);
  assert.match(answerCronosPrompt("active", "en", unknown), /can't confirm whether a timer is running/);
});

test("history hydration keeps turns typed before storage was read", () => {
  const stored = [{ id: "stored-1", role: "user" as const, content: "ayer", timestamp: 1 }];
  const pending = [{ id: "live-1", role: "user" as const, content: "¿Cuánto llevo hoy?", timestamp: 2 }];
  const merged = mergeHydratedMessages(stored, pending);
  assert.deepEqual(merged.map((message) => message.id), ["stored-1", "live-1"]);
  assert.deepEqual(mergeHydratedMessages(stored, []), stored);
});

test("today near local midnight follows the device zone instead of UTC", () => {
  const now = new Date("2026-12-07T05:30:00.000Z");
  const facts: CronosFacts = {
    ...FACTS,
    timeZone: "America/Chicago",
    monthByDay: [{ date: "2026-12-06", minutes: 90 }],
    monthMinutes: 90,
    weekMinutes: 90,
    pendingManual: [],
    liveTimer: {
      status: "running",
      label: "Obra",
      elapsedSeconds: 1800,
      startedAt: "2026-12-07T04:00:00.000Z",
    },
  };
  const local = buildCronosSnapshot(facts, now);
  assert.equal(local.todayKey, "2026-12-06");
  assert.equal(local.todayClosedMinutes, 90);
  assert.equal(local.todayLiveSeconds, 1800);
  assert.match(answerCronosPrompt("today", "es", local), /2 h/);

  const utc = buildCronosSnapshot({ ...facts, timeZone: "UTC" }, now);
  assert.equal(utc.todayKey, "2026-12-07");
  assert.equal(utc.todayClosedMinutes, 0);
  assert.equal(utc.todayLiveSeconds, 1800);
});

test("typed Spanish and English time questions stay on the tracker and never invent a project total", () => {
  assert.equal(classifyCronosQuestion("¿Cuántas horas llevo hoy?"), "today");
  assert.equal(classifyCronosQuestion("how many hours did I work today"), "today");
  assert.equal(classifyCronosQuestion("cuantas horas hice ayer"), "yesterday");
  assert.equal(classifyCronosQuestion("hours yesterday"), "yesterday");
  assert.equal(classifyCronosQuestion("how many hours this week"), "week");
  assert.equal(classifyCronosQuestion("resumen del mes"), "month");
  assert.equal(classifyCronosQuestion("is my timer running"), "active");
  assert.equal(classifyCronosQuestion("what project has the most hours"), "no-project-split");
  assert.equal(classifyCronosQuestion("último registro"), "no-last-entry");
  assert.equal(classifyCronosQuestion("last week hours"), "no-previous-period");
  assert.equal(classifyCronosQuestion("stop the timer"), null);
  assert.equal(classifyCronosQuestion("¿Por qué variaron mis horas?"), null);

  const project = answerCronosPrompt("no-project-split", "es", buildCronosSnapshot(FACTS, NOW));
  assert.match(project, /No voy a inventar un total/);
  assert.doesNotMatch(project, /\d/);
  const yesterday = answerCronosPrompt("yesterday", "en", buildCronosSnapshot({
    ...FACTS,
    monthByDay: [{ date: "2026-12-04", minutes: 45 }],
  }, NOW));
  assert.match(yesterday, /Yesterday: \*\*45 min\*\*/);
});

test("quick prompts match only their labels, never a timer command", () => {
  const prompts = [
    { id: "today" as const, label: "¿Cuánto llevo hoy?" },
    { id: "active" as const, label: "¿Tengo un timer activo?" },
  ];
  assert.equal(matchCronosPrompt("  ¿cuánto llevo hoy? ", prompts), "today");
  assert.equal(matchCronosPrompt("detén el timer", prompts), null);
  assert.equal(matchCronosPrompt("stop the timer", prompts), null);
  assert.equal(matchCronosPrompt("   ", prompts), null);
});

test("message formatting highlights times, bold, and lists", () => {
  const blocks = parseCronosMessage("Esta semana llevas **12.5h** en 4 registros.\n\n- 2 h cerradas\n- timer 01:05:00");
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0]?.kind, "paragraph");
  if (blocks[0]?.kind === "paragraph") {
    assert.deepEqual(blocks[0].inlines.map((inline) => inline.kind), ["text", "time", "text"]);
    assert.equal(blocks[0].inlines[1]?.text, "12.5h");
  }
  assert.equal(blocks[1]?.kind, "list");
  if (blocks[1]?.kind === "list") {
    assert.equal(blocks[1].items.length, 2);
    assert.equal(blocks[1].items[1]?.some((inline) => inline.kind === "time" && inline.text === "01:05:00"), true);
  }
});

test("chat storage is scoped per user and drops the shared legacy thread", () => {
  assert.equal(cronosStorageKeys(null), null);
  assert.equal(cronosStorageKeys("  "), null);
  assert.deepEqual(cronosStorageKeys("usr_worker_001"), {
    messages: "semse_labor_chat_v1:usr_worker_001",
    thread: "semse_labor_chat_thread_v1:usr_worker_001",
  });
  assert.equal(cronosStorageKeys("../other")?.messages, "semse_labor_chat_v1:___other");
  assert.notEqual(cronosStorageKeys("usr_a")?.messages, cronosStorageKeys("usr_b")?.messages);

  const storage = new MemoryStorage({
    semse_labor_chat_v1: JSON.stringify([{ id: "welcome", role: "assistant", content: "hola", timestamp: 1 }]),
    "semse_labor_chat_v1:usr_a": JSON.stringify([
      { id: "welcome", role: "assistant", content: "viejo", timestamp: 1 },
      { id: "user-1", role: "user", content: "¿Cuánto llevo hoy?", timestamp: 2 },
    ]),
    "semse_labor_chat_thread_v1:usr_a": "thread-a",
  });
  removeLegacyCronosKeys(storage);
  assert.equal(storage.getItem("semse_labor_chat_v1"), null);
  const restored = parseStoredCronosMessages(storage.getItem("semse_labor_chat_v1:usr_a"));
  assert.equal(restored.length, 1);
  assert.equal(restored[0]?.content, "¿Cuánto llevo hoy?");

  clearCronosStorage(storage);
  assert.equal(storage.length, 0);
});

test("retry does not duplicate the failed question, and scroll sticks only near the bottom", () => {
  const messages = [{ role: "user", content: "resumen" }];
  assert.equal(shouldAppendUserTurn(messages, "resumen", true), false);
  assert.equal(shouldAppendUserTurn(messages, "otra pregunta", true), true);
  assert.equal(shouldAppendUserTurn(messages, "resumen", false), true);
  assert.equal(isNearBottom(0, 400, 400), true);
  assert.equal(isNearBottom(0, 1000, 200), false);
  assert.equal(isNearBottom(800, 1000, 200, 96), true);
});

class MemoryStorage {
  private readonly values = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.values.set(key, value);
  }

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}
