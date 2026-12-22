import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { chatWithPrometeo, fetchPrometeoOperationalContext, getPrometeoConversation, invokePrometeoTool, listPrometeoConversations, listPrometeoMemories, uploadPrometeoAttachment } from "../../api/prometeo";

import * as DocumentPicker from "expo-document-picker";
import { fetchProfile } from "../../api/profile";
import { FIELD_MODE_STORAGE_KEY } from "../../prometeo/field-mode";
import PrometeoScreen from "./PrometeoScreen";

jest.mock("../../api/prometeo", () => ({
  chatWithPrometeo: jest.fn(),
  fetchPrometeoOperationalContext: jest.fn(),
  listPrometeoMemories: jest.fn(),
  deletePrometeoMemory: jest.fn(),
  listPrometeoConversations: jest.fn(),
  getPrometeoConversation: jest.fn(),
  renamePrometeoConversation: jest.fn(),
  deletePrometeoConversation: jest.fn(),
  submitPrometeoFeedback: jest.fn(),
  invokePrometeoTool: jest.fn(),
  approvePrometeoToolInvocation: jest.fn(),
  uploadPrometeoAttachment: jest.fn(),
}));
jest.mock("../../api/profile", () => ({
  fetchProfile: jest.fn(),
  updateAssistantPreferences: jest.fn(),
}));
jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: false })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: false })),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

const mockNavigation = {
  setParams: jest.fn(),
  getParent: () => ({ navigate: jest.fn() }),
} as unknown as Parameters<typeof PrometeoScreen>[0]["navigation"];
const mockRoute = { params: {} } as unknown as Parameters<typeof PrometeoScreen>[0]["route"];

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  (fetchProfile as jest.Mock).mockResolvedValue({ displayName: "Samuel" });
  (fetchPrometeoOperationalContext as jest.Mock).mockResolvedValue({});
  (listPrometeoMemories as jest.Mock).mockResolvedValue({ memories: [] });
  (listPrometeoConversations as jest.Mock).mockResolvedValue({ conversations: [] });
  (chatWithPrometeo as jest.Mock)
    .mockResolvedValueOnce({ threadId: "thr-1", agentId: "prometeo", response: "Primera respuesta", mode: "runtime", timestamp: "2026-12-21T00:00:00.000Z" })
    .mockResolvedValueOnce({ threadId: "thr-1", agentId: "prometeo", response: "Segunda respuesta", mode: "runtime", timestamp: "2026-12-21T00:01:00.000Z" });
});

it("pinta burbujas, deja el compositor abajo y reenvía historial con threadId", async () => {
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);

  expect(screen.getByTestId("prometeo-composer")).toBeTruthy();
  expect(screen.getByLabelText("Message for Prometeo")).toBeTruthy();
  expect(screen.queryByText("Respuesta")).toBeNull();
  expect(screen.queryByText("Consultar a Prometeo")).toBeNull();

  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "hola");
  await fireEvent.press(screen.getByLabelText("Send message"));

  await waitFor(() => expect(screen.getByText("hola")).toBeTruthy());
  expect(screen.getByTestId("prometeo-user-bubble")).toBeTruthy();
  expect(screen.getByText("Primera respuesta")).toBeTruthy();
  expect(screen.queryByTestId("prometeo-job-cards")).toBeNull();
  expect(screen.getByText("Copy as…")).toBeTruthy();
  expect(screen.getByLabelText("Helpful")).toBeTruthy();

  expect(chatWithPrometeo).toHaveBeenNthCalledWith(1, expect.objectContaining({
    message: "hola",
    agentId: "prometeo",
  }), expect.anything());
  expect((chatWithPrometeo as jest.Mock).mock.calls[0][0].threadId).toBeUndefined();

  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "y ahora?");
  await fireEvent.press(screen.getByLabelText("Send message"));

  await waitFor(() => expect(chatWithPrometeo).toHaveBeenCalledTimes(2));
  expect(chatWithPrometeo).toHaveBeenNthCalledWith(2, expect.objectContaining({
    message: "y ahora?",
    threadId: "thr-1",
    history: [
      { role: "user", content: "hola" },
      { role: "assistant", content: "Primera respuesta" },
    ],
  }), expect.anything());
  expect(screen.getByText("Segunda respuesta")).toBeTruthy();
  expect(screen.getAllByLabelText("Helpful")).toHaveLength(2);
});

