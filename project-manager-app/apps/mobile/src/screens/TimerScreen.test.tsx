import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ApiError } from "../api/client";
import { fetchActiveTimer, fetchTrackerJobs, startTimer, stopTimer } from "../api/labor";
import {
  isProximityTrackingActive,
  requestProximityPermissions,
  startProximityTracking,
  stopProximityTracking,
} from "../geo/backgroundLocation";
import { refreshProximitySites } from "../geo/refreshSites";
import { hasSeenProximityPrimer, markProximityPrimerSeen } from "../geo/permissionPrimer";
import { loadProximityMode } from "../geo/siteCache";
import { registerProximityNotificationCategory, requestNotificationPermissions } from "../notifications/notifications";
import { saveLocalTimer, startLocalTimer } from "../timer/localTimer";
import TimerScreen, { formatElapsedSeconds, getElapsedSeconds } from "./TimerScreen";

jest.mock("@react-navigation/native", () => ({
  useFocusEffect: (effect: () => void | (() => void)) => require("react").useEffect(effect, []),
}));
jest.mock("../api/labor", () => ({ fetchActiveTimer: jest.fn(), fetchTrackerJobs: jest.fn(), startTimer: jest.fn(), stopTimer: jest.fn(), pauseTimer: jest.fn(), resumeTimer: jest.fn() }));
jest.mock("../geo/backgroundLocation", () => ({
  isProximityTrackingActive: jest.fn(),
  requestProximityPermissions: jest.fn(),
  startProximityTracking: jest.fn(),
  stopProximityTracking: jest.fn(),
}));
jest.mock("../geo/refreshSites", () => ({ refreshProximitySites: jest.fn() }));
jest.mock("../geo/permissionPrimer", () => ({ hasSeenProximityPrimer: jest.fn(), markProximityPrimerSeen: jest.fn() }));
jest.mock("../geo/siteCache", () => ({ loadProximityMode: jest.fn() }));
jest.mock("../notifications/notifications", () => ({
  registerProximityNotificationCategory: jest.fn(),
  requestNotificationPermissions: jest.fn(),
}));
jest.mock("../timer/localTimer", () => ({
  isReasonableActiveTimer: jest.fn((timer) => Boolean(timer && timer.status !== "completed")),
  loadLocalTimer: jest.fn().mockResolvedValue(null),
  loadLocalHistory: jest.fn().mockResolvedValue([]),
  saveLocalTimer: jest.fn().mockResolvedValue(undefined),
  startLocalTimer: jest.fn().mockResolvedValue({ id: "local-timer-test", status: "running", purpose: "personal", startedAt: new Date().toISOString(), accumulatedSeconds: 0, durationMinutes: null }),
  pauseLocalTimer: jest.fn().mockResolvedValue({ id: "local-timer-test", status: "paused", purpose: "personal", startedAt: new Date().toISOString(), accumulatedSeconds: 0, durationMinutes: null }),
  resumeLocalTimer: jest.fn().mockResolvedValue({ id: "local-timer-test", status: "running", purpose: "personal", startedAt: new Date().toISOString(), accumulatedSeconds: 0, durationMinutes: null }),
  stopLocalTimer: jest.fn().mockResolvedValue({ id: "local-timer-test", status: "completed", purpose: "personal", startedAt: new Date().toISOString(), accumulatedSeconds: 0, durationMinutes: 0 }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  (fetchActiveTimer as jest.Mock).mockResolvedValue(null);
  (fetchTrackerJobs as jest.Mock).mockResolvedValue([]);
  (refreshProximitySites as jest.Mock).mockResolvedValue(undefined);
  (isProximityTrackingActive as jest.Mock).mockResolvedValue(false);
  // Most tests aren't about the primer itself — default to "already seen" so
  // toggling tracking goes straight to the permission flow, as before.
  (hasSeenProximityPrimer as jest.Mock).mockResolvedValue(true);
});

it("shows no active session and an Iniciar button when nothing is running", async () => {
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Sin sesión activa")).toBeTruthy());
  expect(screen.getByText("Iniciar reloj personal")).toBeTruthy();
});

it("keeps the timer available when proximity site refresh fails", async () => {
  (refreshProximitySites as jest.Mock).mockRejectedValue(new Error("GPS unavailable"));

  await render(<TimerScreen />);

  await waitFor(() => expect(screen.getByText("Iniciar reloj personal")).toBeTruthy());
  expect(screen.queryByText("GPS unavailable")).toBeNull();
});

it("starting a timer calls the API and flips to the running state", async () => {
  (startTimer as jest.Mock).mockResolvedValue({ id: "te1", status: "running", purpose: "personal", jobId: null, freeProjectId: null, startedAt: new Date().toISOString() });
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Iniciar reloj personal")).toBeTruthy());

  await fireEvent.press(screen.getByText("Iniciar reloj personal"));

  await waitFor(() => expect(screen.getByText("Corriendo")).toBeTruthy());
  expect(startTimer).toHaveBeenCalledWith(expect.objectContaining({ purpose: "personal" }));
});

it("calculates and formats elapsed time for running and paused timers", () => {
  const now = Date.parse("2026-08-30T12:00:10.000Z");
  expect(getElapsedSeconds({ status: "running", startedAt: "2026-08-30T12:00:00.000Z", resumedAt: null, accumulatedSeconds: 5, durationMinutes: null }, now)).toBe(15);
  expect(getElapsedSeconds({ status: "paused", startedAt: "2026-08-30T12:00:00.000Z", resumedAt: null, accumulatedSeconds: 125, durationMinutes: null }, now)).toBe(125);
  expect(formatElapsedSeconds(3661)).toBe("01:01:01");
});

it("shows the running state from a pre-existing active timer and stops it", async () => {
  (fetchActiveTimer as jest.Mock).mockResolvedValue({
    id: "te1", status: "running", purpose: "personal", jobId: null, freeProjectId: null, startedAt: new Date().toISOString(),
  });
  (stopTimer as jest.Mock).mockResolvedValue(null);
  await render(<TimerScreen />);

  await waitFor(() => expect(screen.getByText("Corriendo")).toBeTruthy());
  await fireEvent.press(screen.getByText("Detener"));

  await waitFor(() => expect(stopTimer).toHaveBeenCalledWith("te1"));
  await waitFor(() => expect(screen.getByText("Sin sesión activa")).toBeTruthy());
});

it("refuses to enable proximity tracking when the profile mode is off", async () => {
  (loadProximityMode as jest.Mock).mockResolvedValue("off");
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Sin sesión activa")).toBeTruthy());

  await fireEvent(screen.getByRole("switch"), "valueChange", true);

  await waitFor(() =>
    expect(screen.getByText(/está "Desactivado" en Ajustes/)).toBeTruthy(),
  );
  expect(requestProximityPermissions).not.toHaveBeenCalled();
  expect(startProximityTracking).not.toHaveBeenCalled();
});

it("enables proximity tracking when permissions are granted", async () => {
  (loadProximityMode as jest.Mock).mockResolvedValue("ask");
  (requestProximityPermissions as jest.Mock).mockResolvedValue({ granted: true });
  (requestNotificationPermissions as jest.Mock).mockResolvedValue(true);
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Sin sesión activa")).toBeTruthy());

  await fireEvent(screen.getByRole("switch"), "valueChange", true);

  await waitFor(() => expect(startProximityTracking).toHaveBeenCalledTimes(1));
  expect(registerProximityNotificationCategory).toHaveBeenCalledTimes(1);
});

it("shows the permission primer before the first-ever permission request, and proceeds after confirming", async () => {
  (hasSeenProximityPrimer as jest.Mock).mockResolvedValue(false);
  (loadProximityMode as jest.Mock).mockResolvedValue("ask");
  (requestProximityPermissions as jest.Mock).mockResolvedValue({ granted: true });
  (requestNotificationPermissions as jest.Mock).mockResolvedValue(true);
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Sin sesión activa")).toBeTruthy());

  await fireEvent(screen.getByRole("switch"), "valueChange", true);

  await waitFor(() => expect(screen.getByText("Antes de pedir el permiso")).toBeTruthy());
  expect(requestProximityPermissions).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText("Entendido"));

  await waitFor(() => expect(startProximityTracking).toHaveBeenCalledTimes(1));
  expect(markProximityPrimerSeen).toHaveBeenCalledTimes(1);
});

it('dismissing the primer with "Ahora no" never requests permissions', async () => {
  (hasSeenProximityPrimer as jest.Mock).mockResolvedValue(false);
  (loadProximityMode as jest.Mock).mockResolvedValue("ask");
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Sin sesión activa")).toBeTruthy());

  await fireEvent(screen.getByRole("switch"), "valueChange", true);
  await waitFor(() => expect(screen.getByText("Antes de pedir el permiso")).toBeTruthy());

  await fireEvent.press(screen.getByText("Ahora no"));

  expect(requestProximityPermissions).not.toHaveBeenCalled();
  expect(markProximityPrimerSeen).not.toHaveBeenCalled();
});

it("shows a session the server rejected as «No sincronizada» instead of hiding it", async () => {
  const { loadLocalHistory } = jest.requireMock("../timer/localTimer") as { loadLocalHistory: jest.Mock };
  loadLocalHistory.mockResolvedValue([
    { id: "local-timer-9", status: "completed", purpose: "personal", startedAt: "2026-12-09T10:00:00.000Z", endedAt: "2026-12-09T10:00:30.000Z", durationMinutes: 0, localSyncRejectedAt: "2026-12-09T10:01:00.000Z", localSyncRejectReason: "too short" },
  ]);
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("No sincronizada")).toBeTruthy());
  expect(screen.getByText(/quedaron solo en este teléfono/)).toBeTruthy();
  loadLocalHistory.mockResolvedValue([]);
});

