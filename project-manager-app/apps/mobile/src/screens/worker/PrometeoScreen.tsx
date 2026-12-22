import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from "react-native";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import {
  PROMETEO_DOCUMENT_PICKER_TYPES,
  formatPrometeoAttachmentChip,
  getPrometeoAttachmentValidationError,
  inferPrometeoAttachmentMime,
} from "@semse/shared/prometeo-attachments";
import { applyDictationTranscript, dictationCopy, dictationLocale } from "@semse/shared/prometeo-dictation";
import { formatSessionRecap } from "@semse/shared/prometeo-session-recap";
import { messageNeedsProjectPicker, pickerJobs, type ChatJobOption } from "@semse/shared/prometeo-project-picker";
import { continuePrompt, prometeoReplyWasCutOff } from "@semse/shared/prometeo-html";
import { prometeoJobIdFromHref, shouldFollowTranscript } from "@semse/shared/prometeo-message";
import { buildPrometeoChatHistory } from "@semse/shared/prometeo-chat-history";
import { isAbortError, precedingUserIndex, storedTurnsFromThread } from "@semse/shared/prometeo-thread-edit";
import { buildPrometeoPdf, prometeoDeviceTimeZone, prometeoPdfFilename, type PrometeoPdfInput } from "@semse/shared/prometeo-pdf";
import { groundingMarks } from "@semse/shared/prometeo-grounding";
import { preferenceChangeFromMessage, preferenceSummary, type AssistantPreferencePatch } from "@semse/shared/prometeo-preferences";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { fillFollowUpTemplate, followUpSuggestionsFromReply, suggestionsFromContext, type FollowUpSuggestion } from "@semse/shared/prometeo-suggestions";
import { detectPrometeoJobCards, jobCardHidesInlineAction, type PrometeoJobCardAction } from "@semse/shared/prometeo-job-cards";
import type { PrometeoAttachment } from "@semse/schemas";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  approvePrometeoToolInvocation,
  chatWithPrometeo,
  deletePrometeoConversation,
  deletePrometeoMemory,
  fetchPrometeoOperationalContext,
  getPrometeoConversation,
  invokePrometeoTool,
  listPrometeoConversations,
  listPrometeoMemories,
  renamePrometeoConversation,
  submitPrometeoFeedback,
  uploadPrometeoAttachment,
  type PrometeoChatAction,
  type PrometeoChatBlock,
  type PrometeoChatExecution,
  type PrometeoConversationSummary,
  type PrometeoMemory,
} from "../../api/prometeo";
import { fetchProfile, updateAssistantPreferences } from "../../api/profile";
import { prometeoDeviceLang, prometeoT } from "../../i18n/prometeo-catalog";
import { PrometeoCopyAsMenu } from "../../prometeo/PrometeoCopyAsMenu";
import { PrometeoReplyView } from "../../prometeo/PrometeoReplyView";
import { PrometeoJobCards } from "../../prometeo/PrometeoJobCards";
import {
  FIELD_CAMERA_MIN,
  FIELD_TOUCH_MIN,
  applyFieldModeTheme,
  fieldModeTextMetrics,
  loadFieldModePreference,
  saveFieldModePreference,
} from "../../prometeo/field-mode";
import { useTheme } from "../../theme/theme";
import type { WorkerMoreStackParamList } from "../../navigation/types";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  at?: number;
  truncated?: boolean;
  prompt?: string;
  proposedActions?: PrometeoChatAction[];
  blocks?: PrometeoChatBlock[];
  executionResults?: PrometeoChatExecution[];
  feedback?: "up" | "down";
  stopped?: boolean;
  retryText?: string;
  previousText?: string;
  showingPrevious?: boolean;
};
type PendingAttachment = PrometeoAttachment & { localId: string };
type Props = NativeStackScreenProps<WorkerMoreStackParamList, "Prometeo">;

