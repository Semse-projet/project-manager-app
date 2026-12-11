import { ApiError } from "../api/client";
import type { ActiveTimer, createManualEntry as CreateManualEntry } from "../api/labor";
import { loadLocalHistory, markLocalHistoryRejected, replaceLocalHistoryEntry, type LocalHistoryEntry } from "./localTimer";

export type ManualEntryInput = Parameters<typeof CreateManualEntry>[0];

export type LocalSyncOutcome = { synced: number; rejected: number; pending: number };

/** Reason stored on sessions that cannot be represented as a manual entry (the API takes HH:MM, end after start). */
export const TOO_SHORT_REASON = "La sesión duró menos de un minuto; no se puede subir como entrada manual.";
export const CROSS_DAY_REASON = "La sesión cruza de un día a otro; regístrala a mano desde la web.";

/**
 * 400/404/422 mean the server will never accept this payload: retrying forever hides the loss from the worker.
 * 401/403 (session), 408/409/429 and 5xx/network errors are transient: the session stays pending and is retried.
 */
export function isPermanentRejection(error: unknown): boolean {
  return error instanceof ApiError && [400, 404, 422].includes(error.status);
}

export function formatManualDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function formatManualTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function isPendingLocalSession(entry: LocalHistoryEntry): boolean {
  return entry.id.startsWith("local-timer-") && Boolean(entry.endedAt) && !entry.localSyncRejectedAt;
}

/**
 * Uploads finished offline sessions as manual entries. A session is only replaced once the server returns its own
 * record (never treated as synced on a rejection); a permanent rejection is recorded on the session instead of being
 * retried on every screen load.
 */
export async function syncLocalHistory(
  createManualEntry: (input: ManualEntryInput) => Promise<NonNullable<ActiveTimer>>,
): Promise<LocalSyncOutcome> {
  const outcome: LocalSyncOutcome = { synced: 0, rejected: 0, pending: 0 };
  const pending = (await loadLocalHistory().catch(() => [] as LocalHistoryEntry[])).filter(isPendingLocalSession);
  for (const entry of pending) {
    const started = new Date(entry.startedAt);
    const ended = new Date(entry.endedAt as string);
    if (!Number.isFinite(started.getTime()) || !Number.isFinite(ended.getTime()) || started.toDateString() !== ended.toDateString()) {
      await markLocalHistoryRejected(entry.id, CROSS_DAY_REASON);
      outcome.rejected += 1;
      continue;
    }
    const startTime = formatManualTime(started);
    const endTime = formatManualTime(ended);
    if (startTime === endTime) {
      await markLocalHistoryRejected(entry.id, TOO_SHORT_REASON);
      outcome.rejected += 1;
      continue;
    }
    try {
      const remote = await createManualEntry({
        purpose: entry.purpose,
        date: formatManualDate(started),
        startTime,
        endTime,
        breakMinutes: entry.breakMinutes,
        jobId: entry.jobId ?? undefined,
        freeProjectId: entry.freeProjectId ?? undefined,
        notes: entry.notes ?? undefined,
        clientEventId: entry.clientEventId ?? entry.id,
      });
      await replaceLocalHistoryEntry(entry.id, remote);
      outcome.synced += 1;
    } catch (caught) {
      if (isPermanentRejection(caught)) {
        await markLocalHistoryRejected(entry.id, (caught as ApiError).message);
        outcome.rejected += 1;
      } else {
        outcome.pending += 1;
      }
    }
  }
  return outcome;
}