it("activa modo obra, agranda toques, prioriza la cámara y guarda la preferencia", async () => {
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);

  const toggle = await screen.findByTestId("prometeo-field-mode-toggle");
  expect(toggle.props.accessibilityState?.checked).toBeFalsy();
  expect(screen.getByTestId("prometeo-camera-btn")).not.toHaveStyle({ minHeight: 56 });

  await fireEvent.press(toggle);

  await waitFor(() => expect(screen.getByTestId("prometeo-field-mode-toggle").props.accessibilityState?.checked).toBe(true));
  expect(screen.getByText("Field mode on")).toBeTruthy();
  expect(screen.getByTestId("prometeo-camera-btn")).toHaveStyle({ minHeight: 56, minWidth: 56 });
  expect(screen.getByTestId("prometeo-mic-btn")).toHaveStyle({ minHeight: 48, minWidth: 48 });
  expect(screen.getByTestId("prometeo-gallery-btn")).toHaveStyle({ minHeight: 48, minWidth: 48 });
  expect(screen.getByTestId("prometeo-documents-btn")).toHaveStyle({ minHeight: 48, minWidth: 48 });
  expect(screen.getByTestId("prometeo-send-btn")).toHaveStyle({ minHeight: 48, minWidth: 48 });
  expect(screen.getByLabelText("Message for Prometeo")).toHaveStyle({ fontSize: 18 });
  await waitFor(async () => expect(await AsyncStorage.getItem(FIELD_MODE_STORAGE_KEY)).toBe("1"));

  await fireEvent.press(screen.getByText("View history"));
  await waitFor(() => expect(screen.getByLabelText("Search by title or text")).toBeTruthy());
});

it("restaura el modo obra guardado al abrir el chat", async () => {
  await AsyncStorage.setItem(FIELD_MODE_STORAGE_KEY, "1");
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await waitFor(() => expect(screen.getByTestId("prometeo-field-mode-toggle").props.accessibilityState?.checked).toBe(true));
  expect(screen.getByTestId("prometeo-camera-btn")).toHaveStyle({ minHeight: 56 });
});

it("muestra chips de seguimiento tras la respuesta y solo llena el campo", async () => {
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockResolvedValue({
    threadId: "thr-1",
    agentId: "prometeo",
    response: "Hay evidencias pendientes y un riesgo de retraso.",
    mode: "runtime",
    timestamp: "2026-12-21T00:00:00.000Z",
  });
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  expect(screen.queryByTestId("prometeo-follow-up-chips")).toBeNull();

  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "estado");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByTestId("prometeo-follow-up-chips")).toBeTruthy());
  expect(screen.getByText("Review pending evidence")).toBeTruthy();

  await fireEvent.press(screen.getByText("Review pending evidence"));
  expect(chatWithPrometeo).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Message for Prometeo").props.value).toBe("What pending evidence is there now?");
});

it("no muestra chips de seguimiento si la respuesta falla", async () => {
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockRejectedValue(new Error("sin red"));
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "estado");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByText("sin red")).toBeTruthy());
  expect(screen.queryByTestId("prometeo-follow-up-chips")).toBeNull();
});

it("detiene la respuesta, conserva el mensaje y ofrece reintentar", async () => {
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockImplementation((_input: unknown, signal?: AbortSignal) => new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" })));
  }));
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "hola");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByLabelText("Stop the reply")).toBeTruthy());
  expect(screen.getByText("hola")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Stop the reply"));
  await waitFor(() => expect(screen.getByText("Reply stopped.")).toBeTruthy());
  expect(screen.getByText("hola")).toBeTruthy();
  expect(screen.getByText("Retry")).toBeTruthy();
});

