import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { chatWithPrometeo, fetchPrometeoOperationalContext, getPrometeoConversation,
  listPrometeoConversations, listPrometeoMemories } from "../../api/prometeo";
import { fetchProfile } from "../../api/profile";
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

beforeEach(() => {
  jest.clearAllMocks();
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
  expect(screen.getByText("Copy as…")).toBeTruthy();
  expect(screen.getByLabelText("Helpful")).toBeTruthy();

  expect(chatWithPrometeo).toHaveBeenNthCalledWith(1, expect.objectContaining({
    message: "hola",
    agentId: "prometeo",
  }));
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
  }));
  expect(screen.getByText("Segunda respuesta")).toBeTruthy();
  expect(screen.getAllByLabelText("Helpful")).toHaveLength(2);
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