export default function PrometeoScreen({ navigation, route }: Props) {
  const baseTheme = useTheme();
  const scheme = useColorScheme() === "light" ? "light" : "dark";
  const [fieldMode, setFieldMode] = useState(false);
  const theme = applyFieldModeTheme(baseTheme, fieldMode, scheme);
  const styles = buildStyles(theme, fieldMode);
  const lang = prometeoDeviceLang();
  const t = (key: Parameters<typeof prometeoT>[1]) => prometeoT(lang, key);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [memories, setMemories] = useState<PrometeoMemory[] | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryLoadError, setMemoryLoadError] = useState(false);
  const [memoryDeleting, setMemoryDeleting] = useState(false);
  const [memoryStatus, setMemoryStatus] = useState<"deleted" | "deleteError" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadError, setHistoryLoadError] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyStatus, setHistoryStatus] = useState<"deleted" | "renamed" | "error" | null>(null);
  const [conversations, setConversations] = useState<PrometeoConversationSummary[] | null>(null);
  const [renameDraft, setRenameDraft] = useState<{ id: string; title: string } | null>(null);
  const restoredHistory = useRef(false);
  const userTouchedConversation = useRef(false);
  const recapVersion = useRef(0);
  const [chips, setChips] = useState<string[]>(() => suggestionsFromContext({}, lang));
  const [suggestionCounts, setSuggestionCounts] = useState<{ pendingEvidence?: number; waitingJobs?: number; openDisputes?: number; pendingMilestones?: number }>({});
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectChoices, setProjectChoices] = useState<ChatJobOption[]>([]);
  const [jobOptions, setJobOptions] = useState<ChatJobOption[]>([]);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [sessionRecap, setSessionRecap] = useState<string | null>(null);
  const [pendingPreference, setPendingPreference] = useState<AssistantPreferencePatch | null>(null);
  const [preferenceNotice, setPreferenceNotice] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [accountName, setAccountName] = useState<string | undefined>(undefined);
  const [dictationNotice, setDictationNotice] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachBusy, setAttachBusy] = useState(false);
  const [feedbackDraft, setFeedbackDraft] = useState<Record<string, { open: boolean; note: string }>>({});
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stoppedByUser = useRef(false);
  const turnsRef = useRef<ChatTurn[]>([]);
  const dictationBase = useRef("");
  const scrollRef = useRef<ScrollView>(null);
  const followTranscript = useRef(true);
  const dictation = dictationCopy(lang);

  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript ?? "";
    if (!transcript) return;
    setMessage(applyDictationTranscript(dictationBase.current, transcript));
  });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("error", () => { setListening(false); setDictationNotice(dictation.unavailable); });

  const sharePdf = async (input: PrometeoPdfInput) => {
    const jobName = jobOptions.find((item) => item.id === activeProjectId)?.title;
    const exportedAt = new Date();
    const timeZone = prometeoDeviceTimeZone();
    const file = new File(Paths.cache, prometeoPdfFilename({ exportedAt, timeZone, jobName }));
    if (file.exists) file.delete();
    file.create();
    file.write(buildPrometeoPdf({ language: lang, exportedAt, timeZone, userName: accountName, jobName, ...input }));
    await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
  };

  const toggleDictation = async () => {
    if (listening) { ExpoSpeechRecognitionModule.stop(); setListening(false); return; }
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) { setDictationNotice(dictation.unavailable); return; }
      dictationBase.current = message;
      setDictationNotice(dictation.listening);
      setListening(true);
      ExpoSpeechRecognitionModule.start({ lang: dictationLocale(lang), interimResults: true, continuous: false });
    } catch { setListening(false); setDictationNotice(dictation.unavailable); }
  };

  useEffect(() => {
    fetchProfile()
      .then((profile) => setAccountName(profile.displayName?.trim() || undefined))
      .catch(() => setAccountName(undefined));
  }, []);
  useEffect(() => {
    void loadFieldModePreference().then(setFieldMode);
  }, []);
  const toggleFieldMode = () => {
    setFieldMode((current) => {
      const next = !current;
      void saveFieldModePreference(next);
      return next;
    });
  };
  useEffect(() => {
    fetchPrometeoOperationalContext()
      .then((ctx) => {
        const counts = {
          pendingEvidence: ctx.evidences?.pendingReview,
          waitingJobs: ctx.jobs?.waitingProposals,
          openDisputes: ctx.disputes?.open,
          pendingMilestones: ctx.milestones?.pendingApproval,
        };
        setSuggestionCounts(counts);
        setChips(suggestionsFromContext(counts, lang));
        setJobOptions(pickerJobs({ portfolio: ctx.jobs?.portfolio, recent: ctx.jobs?.recent }));
      })
      .catch(() => setChips(suggestionsFromContext({}, lang)));
  }, [lang]);
  useEffect(() => {
    const version = ++recapVersion.current;
    listPrometeoMemories()
      .then((data) => {
        if (recapVersion.current === version) setSessionRecap(formatSessionRecap(data.memories ?? [], lang));
      })
      .catch(() => {
        if (recapVersion.current === version) setSessionRecap(null);
      });
    return () => { recapVersion.current++; };
  }, [lang]);
  useEffect(() => {
    if (restoredHistory.current) return;
    restoredHistory.current = true;
    void listPrometeoConversations()
      .then(async (data) => {
        if (userTouchedConversation.current) return;
        const latest = data.conversations?.[0];
        if (!latest) return;
        const detail = await getPrometeoConversation(latest.id);
        if (userTouchedConversation.current) return;
        setThreadId(detail.conversation.id);
        if (detail.conversation.projectId) setActiveProjectId(detail.conversation.projectId);
        setTurns(detail.conversation.messages.map((item) => ({
          id: item.id,
          role: item.role,
          text: item.content,
          at: item.at,
        })));
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const prompt = route.params?.prompt;
    if (!prompt) return;
    setMessage(prompt);
    navigation.setParams({ prompt: undefined });
  }, [navigation, route.params?.prompt]);

  const reloadMemories = async () => {
    setMemoryOpen(true);
    setMemoryLoading(true);
    setMemoryLoadError(false);
    try {
      setMemories((await listPrometeoMemories()).memories ?? []);
    } catch {
      setMemoryLoadError(true);
    } finally {
      setMemoryLoading(false);
    }
  };
  const removeMemory = async (id: string) => {
    setMemoryDeleting(true);
    setMemoryStatus(null);
    try {
      const result = await deletePrometeoMemory(id);
      if (!result.deleted) throw new Error("Memory not deleted");
      recapVersion.current++;
      setSessionRecap(null);
      setMemories((current) => current?.filter((item) => item.id !== id) ?? null);
      setMemoryStatus("deleted");
      await reloadMemories();
    } catch {
      setMemoryStatus("deleteError");
    } finally {
      setMemoryDeleting(false);
    }
  };

  const reloadHistory = async (query = historyQuery) => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryLoadError(false);
    try {
      setConversations((await listPrometeoConversations(query)).conversations ?? []);
    } catch {
      setHistoryLoadError(true);
    } finally {
      setHistoryLoading(false);
    }
  };
  const startNewConversation = () => {
    userTouchedConversation.current = true;
    const active = abortRef.current;
    abortRef.current = null;
    active?.abort();
    setLoading(false);
    setTurns([]);
    setThreadId(undefined);
    setMessage("");
    setAttachments([]);
    setError(null);
    setRenameDraft(null);
  };
  const openConversation = async (id: string) => {
    userTouchedConversation.current = true;
    const active = abortRef.current;
    abortRef.current = null;
    active?.abort();
    setLoading(false);
    setHistoryBusy(true);
    setHistoryStatus(null);
    try {
      const detail = await getPrometeoConversation(id);
      setThreadId(detail.conversation.id);
      if (detail.conversation.projectId) setActiveProjectId(detail.conversation.projectId);
      setTurns(detail.conversation.messages.map((item) => ({
        id: item.id,
        role: item.role,
        text: item.content,
        at: item.at,
      })));
      setHistoryOpen(false);
    } catch {
      setHistoryStatus("error");
    } finally {
      setHistoryBusy(false);
    }
  };
  const confirmDeleteConversation = (id: string) => {
    Alert.alert(t("prometeo.history.delete"), t("prometeo.history.deleteConfirm"), [
      { text: t("prometeo.history.cancel"), style: "cancel" },
      {
        text: t("prometeo.history.delete"),
        style: "destructive",
        onPress: () => { void removeConversation(id); },
      },
    ]);
  };
  const removeConversation = async (id: string) => {
    setHistoryBusy(true);
    setHistoryStatus(null);
    try {
      const result = await deletePrometeoConversation(id);
      if (!result.deleted) throw new Error("Conversation not deleted");
      if (threadId === id) startNewConversation();
      setHistoryStatus("deleted");
      await reloadHistory(historyQuery);
    } catch {
      setHistoryStatus("error");
    } finally {
      setHistoryBusy(false);
    }
  };
  const saveRename = async () => {
    const trimmed = renameDraft?.title.trim();
    if (!renameDraft || !trimmed) return;
    setHistoryBusy(true);
    setHistoryStatus(null);
    try {
      await renamePrometeoConversation(renameDraft.id, trimmed);
      setRenameDraft(null);
      setHistoryStatus("renamed");
      await reloadHistory(historyQuery);
    } catch {
      setHistoryStatus("error");
    } finally {
      setHistoryBusy(false);
    }
  };

  const sendText = async (
    trimmed: string,
    projectId = activeProjectId,
    outgoing = attachments,
    opts: { reuseUser?: boolean; historyTurns?: ChatTurn[]; replaceStored?: boolean; previousText?: string } = {},
  ) => {
    if ((!trimmed && outgoing.length === 0) || loading) return;
    userTouchedConversation.current = true;
    if (trimmed && preferenceChangeFromMessage(trimmed) && !opts.reuseUser) {
      setPendingPreference(preferenceChangeFromMessage(trimmed));
      setPreferenceNotice(null);
      setMessage("");
      return;
    }
    if (trimmed && messageNeedsProjectPicker(trimmed, projectId) && !opts.reuseUser) {
      if (jobOptions.length > 0) { setProjectChoices(jobOptions); return; }
    }
    followTranscript.current = true;
    setLoading(true); setError(null);
    stoppedByUser.current = false;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const historyTurns = opts.historyTurns ?? turnsRef.current;
    const promptTurns = opts.reuseUser
      ? historyTurns.filter((turn, index, list) => !(index === list.length - 1 && turn.role === "user"))
      : historyTurns;
    const history = buildPrometeoChatHistory(promptTurns.map((turn) => ({ role: turn.role, content: turn.text })));
    const sentAt = Date.now();
    const userText = trimmed || outgoing.map((item) => item.name).filter(Boolean).join(", ");
    setTurns((current) => {
      const base = (opts.historyTurns ?? current).map((turn) => turn.role === "user" ? { ...turn, stopped: false, retryText: undefined } : turn);
      return opts.reuseUser ? base : [...base, { id: `u-${sentAt}`, role: "user", text: userText, at: sentAt, prompt: trimmed }];
    });
    try {
      const data = await chatWithPrometeo({
        message: trimmed || undefined,
        agentId: "prometeo",
        projectId: projectId ?? undefined,
        threadId,
        history: history.length > 0 ? history : undefined,
        attachments: outgoing.map(({ localId: _localId, ...attachment }) => attachment),
        replaceStoredHistory: opts.replaceStored === true ? true : undefined,
        replaceStoredMessages: opts.replaceStored ? storedTurnsFromThread(promptTurns.map((turn) => ({
          id: turn.id,
          role: turn.role,
          content: turn.text,
          stopped: turn.stopped,
        }))) : undefined,
      }, controller.signal);
      if (abortRef.current !== controller) return;
      if (data.threadId) setThreadId(data.threadId);
      const truncated = data.truncated === true || prometeoReplyWasCutOff(data.response);
      setTurns((current) => [
        ...current,
        { id: `a-${sentAt}`, role: "assistant", text: data.response, at: sentAt, truncated, prompt: trimmed, proposedActions: data.proposedActions, blocks: data.blocks, executionResults: data.executionResults, previousText: opts.previousText },
      ]);
      setMessage("");
      setAttachments([]);
      setProjectChoices([]);
    } catch (cause) {
      if (abortRef.current !== controller) return;
      if (stoppedByUser.current || (isAbortError(cause) && stoppedByUser.current)) {
        setTurns((current) => current.map((turn, index, list) => (
          index === list.length - 1 && turn.role === "user" ? { ...turn, stopped: true, retryText: trimmed } : turn
        )));
      } else if (!isAbortError(cause)) {
        setError(cause instanceof Error ? cause.message : t("prometeo.error"));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  };

  const stopGeneration = () => {
    stoppedByUser.current = true;
    abortRef.current?.abort();
  };

  const retryStopped = (turn: ChatTurn) => {
    void sendText(turn.retryText ?? turn.text, activeProjectId, [], { reuseUser: true, historyTurns: turnsRef.current, replaceStored: true });
  };

  const beginEdit = (turn: ChatTurn) => {
    if (loading) return;
    setEditing({ id: turn.id, draft: turn.text });
  };

  const submitEdit = () => {
    if (!editing) return;
    const draft = editing.draft.trim();
    if (!draft) return;
    const index = turns.findIndex((turn) => turn.id === editing.id);
    if (index < 0) return;
    const later = turns.length > index + 1;
    const apply = () => {
      const prefix = turns.slice(0, index);
      setTurns(prefix);
      turnsRef.current = prefix;
      setEditing(null);
      void sendText(draft, activeProjectId, [], { historyTurns: prefix, replaceStored: true });
    };
    if (!later) { apply(); return; }
    Alert.alert(t("prometeo.edit"), t("prometeo.editConfirm"), [
      { text: t("prometeo.history.cancel"), style: "cancel" },
      { text: t("prometeo.editSave"), onPress: apply },
    ]);
  };

  const regenerateAt = (index: number) => {
    const userIndex = precedingUserIndex(turns.map((turn) => ({ role: turn.role, content: turn.text })), index);
    if (userIndex < 0) return;
    const later = turns.length > index + 1;
    const apply = () => {
      const user = turns[userIndex];
      if (!user) return;
      const prefix = turns.slice(0, userIndex + 1);
      setTurns(prefix);
      turnsRef.current = prefix;
      void sendText(user.prompt ?? user.text, activeProjectId, [], {
        reuseUser: true,
        historyTurns: prefix,
        replaceStored: true,
        previousText: turns[index]?.text,
      });
    };
    if (!later) { apply(); return; }
    Alert.alert(t("prometeo.continuation.regenerate"), t("prometeo.editConfirm"), [
      { text: t("prometeo.history.cancel"), style: "cancel" },
      { text: t("prometeo.continuation.regenerate"), onPress: apply },
    ]);
  };

  const chooseProject = (job: ChatJobOption) => {
    setActiveProjectId(job.id);
    setProjectChoices([]);
    const pending = message.trim();
    if (pending) void sendText(pending, job.id);
  };

  const rate = async (turn: ChatTurn, rating: "up" | "down", comment: string) => {
    await submitPrometeoFeedback({ rating, prompt: turn.prompt ?? "", response: turn.text, comment, model: undefined });
    setTurns((current) => current.map((item) => item.id === turn.id ? { ...item, feedback: rating } : item));
    setFeedbackDraft((current) => ({ ...current, [turn.id]: { open: false, note: "" } }));
  };

  const shareCopy = (value: string) => { if (value.trim()) void Share.share({ message: value }); };
  const openHref = (href: string) => {
    const jobId = prometeoJobIdFromHref(href);
    if (jobId) {
      navigation.getParent()?.navigate("Jobs", { screen: "JobDetail", params: { jobId } });
      return;
    }
    if (/^https?:\/\//i.test(href)) void Linking.openURL(href);
  };

  const currentCandidates = () => attachments.map((item) => ({
    name: item.name ?? "",
    type: item.mimeType ?? "",
    size: item.sizeBytes ?? 0,
  }));

  const localFileSize = async (uri: string, reported?: number | null) => {
    if (typeof reported === "number" && reported > 0) return reported;
    try {
      const blob = await (await fetch(uri)).blob();
      return blob.size;
    } catch {
      return 0;
    }
  };

  const addUploaded = async (input: {
    uri: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    source: "camera" | "gallery" | "upload";
  }) => {
    const uploaded = await uploadPrometeoAttachment(input);
    setAttachments((current) => [...current, { ...uploaded, localId: `${Date.now()}-${current.length}` }]);
  };

  const attachFrom = async (source: "camera" | "gallery") => {
    if (attachments.length >= 6) { setError(t("prometeo.attach.limit")); return; }
    try {
      const permission = source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setError(t("prometeo.attach.denied")); return; }
      const result = source === "camera"
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
      if (result.canceled || result.assets.length === 0) return;
      const asset = result.assets[0]!;
      const name = asset.fileName ?? `prometeo-${Date.now()}.jpg`;
      const mimeType = inferPrometeoAttachmentMime(name, asset.mimeType ?? "image/jpeg");
      const sizeBytes = await localFileSize(asset.uri, asset.fileSize);
      const validationError = getPrometeoAttachmentValidationError([
        ...currentCandidates(),
        { name, type: mimeType, size: sizeBytes },
      ], lang);
      if (validationError) { setError(validationError); return; }
      setAttachBusy(true);
      await addUploaded({ uri: asset.uri, name, mimeType, sizeBytes, source });
    } catch {
      setError(t("prometeo.attach.failed"));
    } finally {
      setAttachBusy(false);
    }
  };

  const attachDocuments = async () => {
    if (attachments.length >= 6) { setError(t("prometeo.attach.limit")); return; }
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [...PROMETEO_DOCUMENT_PICKER_TYPES],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const picked = [];
      for (const asset of result.assets) {
        const name = asset.name?.trim() || `prometeo-${Date.now()}`;
        const mimeType = inferPrometeoAttachmentMime(name, asset.mimeType);
        const sizeBytes = await localFileSize(asset.uri, asset.size);
        picked.push({ uri: asset.uri, name, mimeType, sizeBytes });
      }
      const validationError = getPrometeoAttachmentValidationError([
        ...currentCandidates(),
        ...picked.map((item) => ({ name: item.name, type: item.mimeType, size: item.sizeBytes })),
      ], lang);
      if (validationError) { setError(validationError); return; }
      setAttachBusy(true);
      for (const item of picked) {
        await addUploaded({ ...item, source: "upload" });
      }
    } catch {
      setError(t("prometeo.attach.failed"));
    } finally {
      setAttachBusy(false);
    }
  };

  useEffect(() => {
    if (!followTranscript.current) return;
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [turns, loading]);

  turnsRef.current = turns;
  const canSend = (message.trim().length > 0 || attachments.length > 0) && !loading && !attachBusy;
  const lastAssistantTurn = [...turns].reverse().find((turn) => turn.role === "assistant");
  const followUps: FollowUpSuggestion[] = lastAssistantTurn && !loading && !error
    ? followUpSuggestionsFromReply({
      reply: lastAssistantTurn.text,
      jobTitle: jobOptions.find((job) => job.id === activeProjectId)?.title,
      counts: suggestionCounts,
      completed: true,
    })
    : [];
  const applyFollowUp = (prompt: string) => setMessage(prompt);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={88}>
      <ScrollView
        ref={scrollRef}
        testID="prometeo-transcript"
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          followTranscript.current = shouldFollowTranscript(contentSize.height - contentOffset.y - layoutMeasurement.height);
        }}
        scrollEventThrottle={32}
        contentContainerStyle={styles.transcript}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <Text style={styles.title}>{t("prometeo.title")}</Text>
          <Text style={styles.subtitle}>{t("prometeo.subtitle")}</Text>
          <Pressable
            testID="prometeo-field-mode-toggle"
            accessibilityRole="switch"
            accessibilityLabel={t("prometeo.fieldMode.toggle")}
            accessibilityHint={t("prometeo.fieldMode.hint")}
            accessibilityState={{ checked: fieldMode }}
            onPress={toggleFieldMode}
            style={[styles.fieldToggle, fieldMode && styles.fieldToggleOn]}
          >
            <Text style={[styles.fieldToggleText, fieldMode && styles.fieldToggleTextOn]}>
              {fieldMode ? t("prometeo.fieldMode.on") : t("prometeo.fieldMode.toggle")}
            </Text>
          </Pressable>
          <Text style={styles.subtitle}>{t("prometeo.fieldMode.hint")}</Text>
        </View>
        {turns.length === 0 && !loading ? (
          <View style={styles.chips}>
            {chips.map((chip) => (
              <Pressable key={chip} accessibilityRole="button" onPress={() => void sendText(chip)} style={[styles.chip, styles.touch]}>
                <Text style={styles.chipText}>{chip}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {sessionRecap ? (
          <View style={styles.hero}>
            <Text style={styles.body}>{sessionRecap}</Text>
            <Pressable accessibilityRole="button" onPress={() => { void sendText(sessionRecap); setSessionRecap(null); }} style={styles.touch}>
              <Text style={styles.link}>{t("prometeo.recap.continue")}</Text>
            </Pressable>
          </View>
        ) : null}
        {pendingPreference ? (
          <View style={styles.hero}>
            <Text style={styles.body}>{t("prometeo.preference.confirm")} {preferenceSummary(pendingPreference, lang)}</Text>
            <Pressable accessibilityRole="button" onPress={() => { void updateAssistantPreferences(pendingPreference).then(() => { setPreferenceNotice(t("prometeo.preference.saved")); setPendingPreference(null); }).catch(() => setPreferenceNotice(t("prometeo.preference.error"))); }} style={styles.touch}>
              <Text style={styles.link}>{t("prometeo.preference.apply")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setPendingPreference(null)} style={styles.touch}>
              <Text style={styles.link}>{t("prometeo.preference.cancel")}</Text>
            </Pressable>
          </View>
        ) : null}
        {preferenceNotice ? <Text style={styles.notice}>{preferenceNotice}</Text> : null}
        {activeProjectId ? <Text style={styles.notice}>{jobOptions.find((job) => job.id === activeProjectId)?.title ?? activeProjectId}</Text> : null}
        {projectChoices.length > 0 ? (
          <View style={styles.hero}>
            <Text style={styles.body}>{t("prometeo.picker.title")}</Text>
            <Text style={styles.subtitle}>{t("prometeo.picker.hint")}</Text>
            {projectChoices.map((job) => (
              <Pressable key={job.id} accessibilityRole="button" accessibilityLabel={job.title} onPress={() => chooseProject(job)} style={[styles.chip, styles.touch]}>
                <Text style={styles.chipText}>{job.title}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.hero}>
          <Text style={styles.sectionLabel}>{t("prometeo.memory.title")}</Text>
          <Text style={styles.subtitle}>{t("prometeo.memory.privacy")}</Text>
          <Pressable accessibilityRole="button" disabled={memoryLoading || memoryDeleting} onPress={() => memoryOpen ? setMemoryOpen(false) : void reloadMemories()} style={styles.touch}>
            <Text style={styles.link}>{memoryOpen ? t("prometeo.memory.hide") : t("prometeo.memory.show")}</Text>
          </Pressable>
          {memoryOpen && memoryLoading ? <ActivityIndicator /> : null}
          {memoryOpen && memoryLoadError ? <Text accessibilityRole="alert" style={styles.error}>{t("prometeo.memory.loadError")}</Text> : null}
          {memoryOpen && memoryStatus ? <Text accessibilityLiveRegion="polite" style={memoryStatus === "deleteError" ? styles.error : styles.subtitle}>{memoryStatus === "deleted" ? t("prometeo.memory.deleted") : t("prometeo.memory.deleteError")}</Text> : null}
          {memoryOpen && !memoryLoading && !memoryLoadError && memories?.length === 0 ? <Text style={styles.subtitle}>{t("prometeo.memory.empty")}</Text> : null}
          {memoryOpen ? memories?.map((memory) => (
            <View key={memory.id} style={styles.memoryRow}>
              <Text style={styles.body}>{memory.text}</Text>
              <Pressable accessibilityRole="button" disabled={memoryLoading || memoryDeleting} onPress={() => void removeMemory(memory.id)} style={styles.touch}>
                <Text style={styles.link}>{t("prometeo.memory.delete")}</Text>
              </Pressable>
            </View>
          )) : null}
        </View>
        <View style={styles.hero}>
          <Text style={styles.sectionLabel}>{t("prometeo.history.title")}</Text>
          <Text style={styles.subtitle}>{t("prometeo.history.hint")}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={historyOpen ? t("prometeo.history.hide") : t("prometeo.history.show")} disabled={historyLoading || historyBusy} onPress={() => historyOpen ? setHistoryOpen(false) : void reloadHistory()} style={styles.touch}>
            <Text style={styles.link}>{historyOpen ? t("prometeo.history.hide") : t("prometeo.history.show")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={startNewConversation} style={styles.touch}>
            <Text style={styles.link}>{t("prometeo.history.new")}</Text>
          </Pressable>
          {historyOpen ? (
            <>
              <TextInput
                accessibilityLabel={t("prometeo.history.search")}
                value={historyQuery}
                onChangeText={setHistoryQuery}
                placeholder={t("prometeo.history.search")}
                placeholderTextColor={theme.colors.muted}
                style={styles.comment}
              />
              <Pressable accessibilityRole="button" disabled={historyLoading || historyBusy} onPress={() => void reloadHistory(historyQuery)} style={styles.touch}>
                <Text style={styles.link}>{t("prometeo.history.searchAction")}</Text>
              </Pressable>
              {historyLoading ? <ActivityIndicator /> : null}
              {historyLoadError ? <Text accessibilityRole="alert" style={styles.error}>{t("prometeo.history.loadError")}</Text> : null}
              {historyStatus ? <Text accessibilityLiveRegion="polite" style={historyStatus === "error" ? styles.error : styles.subtitle}>{historyStatus === "deleted" ? t("prometeo.history.deleted") : historyStatus === "renamed" ? t("prometeo.history.renamed") : t("prometeo.history.error")}</Text> : null}
              {!historyLoading && !historyLoadError && conversations?.length === 0 ? <Text style={styles.subtitle}>{t("prometeo.history.empty")}</Text> : null}
              {conversations?.map((conversation) => (
                <View key={conversation.id} style={styles.memoryRow} testID="prometeo-history-item">
                  <Pressable accessibilityRole="button" disabled={historyBusy} onPress={() => void openConversation(conversation.id)} style={styles.historyItem}>
                    <Text style={styles.body}>{conversation.title}</Text>
                  </Pressable>
                  <Text style={styles.subtitle}>
                    {new Date(conversation.updatedAt).toLocaleString(lang)}
                    {(() => {
                      const label = conversation.projectId ? jobOptions.find((job) => job.id === conversation.projectId)?.title : undefined;
                      return label ? ` · ${label}` : "";
                    })()}
                  </Text>
                  <Pressable accessibilityRole="button" disabled={historyBusy} onPress={() => setRenameDraft({ id: conversation.id, title: conversation.title })} style={styles.touch}>
                    <Text style={styles.link}>{t("prometeo.history.rename")}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={historyBusy} onPress={() => confirmDeleteConversation(conversation.id)} style={styles.touch}>
                    <Text style={styles.link}>{t("prometeo.history.delete")}</Text>
                  </Pressable>
                </View>
              ))}
              {renameDraft ? (
                <View style={styles.memoryRow}>
                  <TextInput
                    accessibilityLabel={t("prometeo.history.renamePrompt")}
                    value={renameDraft.title}
                    onChangeText={(title) => setRenameDraft({ id: renameDraft.id, title })}
                    placeholder={t("prometeo.history.renamePrompt")}
                    placeholderTextColor={theme.colors.muted}
                    style={styles.comment}
                  />
                  <Pressable accessibilityRole="button" disabled={historyBusy} onPress={() => void saveRename()} style={styles.touch}>
                    <Text style={styles.link}>{t("prometeo.history.rename")}</Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          ) : null}
        </View>
        {turns.map((turn, index) => turn.role === "user" ? (
          <View key={turn.id} style={styles.userRow}>
            <Pressable
              onLongPress={() => beginEdit(turn)}
              accessibilityRole="button"
              accessibilityLabel={t("prometeo.editAria")}
              style={styles.userBubble}
              testID="prometeo-user-bubble"
            >
              {editing?.id === turn.id ? (
                <View style={{ gap: 8 }}>
                  <TextInput
                    testID="prometeo-edit-input"
                    accessibilityLabel={t("prometeo.editAria")}
                    value={editing.draft}
                    onChangeText={(draft) => setEditing({ id: turn.id, draft })}
                    multiline
                    style={styles.comment}
                  />
                  <Pressable accessibilityRole="button" onPress={() => submitEdit()} style={styles.touch}><Text style={styles.link}>{t("prometeo.editSave")}</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={() => setEditing(null)} style={styles.touch}><Text style={styles.link}>{t("prometeo.history.cancel")}</Text></Pressable>
                </View>
              ) : (
                <>
                  <Text style={styles.userText}>{turn.text}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={t("prometeo.editAria")} onPress={() => beginEdit(turn)} style={styles.touch}>
                    <Text style={styles.link}>{t("prometeo.edit")}</Text>
                  </Pressable>
                </>
              )}
              {turn.stopped ? (
                <View style={{ marginTop: 8 }}>
                  <Text style={styles.notice}>{t("prometeo.stopped")}</Text>
                  <Pressable accessibilityRole="button" onPress={() => retryStopped(turn)} style={styles.touch}><Text style={styles.link}>{t("prometeo.retry")}</Text></Pressable>
                </View>
              ) : null}
            </Pressable>
          </View>
        ) : (
          <View key={turn.id} style={styles.assistantRow}>
            <View style={styles.assistantBubble} testID="prometeo-assistant-bubble">
              {(() => {
                const visible = turn.showingPrevious && turn.previousText ? turn.previousText : turn.text;
                const jobCards = detectPrometeoJobCards({
                  reply: visible,
                  locale: lang,
                  knownJobs: jobOptions.map((job) => ({ id: job.id, title: job.title, status: job.status })),
                  blocks: turn.blocks,
                  executionResults: turn.executionResults,
                  proposedActions: turn.proposedActions,
                });
                return (
                  <>
                    <PrometeoJobCards
                      cards={jobCards}
                      lang={lang}
                      theme={theme}
                      fieldMode={fieldMode}
                      onOpen={openHref}
                      onPdf={(title) => void sharePdf({ title, body: visible })}
                      onShare={shareCopy}
                      onMutate={(action) => confirmRegistryAction(action, lang)}
                    />
                    <PrometeoReplyView response={visible} theme={theme} lang={lang} onCopy={shareCopy} onOpen={openHref} fieldMode={fieldMode} />
                  </>
                );
              })()}
              <Text style={styles.marks}>
                {groundingMarks(turn.text, jobOptions.map((job) => job.title)).map((mark) => t(mark === "verified" ? "prometeo.grounding.verified" : "prometeo.grounding.general")).join("  ")}
              </Text>
              <View accessibilityRole="toolbar" accessibilityLabel={t("prometeo.actions.row")} style={styles.actionRow}>
                <PrometeoCopyAsMenu text={turn.text} lang={lang} theme={theme} fieldMode={fieldMode} />
                <Pressable accessibilityRole="button" accessibilityLabel={t("prometeo.pdf.reply")} onPress={() => void sharePdf({ title: t("prometeo.pdf.reply"), body: turn.text })} style={styles.iconBtn}>
                  <Text style={styles.iconBtnText}>PDF</Text>
                </Pressable>
                {turn.feedback ? <Text style={styles.thanks}>{t("prometeo.feedback.thanks")}</Text> : (
                  <>
                    <Pressable accessibilityRole="button" accessibilityLabel={t("prometeo.feedback.up")} onPress={() => void rate(turn, "up", "")} style={styles.iconBtn}>
                      <Text style={styles.iconBtnText}>{t("prometeo.feedback.up")}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={t("prometeo.feedback.down")} onPress={() => setFeedbackDraft((current) => ({ ...current, [turn.id]: { open: true, note: current[turn.id]?.note ?? "" } }))} style={styles.iconBtn}>
                      <Text style={styles.iconBtnText}>{t("prometeo.feedback.down")}</Text>
                    </Pressable>
                  </>
                )}
              </View>
              {feedbackDraft[turn.id]?.open && !turn.feedback ? (
                <View style={{ marginTop: 8, gap: 6 }}>
                  <TextInput
                    accessibilityLabel={t("prometeo.feedback.comment")}
                    value={feedbackDraft[turn.id]?.note ?? ""}
                    onChangeText={(note) => setFeedbackDraft((current) => ({ ...current, [turn.id]: { open: true, note } }))}
                    placeholder={t("prometeo.feedback.comment")}
                    placeholderTextColor={theme.colors.muted}
                    style={styles.comment}
                  />
                  <Pressable accessibilityRole="button" onPress={() => void rate(turn, "down", feedbackDraft[turn.id]?.note ?? "")} style={styles.touch}>
                    <Text style={styles.link}>{t("prometeo.feedback.send")}</Text>
                  </Pressable>
                </View>
              ) : null}
              <View style={{ marginTop: 8 }}>
                {turn.truncated || prometeoReplyWasCutOff(turn.text) ? (
                  <>
                    <Text style={styles.notice}>{t("prometeo.continuation.incomplete")}</Text>
                    <Pressable accessibilityRole="button" onPress={() => void sendText(continuePrompt(lang))} style={styles.touch}><Text style={styles.link}>{t("prometeo.continuation.continue")}</Text></Pressable>
                  </>
                ) : null}
                <Pressable accessibilityRole="button" onPress={() => regenerateAt(index)} style={styles.touch}><Text style={styles.link}>{t("prometeo.continuation.regenerate")}</Text></Pressable>
                {turn.previousText ? (
                  <Pressable accessibilityRole="button" onPress={() => setTurns((current) => current.map((item) => item.id === turn.id ? { ...item, showingPrevious: !item.showingPrevious } : item))} style={styles.touch}>
                    <Text style={styles.link}>{turn.showingPrevious ? t("prometeo.currentReply") : t("prometeo.previousReply")}</Text>
                  </Pressable>
                ) : null}
              </View>
              {(() => {
                const inline = (turn.proposedActions ?? []).filter((action) => !jobCardHidesInlineAction(detectPrometeoJobCards({
                  reply: turn.showingPrevious && turn.previousText ? turn.previousText : turn.text,
                  locale: lang,
                  knownJobs: jobOptions.map((job) => ({ id: job.id, title: job.title, status: job.status })),
                  blocks: turn.blocks,
                  executionResults: turn.executionResults,
                  proposedActions: turn.proposedActions,
                }), action));
                return inline.length ? <InlineActions actions={inline} navigation={navigation} styles={styles} lang={lang} /> : null;
              })()}
              {followUps.length > 0 && lastAssistantTurn?.id === turn.id ? (
                <View testID="prometeo-follow-up-chips" accessibilityLabel={t("prometeo.followUp.aria")} style={[styles.chips, { marginTop: 8 }]}>
                  {followUps.map((chip) => (
                    <Pressable
                      key={chip.id}
                      accessibilityRole="button"
                      accessibilityLabel={fillFollowUpTemplate(t(chip.labelKey), chip.job)}
                      onPress={() => applyFollowUp(fillFollowUpTemplate(t(chip.promptKey), chip.job))}
                      style={[styles.chip, styles.touch]}
                    >
                      <Text style={styles.chipText}>{fillFollowUpTemplate(t(chip.labelKey), chip.job)}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        ))}
        {loading ? <Text accessibilityRole="progressbar" style={styles.notice}>{t("prometeo.thinking")}</Text> : null}
        {turns.length > 0 ? (
          <Pressable accessibilityRole="button" onPress={() => void sharePdf({ title: t("prometeo.pdf.conversation"), messages: turns.filter((turn) => turn.text.trim()).map((turn) => ({ role: turn.role, text: turn.text, at: turn.at })) })} style={styles.touch}>
            <Text style={styles.link}>{t("prometeo.pdf.conversation")}</Text>
          </Pressable>
        ) : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </ScrollView>
      <View style={styles.composer} testID="prometeo-composer">
        {attachments.length > 0 ? (
          <View style={styles.chips}>
            {attachments.map((item) => (
              <Pressable
                key={item.localId}
                testID="prometeo-attachment-chip"
                accessibilityRole="button"
                accessibilityLabel={`${t("prometeo.attach.remove")} ${item.name ?? ""}`}
                onPress={() => setAttachments((current) => current.filter((entry) => entry.localId !== item.localId))}
                style={[styles.chip, styles.touch]}
              >
                <Text style={styles.chipText}>{formatPrometeoAttachmentChip(item.name, item.type, lang)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {dictationNotice ? <Text style={styles.notice}>{dictationNotice}</Text> : null}
        <TextInput
          accessibilityLabel={t("prometeo.messageAria")}
          multiline
          value={message}
          onChangeText={setMessage}
          placeholder={t("prometeo.placeholder")}
          placeholderTextColor={theme.colors.muted}
          style={styles.input}
        />
        <View style={styles.composerRow} testID="prometeo-composer-row">
          {fieldMode ? (
            <Pressable testID="prometeo-camera-btn" accessibilityRole="button" accessibilityLabel={t("prometeo.attach.cameraAria")} onPress={() => void attachFrom("camera")} style={styles.cameraPrimary}>
              <Text style={styles.cameraPrimaryText}>{t("prometeo.attach.camera")}</Text>
            </Pressable>
          ) : null}
          <Pressable testID="prometeo-mic-btn" accessibilityRole="button" accessibilityLabel={listening ? dictation.stop : dictation.start} accessibilityState={{ selected: listening }} onPress={() => void toggleDictation()} style={styles.iconBtn}>
            <Text style={styles.iconBtnText}>{listening ? dictation.stop : dictation.start}</Text>
          </Pressable>
          {fieldMode ? null : (
            <Pressable testID="prometeo-camera-btn" accessibilityRole="button" accessibilityLabel={t("prometeo.attach.cameraAria")} onPress={() => void attachFrom("camera")} style={styles.iconBtn}>
              <Text style={styles.iconBtnText}>{t("prometeo.attach.camera")}</Text>
            </Pressable>
          )}
          <Pressable testID="prometeo-gallery-btn" accessibilityRole="button" accessibilityLabel={t("prometeo.attach.galleryAria")} onPress={() => void attachFrom("gallery")} style={styles.iconBtn}>
            <Text style={styles.iconBtnText}>{t("prometeo.attach.gallery")}</Text>
          </Pressable>
          <Pressable testID="prometeo-documents-btn" accessibilityRole="button" accessibilityLabel={t("prometeo.attach.documentsAria")} onPress={() => void attachDocuments()} style={styles.iconBtn}>
            <Text style={styles.iconBtnText}>{t("prometeo.attach.documents")}</Text>
          </Pressable>
          <Pressable
            testID="prometeo-send-btn"
            accessibilityRole="button"
            accessibilityLabel={loading ? t("prometeo.stopAria") : t("prometeo.sendAria")}
            onPress={() => loading ? stopGeneration() : void sendText(message.trim())}
            disabled={attachBusy || (!loading && !canSend)}
            style={[styles.send, (attachBusy || (!loading && !canSend)) && styles.disabled]}
          >
            {attachBusy ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.sendText}>{loading ? t("prometeo.stop") : t("prometeo.send")}</Text>}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function confirmRegistryAction(action: Extract<PrometeoJobCardAction, { requiresConfirmation: true }>, lang: "es" | "en") {
  const milestoneId = action.input.milestoneId ?? "";
  if ((action.kind === "approve_milestone" || action.kind === "propose_release") && !milestoneId) {
    Alert.alert(action.label, prometeoT(lang, "prometeo.action.missing"));
    return;
  }
  Alert.alert(action.label, action.confirmText, [
    { text: prometeoT(lang, "prometeo.action.cancel"), style: "cancel" },
    { text: prometeoT(lang, "prometeo.action.confirm"), onPress: () => {
      void invokePrometeoTool({
        namespace: action.registryNamespace,
        name: action.registryTool,
        input: {
          ...(milestoneId ? { milestoneId } : {}),
          ...(action.input.body ? { body: action.input.body } : {}),
          ...(action.input.projectId ? { projectId: action.input.projectId } : {}),
          ...(action.input.jobId ? { jobId: action.input.jobId } : {}),
          ...(action.input.materials !== undefined ? { materials: action.input.materials } : {}),
          ...(action.input.labor !== undefined ? { labor: action.input.labor } : {}),
          ...(action.input.total !== undefined ? { total: action.input.total } : {}),
          ...(action.input.source ? { source: action.input.source } : {}),
        },
      }).then((result) => {
        if (action.kind === "save_drawing_budget" && result.actionId && result.status === "queued") {
          return approvePrometeoToolInvocation(result.actionId);
        }
        return undefined;
      }).catch((cause) => {
        Alert.alert(action.label, cause instanceof Error ? cause.message : prometeoT(lang, "prometeo.error"));
      });
    } },
  ]);
}

function InlineActions({ actions, navigation, styles, lang }: { actions: PrometeoChatAction[]; navigation: Props["navigation"]; styles: ReturnType<typeof buildStyles>; lang: "es" | "en" }) {
  return (
    <View style={{ marginTop: 8, gap: 8 }}>
      {actions.map((action) => (
        <Pressable key={action.id} accessibilityRole="button" accessibilityLabel={action.label} style={[styles.send, styles.touch]} onPress={() => {
          const input = action.input ?? {};
          if (action.tool === "navigate") {
            const jobId = typeof input.jobId === "string" ? input.jobId : "";
            if (!jobId) return;
            navigation.getParent()?.navigate("Jobs", { screen: "Evidence", params: { jobId } });
            return;
          }
          const confirmText = typeof input.confirmText === "string" ? input.confirmText : action.label;
          const milestoneId = typeof input.milestoneId === "string" ? input.milestoneId : "";
          if ((action.tool === "approve_milestone" || action.tool === "propose_release") && !milestoneId) {
            Alert.alert(action.label, prometeoT(lang, "prometeo.action.missing"));
            return;
          }
          Alert.alert(action.label, confirmText, [
            { text: prometeoT(lang, "prometeo.action.cancel"), style: "cancel" },
            { text: prometeoT(lang, "prometeo.action.confirm"), onPress: () => {
              const amount = (key: string) => typeof input[key] === "number" && Number.isFinite(input[key]) ? input[key] as number : undefined;
              void invokePrometeoTool({
                namespace: String(input.registryNamespace ?? ""),
                name: String(input.registryTool ?? ""),
                input: {
                  ...(milestoneId ? { milestoneId } : {}),
                  ...(typeof input.body === "string" ? { body: input.body } : {}),
                  ...(typeof input.projectId === "string" ? { projectId: input.projectId } : {}),
                  ...(typeof input.jobId === "string" ? { jobId: input.jobId } : {}),
                  ...(amount("materials") !== undefined ? { materials: amount("materials") } : {}),
                  ...(amount("labor") !== undefined ? { labor: amount("labor") } : {}),
                  ...(amount("total") !== undefined ? { total: amount("total") } : {}),
                  ...(typeof input.source === "string" ? { source: input.source } : {}),
                },
              }).then((result) => {
                if (action.tool === "save_drawing_budget" && result.actionId && result.status === "queued") {
                  return approvePrometeoToolInvocation(result.actionId);
                }
                return undefined;
              }).catch((cause) => {
                Alert.alert(action.label, cause instanceof Error ? cause.message : prometeoT(lang, "prometeo.error"));
              });
            } },
          ]);
        }}>
          <Text style={styles.sendText}>{action.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function buildStyles(theme: ReturnType<typeof useTheme>, fieldMode: boolean) {
  const metrics = fieldModeTextMetrics(fieldMode);
  const touch = fieldMode ? FIELD_TOUCH_MIN : undefined;
  const borderWidth = fieldMode ? 2 : 1;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.base },
    transcript: { padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.xl },
    hero: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth, borderColor: theme.colors.border },
    title: { color: theme.colors.ink, fontSize: metrics.titleSize, fontWeight: "800" },
    subtitle: { color: theme.colors.muted, fontSize: metrics.fontSize, lineHeight: fieldMode ? 26 : 20, marginTop: theme.spacing.xs },
    body: { color: theme.colors.ink, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight },
    sectionLabel: { color: theme.colors.muted, fontSize: fieldMode ? 14 : 12, fontWeight: "700", textTransform: "uppercase" },
    composer: { borderTopWidth: borderWidth, borderTopColor: theme.colors.border, backgroundColor: theme.colors.surface, padding: theme.spacing.md, gap: theme.spacing.sm },
    input: { minHeight: fieldMode ? 56 : 44, maxHeight: fieldMode ? 180 : 120, borderWidth, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: theme.spacing.md, color: theme.colors.ink, backgroundColor: theme.colors.raised, textAlignVertical: "top", fontSize: metrics.fontSize, lineHeight: metrics.lineHeight },
    composerRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing.sm },
    send: { backgroundColor: fieldMode ? theme.colors.brandFill : theme.colors.brand, borderRadius: theme.radius.md, minHeight: fieldMode ? FIELD_TOUCH_MIN : 44, minWidth: touch, alignItems: "center", justifyContent: "center", paddingHorizontal: theme.spacing.lg },
    sendText: { color: "#ffffff", fontWeight: "800", fontSize: fieldMode ? 16 : undefined },
    disabled: { opacity: 0.5 },
    error: { color: theme.colors.error },
    notice: { color: theme.colors.warn, fontWeight: "700", fontSize: metrics.fontSize },
    link: { color: theme.colors.brand, fontWeight: "700", marginTop: fieldMode ? 0 : theme.spacing.sm, fontSize: fieldMode ? 16 : undefined },
    memoryRow: { marginTop: theme.spacing.sm, gap: 4 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
    chip: { borderWidth, borderColor: theme.colors.border, borderRadius: 99, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, backgroundColor: theme.colors.surface, minHeight: touch, justifyContent: "center" },
    chipText: { color: theme.colors.ink, fontSize: fieldMode ? 16 : 13, fontWeight: "700" },
    userRow: { alignItems: "flex-end" },
    assistantRow: { alignItems: "flex-start" },
    userBubble: { maxWidth: "86%", backgroundColor: theme.colors.brandDim, borderColor: theme.colors.brand, borderWidth, borderRadius: 18, borderTopRightRadius: 4, paddingHorizontal: 12, paddingVertical: 10 },
    assistantBubble: { maxWidth: "92%", backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth, borderRadius: 18, borderTopLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 10 },
    userText: { color: theme.colors.ink, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight },
    marks: { color: theme.colors.muted, fontSize: fieldMode ? 14 : 12, fontWeight: "700", marginTop: 8 },
    actionRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: fieldMode ? 8 : 6, marginTop: 8 },
    iconBtn: { borderWidth, borderColor: theme.colors.border, backgroundColor: theme.colors.raised, borderRadius: 8, paddingHorizontal: fieldMode ? 14 : 10, paddingVertical: fieldMode ? 12 : 6, minHeight: touch, minWidth: touch, alignItems: "center", justifyContent: "center" },
    iconBtnText: { color: theme.colors.ink, fontSize: fieldMode ? 16 : 12, fontWeight: "700" },
    thanks: { color: theme.colors.muted, fontSize: fieldMode ? 14 : 12 },
    comment: { borderWidth, borderColor: theme.colors.border, borderRadius: 8, padding: fieldMode ? 12 : 8, color: theme.colors.ink, backgroundColor: theme.colors.raised, minHeight: touch, fontSize: metrics.fontSize },
    touch: fieldMode ? { minHeight: FIELD_TOUCH_MIN, minWidth: FIELD_TOUCH_MIN, justifyContent: "center" } : {},
    historyItem: fieldMode ? { minHeight: FIELD_TOUCH_MIN, justifyContent: "center", paddingVertical: 8 } : {},
    fieldToggle: { marginTop: theme.spacing.md, minHeight: FIELD_TOUCH_MIN, minWidth: FIELD_TOUCH_MIN, borderWidth: 2, borderColor: theme.colors.border, borderRadius: theme.radius.md, paddingHorizontal: theme.spacing.lg, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.raised },
    fieldToggleOn: { backgroundColor: theme.colors.brandFill, borderColor: theme.colors.brandFill },
    fieldToggleText: { color: theme.colors.ink, fontWeight: "800", fontSize: fieldMode ? 16 : 14 },
    fieldToggleTextOn: { color: "#ffffff" },
    cameraPrimary: { backgroundColor: theme.colors.brandFill, borderRadius: theme.radius.md, minHeight: FIELD_CAMERA_MIN, minWidth: FIELD_CAMERA_MIN, paddingHorizontal: theme.spacing.lg, alignItems: "center", justifyContent: "center", flexGrow: 1 },
    cameraPrimaryText: { color: "#ffffff", fontWeight: "800", fontSize: 18 },
  });
}