it("edita un mensaje propio y regenera una respuesta completada", async () => {
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock)
    .mockResolvedValueOnce({ threadId: "thr-1", agentId: "prometeo", response: "Primera respuesta", mode: "runtime", timestamp: "2026-12-21T00:00:00.000Z" })
    .mockResolvedValueOnce({ threadId: "thr-1", agentId: "prometeo", response: "Respuesta editada", mode: "runtime", timestamp: "2026-12-21T00:01:00.000Z" })
    .mockResolvedValueOnce({ threadId: "thr-1", agentId: "prometeo", response: "Respuesta regenerada", mode: "runtime", timestamp: "2026-12-21T00:02:00.000Z" });
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "hola");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByText("Primera respuesta")).toBeTruthy());
  expect(screen.getByText("Regenerate")).toBeTruthy();

  jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
    const confirm = buttons?.find((button) => button.text === "Resend" || button.text === "Regenerate");
    confirm?.onPress?.();
  });
  await fireEvent.press(screen.getByText("Edit"));
  await fireEvent.changeText(screen.getByTestId("prometeo-edit-input"), "hola de nuevo");
  await fireEvent.press(screen.getByText("Resend"));
  await waitFor(() => expect(screen.getByText("Respuesta editada")).toBeTruthy());
  expect(screen.queryByText("Primera respuesta")).toBeNull();
  expect(chatWithPrometeo).toHaveBeenLastCalledWith(expect.objectContaining({
    message: "hola de nuevo",
    replaceStoredHistory: true,
  }), expect.anything());

  await fireEvent.press(screen.getByText("Regenerate"));
  await waitFor(() => expect(screen.getByText("Respuesta regenerada")).toBeTruthy());
  expect(screen.getByText("View previous reply")).toBeTruthy();
});

it("adjunta un PDF, muestra el chip y lo envía al API", async () => {
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///cache/plano.pdf", name: "plano.pdf", mimeType: "application/pdf", size: 2048 }],
  });
  (uploadPrometeoAttachment as jest.Mock).mockResolvedValue({
    id: "attachment:tenant/plano.pdf",
    fileId: "tenant/plano.pdf",
    type: "document",
    source: "upload",
    name: "plano.pdf",
    mimeType: "application/pdf",
    sizeBytes: 2048,
    url: "https://api.example/v1/uploads/files/tenant/plano.pdf",
    metadata: { uploadStatus: "stored" },
  });
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockResolvedValue({
    threadId: "thr-1",
    agentId: "prometeo",
    response: "Leí el plano. [VERIFY WITH CLIENT]",
    mode: "runtime",
    timestamp: "2026-12-21T00:00:00.000Z",
  });

  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.press(screen.getByTestId("prometeo-documents-btn"));
  await waitFor(() => expect(screen.getByTestId("prometeo-attachment-chip")).toBeTruthy());
  expect(screen.getByText("plano.pdf · Document")).toBeTruthy();
  expect(uploadPrometeoAttachment).toHaveBeenCalledWith(expect.objectContaining({
    name: "plano.pdf",
    mimeType: "application/pdf",
    sizeBytes: 2048,
    source: "upload",
  }));

  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(chatWithPrometeo).toHaveBeenCalled());
  expect(chatWithPrometeo).toHaveBeenCalledWith(expect.objectContaining({
    attachments: [expect.objectContaining({
      name: "plano.pdf",
      mimeType: "application/pdf",
      fileId: "tenant/plano.pdf",
      type: "document",
      source: "upload",
    })],
  }), expect.anything());

  await fireEvent.press(screen.getByTestId("prometeo-documents-btn"));
  await waitFor(() => expect(screen.getByTestId("prometeo-attachment-chip")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("Remove plano.pdf"));
  expect(screen.queryByTestId("prometeo-attachment-chip")).toBeNull();
});