it("starts a job-linked session with the selected job and the quick note", async () => {
  (fetchTrackerJobs as jest.Mock).mockResolvedValue([{ jobId: "job1", jobTitle: "Baseboard y crown molding" }]);
  (startTimer as jest.Mock).mockResolvedValue({ id: "te2", status: "running", purpose: "job_linked", jobId: "job1", notes: "Entrada por la puerta lateral", startedAt: new Date().toISOString() });
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Baseboard y crown molding")).toBeTruthy());

  await fireEvent.press(screen.getByText("Baseboard y crown molding"));
  await fireEvent.changeText(screen.getByLabelText("Nota rápida de la sesión"), "  Entrada por la puerta lateral ");
  await fireEvent.press(screen.getByText("Iniciar en Baseboard y crown molding"));

  await waitFor(() => expect(startTimer).toHaveBeenCalledTimes(1));
  expect(startLocalTimer).toHaveBeenCalledWith({ jobId: "job1", notes: "Entrada por la puerta lateral" });
  expect(startTimer).toHaveBeenCalledWith(expect.objectContaining({ purpose: "job_linked", jobId: "job1", notes: "Entrada por la puerta lateral" }));
  await waitFor(() => expect(screen.getByText("Job: Baseboard y crown molding")).toBeTruthy());
  expect(screen.getByText("Nota: Entrada por la puerta lateral")).toBeTruthy();
});

