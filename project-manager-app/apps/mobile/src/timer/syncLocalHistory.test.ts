import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError } from "../api/client";
import { LOCAL_HISTORY_KEY, loadLocalHistory } from "./localTimer";
import { CROSS_DAY_REASON, TOO_SHORT_REASON, isPermanentRejection, syncLocalHistory } from "./syncLocalHistory";

function session(id: string, startedAt: string, endedAt: string) {
  return { id, purpose: "personal", status: "completed", startedAt, endedAt, breakMinutes: 0, notes: null, clientEventId: `evt-${id}` };
}

async function seed(entries: unknown[]) {
  await AsyncStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(entries));
}

beforeEach(async () => {
  await AsyncStorage.clear();
});

it("classifies only 400/404/422 as permanent rejections", () => {
  expect(isPermanentRejection(new ApiError("bad", 400))).toBe(true);
  expect(isPermanentRejection(new ApiError("gone", 404))).toBe(true);
  expect(isPermanentRejection(new ApiError("invalid", 422))).toBe(true);
  for (const status of [401, 403, 408, 409, 429, 500, 503]) expect(isPermanentRejection(new ApiError("x", status))).toBe(false);
  expect(isPermanentRejection(new TypeError("Network request failed"))).toBe(false);
});

it("never sends a session shorter than a minute and marks it as not synced", async () => {
  await seed([session("local-timer-1", "2026-12-09T10:00:05", "2026-12-09T10:00:40")]);
  const create = jest.fn();
  expect(await syncLocalHistory(create)).toEqual({ synced: 0, rejected: 1, pending: 0 });
  expect(create).not.toHaveBeenCalled();
  const [entry] = await loadLocalHistory();
  expect(entry.localSyncRejectReason).toBe(TOO_SHORT_REASON);
  expect(entry.localSyncRejectedAt).toEqual(expect.any(String));
});

it("marks a cross-day session as not synced instead of skipping it silently", async () => {
  await seed([session("local-timer-2", "2026-12-08T23:30:00", "2026-12-09T00:30:00")]);
  const create = jest.fn();
  expect((await syncLocalHistory(create)).rejected).toBe(1);
  expect(create).not.toHaveBeenCalled();
  expect((await loadLocalHistory())[0].localSyncRejectReason).toBe(CROSS_DAY_REASON);
});

it("stops retrying a session the server rejects with 400 and keeps it visible", async () => {
  await seed([session("local-timer-3", "2026-12-09T10:00:00", "2026-12-09T11:00:00")]);
  const create = jest.fn().mockRejectedValue(new ApiError("endTime must be after startTime", 400));
  expect(await syncLocalHistory(create)).toEqual({ synced: 0, rejected: 1, pending: 0 });
  expect(await syncLocalHistory(create)).toEqual({ synced: 0, rejected: 0, pending: 0 });
  expect(create).toHaveBeenCalledTimes(1);
  const history = await loadLocalHistory();
  expect(history).toHaveLength(1);
  expect(history[0].localSyncRejectReason).toBe("endTime must be after startTime");
});

it.each([
  ["network", new TypeError("Network request failed")],
  ["5xx", new ApiError("down", 503)],
  ["expired session", new ApiError("unauthorized", 401)],
])("keeps a session pending and retries it after a %s error", async (_label, error) => {
  await seed([session("local-timer-4", "2026-12-09T10:00:00", "2026-12-09T11:00:00")]);
  const create = jest.fn().mockRejectedValueOnce(error).mockResolvedValueOnce({ id: "remote-1", status: "completed" });
  expect(await syncLocalHistory(create)).toEqual({ synced: 0, rejected: 0, pending: 1 });
  expect((await loadLocalHistory())[0].localSyncRejectedAt).toBeUndefined();
  expect(await syncLocalHistory(create)).toEqual({ synced: 1, rejected: 0, pending: 0 });
  expect((await loadLocalHistory())[0].id).toBe("remote-1");
});

it("sends HH:MM times and the client event id, and replaces the session only with the server record", async () => {
  await seed([session("local-timer-5", "2026-12-09T08:05:00", "2026-12-09T09:10:00"), session("remote-9", "2026-12-09T07:00:00", "2026-12-09T07:30:00")]);
  const create = jest.fn().mockResolvedValue({ id: "remote-5", status: "completed" });
  expect(await syncLocalHistory(create)).toEqual({ synced: 1, rejected: 0, pending: 0 });
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-12-09", startTime: "08:05", endTime: "09:10", clientEventId: "evt-local-timer-5" }));
  expect((await loadLocalHistory()).map((entry) => entry.id)).toEqual(["remote-5", "remote-9"]);
});

it("keeps the job and the note of an offline job-linked session when syncing it", async () => {
  await seed([{ ...session("local-timer-9", "2026-12-11T08:00:00", "2026-12-11T09:30:00"), purpose: "job_linked", jobId: "job1", notes: "Sin señal en la obra" }]);
  const create = jest.fn().mockResolvedValue({ id: "te9", status: "completed" });
  expect((await syncLocalHistory(create)).synced).toBe(1);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ purpose: "job_linked", jobId: "job1", notes: "Sin señal en la obra" }));
});