it("rechaza un ejecutable y no lo sube", async () => {
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///cache/run.exe", name: "run.exe", mimeType: "application/octet-stream", size: 128 }],
  });
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.press(screen.getByTestId("prometeo-documents-btn"));
  await waitFor(() => expect(screen.getByText("The file “run.exe” does not use an allowed format.")).toBeTruthy());
  expect(uploadPrometeoAttachment).not.toHaveBeenCalled();
  expect(screen.queryByTestId("prometeo-attachment-chip")).toBeNull();
});

it("agranda los chips de seguimiento en modo obra", async () => {
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockResolvedValue({
    threadId: "thr-1",
    agentId: "prometeo",
    response: "Hay un riesgo de retraso.",
    mode: "runtime",
    timestamp: "2026-12-21T00:00:00.000Z",
  });
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.press(screen.getByTestId("prometeo-field-mode-toggle"));
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "estado");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByTestId("prometeo-follow-up-chips")).toBeTruthy());
  expect(screen.getByLabelText("What risks are there now?")).toHaveStyle({ minHeight: 48, minWidth: 48 });

});
it("no pisa una conversación nueva si el usuario envía antes de terminar la auto-restauración y oculta IDs internos en el historial", async () => {
  let resolveList!: (value: { conversations: Array<{ id: string; title: string; projectId: string | null; createdAt: string; updatedAt: string }> }) => void;
  (listPrometeoConversations as jest.Mock).mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve; }));
  (getPrometeoConversation as jest.Mock).mockResolvedValue({
    conversation: {
      id: "thr-old",
      title: "Vieja",
      projectId: "proj_demo_001",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      messages: [{ id: "m-old", role: "assistant", content: "Mensaje viejo", at: 1 }],
    },
  });

  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);

  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "mensaje nuevo");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByText("Primera respuesta")).toBeTruthy());

  resolveList({
    conversations: [{
      id: "thr-old",
      title: "Vieja",
      projectId: "proj_demo_001",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
    }],
  });

  await waitFor(() => expect(screen.getByText("Primera respuesta")).toBeTruthy());
  expect(screen.queryByText("Mensaje viejo")).toBeNull();

  // Abrir historial y comprobar que no muestra el ID interno proj_demo_001
  (listPrometeoConversations as jest.Mock).mockResolvedValueOnce({
    conversations: [{
      id: "thr-old",
      title: "Vieja",
      projectId: "proj_demo_001",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
    }],
  });
  await fireEvent.press(screen.getByText("View history"));
  await waitFor(() => expect(screen.getByText("Vieja")).toBeTruthy());
  expect(screen.queryByText(/proj_demo_001/)).toBeNull();
});

it("aborta y descarta la respuesta en vuelo si el usuario inicia una conversación nueva", async () => {
  let resolveSlow!: (value: { threadId: string; agentId: string; response: string; mode: string; timestamp: string }) => void;
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockImplementationOnce((_req: unknown, signal?: AbortSignal) => new Promise((resolve) => {
    resolveSlow = resolve;
    signal?.addEventListener("abort", () => {
      // Simula un servidor que aún así resuelve tarde o aborta
    });
  }));

  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "pregunta lenta");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByLabelText("Stop the reply")).toBeTruthy());

  // El usuario inicia una nueva conversación mientras sigue pensando
  await fireEvent.press(screen.getByText("New conversation"));
  await waitFor(() => expect(screen.queryByText("pregunta lenta")).toBeNull());

  // La respuesta tardía de la conversación anterior no debe contaminar la nueva
  resolveSlow({ threadId: "thr-stale", agentId: "prometeo", response: "Respuesta tardía contaminada", mode: "runtime", timestamp: "2026-12-21T00:00:00.000Z" });
  await waitFor(() => expect(screen.getByLabelText("Send message")).toBeTruthy());
  expect(screen.queryByText("Respuesta tardía contaminada")).toBeNull();
});

