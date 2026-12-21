import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { chatWithPrometeo, fetchPrometeoOperationalContext, listPrometeoConversations, listPrometeoMemories } from "../../api/prometeo";
import { fetchProfile } from "../../api/profile";
import PrometeoScreen from "./PrometeoScreen";

const speechHandlers: Record<string, (event?: { results?: Array<{ transcript?: string }> }) => void> = {};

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
jest.mock("expo-speech-recognition", () => ({
  ExpoSpeechRecognitionModule: {
    requestPermissionsAsync: async () => ({ granted: true }),
    start: () => {
      speechHandlers.result?.({ results: [{ transcript: "foto del plano" }] });
      speechHandlers.end?.();
    },
    stop: () => {},
    abort: () => {},
  },
  useSpeechRecognitionEvent: (event: string, handler: (payload?: { results?: Array<{ transcript?: string }> }) => void) => {
    speechHandlers[event] = handler;
  },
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
});

it("el dictado llena el campo y no envía, también con modo obra", async () => {
  await render(<PrometeoScreen navigation={mockNavigation} route={mockRoute} />);
  await fireEvent.press(await screen.findByTestId("prometeo-field-mode-toggle"));
  await fireEvent.press(screen.getByTestId("prometeo-mic-btn"));
  await waitFor(() => expect(screen.getByLabelText("Message for Prometeo").props.value).toBe("foto del plano"));
  expect(chatWithPrometeo).not.toHaveBeenCalled();
});