it("tapping the selected job again goes back to a personal session without a jobId", async () => {
  (fetchTrackerJobs as jest.Mock).mockResolvedValue([{ jobId: "job1", jobTitle: "Baseboard y crown molding" }]);
  (startTimer as jest.Mock).mockResolvedValue({ id: "te3", status: "running", purpose: "personal", jobId: null, startedAt: new Date().toISOString() });
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Baseboard y crown molding")).toBeTruthy());

  await fireEvent.press(screen.getByText("Baseboard y crown molding"));
  await fireEvent.press(screen.getByText("Baseboard y crown molding"));
  await fireEvent.press(screen.getByText("Iniciar reloj personal"));

  await waitFor(() => expect(startTimer).toHaveBeenCalledTimes(1));
  const input = (startTimer as jest.Mock).mock.calls[0][0];
  expect(input.purpose).toBe("personal");
  expect(input).not.toHaveProperty("jobId");
  expect(input).not.toHaveProperty("notes");
});

it("drops the local copy and shows the server's reason when the start is rejected", async () => {
  (fetchTrackerJobs as jest.Mock).mockResolvedValue([{ jobId: "job9", jobTitle: "Job ajeno" }]);
  (startTimer as jest.Mock).mockRejectedValue(new ApiError("Job not assigned to this worker", 403));
  await render(<TimerScreen />);
  await waitFor(() => expect(screen.getByText("Job ajeno")).toBeTruthy());

  await fireEvent.press(screen.getByText("Job ajeno"));
  await fireEvent.press(screen.getByText("Iniciar en Job ajeno"));

  await waitFor(() => expect(screen.getByText("Job not assigned to this worker")).toBeTruthy());
  expect(saveLocalTimer).toHaveBeenCalledWith(null);
  expect(screen.getByText("Sin sesión activa")).toBeTruthy();
  expect(screen.queryByText("Modo local activo: el reloj funciona sin conexión.")).toBeNull();
});