it("pinta una tarjeta de trabajo, abre el trabajo y agranda el botón en modo obra", async () => {
  (fetchPrometeoOperationalContext as jest.Mock).mockResolvedValue({
    jobs: { recent: [{ id: "job_north_house", title: "North house", status: "active" }] },
  });
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockResolvedValue({
    threadId: "thr-1",
    agentId: "prometeo",
    response: "## Job priority\n\n1. **North house** — active\n",
    mode: "runtime",
    timestamp: "2026-12-21T00:00:00.000Z",
  });
  const navigate = jest.fn();
  const navigation = { setParams: jest.fn(), getParent: () => ({ navigate }) } as unknown as Parameters<typeof PrometeoScreen>[0]["navigation"];
  await render(<PrometeoScreen navigation={navigation} route={mockRoute} />);
  await fireEvent.press(screen.getByTestId("prometeo-field-mode-toggle"));
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "estado");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByTestId("prometeo-job-cards")).toBeTruthy());
  expect(screen.getAllByText("North house").length).toBeGreaterThan(0);
  expect(screen.getByLabelText("Open job")).toHaveStyle({ minHeight: 48, minWidth: 48 });
  await fireEvent.press(screen.getByLabelText("Open job"));
  expect(navigate).toHaveBeenCalledWith("Jobs", { screen: "JobDetail", params: { jobId: "job_north_house" } });
  expect(Alert.alert).not.toHaveBeenCalled();
});

it("la aprobación de un hito pide confirmación antes de llamar al registro", async () => {
  (invokePrometeoTool as jest.Mock).mockResolvedValue({ status: "succeeded" });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockResolvedValue({
    threadId: "thr-1",
    agentId: "prometeo",
    response: "## Milestone schedule\n\nWork: North house.\n\n| Milestone | Start |\n| --- | --- |\n| Mobilization | Mar 16 |\n\nMilestone ms_8841\n",
    mode: "runtime",
    timestamp: "2026-12-21T00:00:00.000Z",
  });
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "cronograma");
  await fireEvent.press(screen.getByLabelText("Send message"));
  await waitFor(() => expect(screen.getByLabelText("Approve milestone")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("Approve milestone"));
  expect(invokePrometeoTool).not.toHaveBeenCalled();
  const buttons = alert.mock.calls.at(-1)?.[2] as Array<{ text?: string; onPress?: () => void }> | undefined;
  buttons?.find((button) => button.text === "Confirm")?.onPress?.();
  expect(invokePrometeoTool).toHaveBeenCalledWith(expect.objectContaining({
    namespace: "milestones",
    name: "approve",
    input: expect.objectContaining({ milestoneId: "ms_8841" }),
  }));
  alert.mockRestore();
});

it("muestra alerta de error si falla una acción confirmada desde una tarjeta de obra", async () => {
  (chatWithPrometeo as jest.Mock).mockReset();
  (chatWithPrometeo as jest.Mock).mockResolvedValue({
    threadId: "thr-card-err",
    agentId: "prometeo",
    response: "## Cronograma de hitos\n| Hito | Fecha | % |\n| --- | --- | --- |\n| Demolición | 2026-12-28 | 40% |",
    mode: "runtime",
    timestamp: "2026-12-21T00:00:00.000Z",
    proposedActions: [{
      id: "act-approve-1",
      namespace: "milestones",
      tool: "approve_milestone",
      label: "Approve milestone",
      requiresApproval: true,
      input: { milestoneId: "ms-101" },
    }],
  });
  (invokePrometeoTool as jest.Mock).mockRejectedValueOnce(new Error("Sin permisos para aprobar"));
  const alertSpy = jest.spyOn(Alert, "alert").mockImplementation((_title, _msg, buttons) => {
    const confirm = buttons?.find((button) => button.style !== "cancel");
    confirm?.onPress?.();
  });

  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.changeText(screen.getByLabelText("Message for Prometeo"), "ver hitos");
  await fireEvent.press(screen.getByLabelText("Send message"));

  const approveBtn = await screen.findByTestId("prometeo-job-card-approve_milestone");
  await fireEvent.press(approveBtn);

  await waitFor(() => expect(alertSpy).toHaveBeenCalledWith("Approve milestone", "Sin permisos para aprobar"));
  alertSpy.mockRestore();
});
