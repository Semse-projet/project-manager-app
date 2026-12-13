import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { WebView } from "react-native-webview";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { applyDictationTranscript, dictationCopy, dictationLocale } from "@semse/shared/prometeo-dictation";
import { formatSessionRecap } from "@semse/shared/prometeo-session-recap";
import { messageNeedsProjectPicker, pickerJobs, type ChatJobOption } from "@semse/shared/prometeo-project-picker";
import { continuePrompt, presentPrometeoReply, prometeoHtmlToPlain, prometeoReplyDocument, prometeoReplyWasCutOff, shouldRenderPrometeoHtml } from "@semse/shared/prometeo-html";
import { buildPrometeoPdf, plainPrometeoText } from "@semse/shared/prometeo-pdf";
import { groundingMarks } from "@semse/shared/prometeo-grounding";
import { preferenceChangeFromMessage, preferenceSummary, type AssistantPreferencePatch } from "@semse/shared/prometeo-preferences";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { suggestionsFromContext } from "@semse/shared/prometeo-suggestions";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { approvePrometeoToolInvocation, chatWithPrometeo, deletePrometeoMemory, fetchPrometeoOperationalContext, invokePrometeoTool, listPrometeoMemories, submitPrometeoFeedback, type PrometeoChatAction, type PrometeoChatResponse, type PrometeoMemory } from "../../api/prometeo";
import { updateAssistantPreferences } from "../../api/profile";
import { useTheme } from "../../theme/theme";
import type { WorkerMoreStackParamList } from "../../navigation/types";

type ChatTurn = { id: string; role: "user" | "assistant"; text: string; truncated?: boolean; prompt?: string };
type Props = NativeStackScreenProps<WorkerMoreStackParamList, "Prometeo">;
export default function PrometeoScreen({ navigation, route }: Props) {
  const theme = useTheme(); const styles = buildStyles(theme);
  const [message, setMessage] = useState(""); const [prompt, setPrompt] = useState(""); const [result, setResult] = useState<PrometeoChatResponse | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false); const [thanks, setThanks] = useState(false); const [note, setNote] = useState("");
  const [memories, setMemories] = useState<PrometeoMemory[] | null>(null);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryLoadError, setMemoryLoadError] = useState(false);
  const [memoryDeleting, setMemoryDeleting] = useState(false);
  const [memoryStatus, setMemoryStatus] = useState<"deleted" | "deleteError" | null>(null);
  const recapVersion = useRef(0);
  const lang = deviceLang();
  const [chips, setChips] = useState<string[]>(() => suggestionsFromContext({}, lang));
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectChoices, setProjectChoices] = useState<ChatJobOption[]>([]);
  const [jobOptions, setJobOptions] = useState<ChatJobOption[]>([]);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [sessionRecap, setSessionRecap] = useState<string | null>(null);
  const [pendingPreference, setPendingPreference] = useState<AssistantPreferencePatch | null>(null);
  const [preferenceNotice, setPreferenceNotice] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [dictationNotice, setDictationNotice] = useState<string | null>(null);
  const dictationBase = useRef("");
  const dictation = dictationCopy(lang);
  const memoryCopy = MEMORY_COPY[lang];
  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript ?? "";
    if (!transcript) return;
    setMessage(applyDictationTranscript(dictationBase.current, transcript));
  });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("error", () => { setListening(false); setDictationNotice(dictation.unavailable); });
  const sharePdf = async (title: string, body: string) => {
    const file = new File(Paths.cache, "prometeo-reporte.pdf");
    if (file.exists) file.delete();
    file.create();
    file.write(buildPrometeoPdf({ title, body: plainPrometeoText(body) }));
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
  const feedbackCopy = lang === "en"
    ? { up: "Helpful", down: "Not helpful", comment: "Comment (optional)", thanks: "Thanks, it was saved." }
    : { up: "Útil", down: "No útil", comment: "Comentario (opcional)", thanks: "Gracias, quedó registrado." };
  useEffect(() => {
    fetchPrometeoOperationalContext()
      .then((ctx) => {
        setChips(suggestionsFromContext({
          pendingEvidence: ctx.evidences?.pendingReview,
          waitingJobs: ctx.jobs?.waitingProposals,
          openDisputes: ctx.disputes?.open,
          pendingMilestones: ctx.milestones?.pendingApproval,
        }, lang));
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
    const prompt = route.params?.prompt;
    if (!prompt) return;
    setMessage(prompt);
    navigation.setParams({ prompt: undefined });
  }, [navigation, route.params?.prompt]);
  const reloadMemories = async () => {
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
  const sendText = async (trimmed: string, projectId = activeProjectId) => {
    if (!trimmed || loading) return;
    if (preferenceChangeFromMessage(trimmed)) {
      setPendingPreference(preferenceChangeFromMessage(trimmed));
      setPreferenceNotice(null);
      setMessage("");
      return;
    }
    if (messageNeedsProjectPicker(trimmed, projectId)) {
      if (jobOptions.length > 0) { setProjectChoices(jobOptions); return; }
    }
    setLoading(true); setError(null); setThanks(false);
    try {
      const data = await chatWithPrometeo({ message: trimmed, agentId: "prometeo", projectId: projectId ?? undefined });
      const truncated = data.truncated === true || prometeoReplyWasCutOff(data.response);
      setResult(data);
      setTurns((current) => [...current, { id: `u-${Date.now()}`, role: "user", text: trimmed }, { id: `a-${Date.now()}`, role: "assistant", text: data.response, truncated, prompt: trimmed }]);
      setPrompt(trimmed); setMessage(""); setProjectChoices([]);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo contactar a Prometeo."); }
    finally { setLoading(false); }
  };
  const chooseProject = (job: ChatJobOption) => {
    setActiveProjectId(job.id);
    setProjectChoices([]);
    const pending = message.trim();
    if (pending) void sendText(pending, job.id);
  };
  const rate = async (rating: "up" | "down") => { if (!result) return; await submitPrometeoFeedback({ rating, prompt, response: result.response, comment: note, model: undefined }); setThanks(true); };
  return <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
    <View style={styles.hero}><Text style={styles.title}>Prometeo</Text><Text style={styles.subtitle}>Asistente de obra: cronograma de hitos, riesgos y mensajes al cliente. Las acciones sensibles siguen requiriendo tu aprobación.</Text></View>
    {!result && !loading ? <View style={styles.chips}>{chips.map((chip) => <Pressable key={chip} accessibilityRole="button" onPress={() => void sendText(chip)} style={styles.chip}><Text style={styles.chipText}>{chip}</Text></Pressable>)}</View> : null}
    {sessionRecap ? <View style={styles.hero}>
      <Text style={styles.responseText}>{sessionRecap}</Text>
      <Pressable accessibilityRole="button" onPress={() => { void sendText(sessionRecap); setSessionRecap(null); }}><Text style={styles.link}>{lang === "en" ? "Yes, let's continue" : "Sí, continuemos"}</Text></Pressable>
    </View> : null}
    {pendingPreference ? <View style={styles.hero}>
      <Text style={styles.responseLabel}>{lang === "en" ? "Apply this change?" : "¿Aplico este cambio?"} {preferenceSummary(pendingPreference, lang)}</Text>
      <Pressable accessibilityRole="button" onPress={() => { void updateAssistantPreferences(pendingPreference).then(() => { setPreferenceNotice(lang === "en" ? "Done. The change is saved." : "Listo. El cambio quedó guardado."); setPendingPreference(null); }).catch(() => setPreferenceNotice(lang === "en" ? "The change could not be saved." : "No se pudo guardar el cambio.")); }}><Text style={styles.link}>{lang === "en" ? "Confirm" : "Confirmar"}</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={() => setPendingPreference(null)}><Text style={styles.link}>{lang === "en" ? "Cancel" : "Cancelar"}</Text></Pressable>
    </View> : null}
    {preferenceNotice ? <Text style={styles.notice}>{preferenceNotice}</Text> : null}
    {activeProjectId ? <Text style={styles.notice}>{jobOptions.find((job) => job.id === activeProjectId)?.title ?? activeProjectId}</Text> : null}
    {projectChoices.length > 0 ? <View style={styles.hero}>
      <Text style={styles.responseLabel}>{lang === "en" ? "Choose the job" : "Elige el trabajo"}</Text>
      <Text style={styles.subtitle}>{lang === "en" ? "A job is needed to continue. The conversation stays here." : "Hace falta un trabajo para seguir. La conversación se queda aquí."}</Text>
      {projectChoices.map((job) => <Pressable key={job.id} accessibilityRole="button" accessibilityLabel={job.title} onPress={() => chooseProject(job)} style={styles.chip}><Text style={styles.chipText}>{job.title}</Text></Pressable>)}
    </View> : null}
    <View style={styles.hero}>
      <Text style={styles.responseLabel}>{memoryCopy.title}</Text>
      <Text style={styles.subtitle}>{memoryCopy.privacy}</Text>
      <Pressable accessibilityRole="button" disabled={memoryLoading || memoryDeleting} onPress={() => void reloadMemories()}><Text style={styles.link}>{memoryCopy.show}</Text></Pressable>
      {memoryLoading ? <ActivityIndicator /> : null}
      {memoryLoadError ? <Text accessibilityRole="alert" style={styles.error}>{memoryCopy.loadError}</Text> : null}
      {memoryStatus ? <Text accessibilityLiveRegion="polite" style={memoryStatus === "deleteError" ? styles.error : styles.subtitle}>{memoryCopy[memoryStatus]}</Text> : null}
      {!memoryLoading && !memoryLoadError && memories?.length === 0 ? <Text style={styles.subtitle}>{memoryCopy.empty}</Text> : null}
      {memories?.map((memory) => (
        <View key={memory.id} style={styles.memoryRow}>
          <Text style={styles.responseText}>{memory.text}</Text>
          <Pressable accessibilityRole="button" disabled={memoryLoading || memoryDeleting} onPress={() => void removeMemory(memory.id)}><Text style={styles.link}>{memoryCopy.delete}</Text></Pressable>
        </View>
      ))}
    </View>
    <TextInput accessibilityLabel="Mensaje para Prometeo" multiline value={message} onChangeText={setMessage} placeholder="Ej. Proyecto nuevo de pintura, inicio 16/03/2026, 3 semanas, monto 8500 USD" placeholderTextColor={theme.colors.muted} style={styles.input} />
    <Pressable accessibilityRole="button" accessibilityLabel={listening ? dictation.stop : dictation.start} accessibilityState={{ selected: listening }} onPress={() => void toggleDictation()} style={styles.button}><Text style={styles.buttonText}>{listening ? dictation.stop : dictation.start}</Text></Pressable>
    {dictationNotice ? <Text style={styles.notice}>{dictationNotice}</Text> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="Enviar mensaje" onPress={() => void sendText(message.trim())} disabled={!message.trim() || loading} style={[styles.button, (!message.trim() || loading) && styles.disabled]}>{loading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>Consultar a Prometeo</Text>}</Pressable>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {turns.map((turn) => turn.role === "user" ? <Text key={turn.id} style={styles.responseText}>{turn.text}</Text> : (
      <View key={turn.id}>
        <PrometeoReply response={turn.text} styles={styles} />
        <Text style={styles.notice}>{groundingMarks(turn.text, jobOptions.map((job) => job.title)).map((mark) => lang === "en" ? (mark === "verified" ? "✅ verified data" : "📚 general knowledge") : (mark === "verified" ? "✅ dato verificado" : "📚 conocimiento general")).join("  ")}</Text>
        {turn.truncated || prometeoReplyWasCutOff(turn.text) ? <View style={styles.hero}>
          <Text style={styles.notice}>{lang === "en" ? "Incomplete reply" : "Respuesta incompleta"}</Text>
          <Pressable accessibilityRole="button" onPress={() => void sendText(continuePrompt(lang))}><Text style={styles.link}>{lang === "en" ? "Continue" : "Continuar"}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => turn.prompt ? void sendText(turn.prompt) : undefined}><Text style={styles.link}>{lang === "en" ? "Regenerate" : "Regenerar"}</Text></Pressable>
        </View> : null}
        <Pressable accessibilityRole="button" onPress={() => void sharePdf(lang === "en" ? "PDF of this reply" : "PDF de esta respuesta", turn.text)}><Text style={styles.link}>{lang === "en" ? "PDF of this reply" : "PDF de esta respuesta"}</Text></Pressable>
      </View>
    ))}
    {turns.length > 0 ? <Pressable accessibilityRole="button" onPress={() => void sharePdf(lang === "en" ? "Export PDF" : "Exportar PDF", turns.map((turn) => `${turn.role === "user" ? "Usuario" : "Prometeo"}: ${turn.text}`).join("\n"))}><Text style={styles.link}>{lang === "en" ? "Export PDF" : "Exportar PDF"}</Text></Pressable> : null}
    {result?.proposedActions?.length ? <InlineActions actions={result.proposedActions} navigation={navigation} styles={styles} /> : null}
    {result && !thanks ? <View style={styles.hero}>
      <Pressable accessibilityRole="button" accessibilityLabel={feedbackCopy.up} onPress={() => void rate("up")}><Text style={styles.link}>{feedbackCopy.up}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={feedbackCopy.down} onPress={() => void rate("down")}><Text style={styles.link}>{feedbackCopy.down}</Text></Pressable>
      <TextInput accessibilityLabel={feedbackCopy.comment} value={note} onChangeText={setNote} placeholder={feedbackCopy.comment} placeholderTextColor={theme.colors.muted} style={styles.input} />
    </View> : null}
    {thanks ? <Text style={styles.notice}>{feedbackCopy.thanks}</Text> : null}
  </ScrollView>;
}
function InlineActions({ actions, navigation, styles }: { actions: PrometeoChatAction[]; navigation: Props["navigation"]; styles: ReturnType<typeof buildStyles> }) {
  const lang = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("en") ? "en" : "es";
  const copy = lang === "en"
    ? { cancel: "Cancel", confirm: "Confirm", missing: "The milestone id is missing." }
    : { cancel: "Cancelar", confirm: "Confirmar", missing: "Falta el id del hito." };
  return <View style={styles.hero}>{actions.map((action) => (
    <Pressable key={action.id} accessibilityRole="button" accessibilityLabel={action.label} style={styles.button} onPress={() => {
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
        Alert.alert(action.label, copy.missing);
        return;
      }
      Alert.alert(action.label, confirmText, [
        { text: copy.cancel, style: "cancel" },
        { text: copy.confirm, onPress: () => {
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
          });
        } },
      ]);
    }}><Text style={styles.buttonText}>{action.label}</Text></Pressable>
  ))}</View>;
}
function PrometeoReply({ response, styles }: { response: string; styles: ReturnType<typeof buildStyles> }) {
  const safe = presentPrometeoReply(response);
  if (!shouldRenderPrometeoHtml(safe)) {
    return <View style={styles.response}><Text style={styles.responseLabel}>Respuesta</Text><Text style={styles.responseText}>{safe}</Text></View>;
  }
  const document = prometeoReplyDocument(safe);
  return <View style={styles.response}>
    <Text style={styles.responseLabel}>Respuesta</Text>
    <WebView
      originWhitelist={["*"]}
      source={{ html: document }}
      javaScriptEnabled={false}
      domStorageEnabled={false}
      allowFileAccess={false}
      setSupportMultipleWindows={false}
      accessibilityLabel={prometeoHtmlToPlain(safe)}
      style={styles.web}
    />
  </View>;
}
function deviceLang(): "es" | "en" {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("en") ? "en" : "es";
  } catch {
    return "es";
  }
}
const MEMORY_COPY = {
  es: { title: "Memoria", privacy: "Prometeo puede guardar recuerdos en tu cuenta. Si envías una valoración, se guardan la pregunta y la respuesta, además del comentario si lo añades. Borrar un recuerdo no borra conversaciones ni valoraciones.", loadError: "No se pudo cargar la memoria.", deleteError: "No se pudo borrar el recuerdo. Inténtalo de nuevo.", deleted: "Recuerdo borrado.", show: "Ver memoria", empty: "Prometeo aún no guardó datos de esta cuenta.", delete: "Borrar" },
  en: { title: "Memory", privacy: "Prometeo can save memories to your account. If you submit a rating, your question and the reply are saved, along with any comment you add. Deleting a memory does not delete conversations or ratings.", loadError: "Could not load saved memories.", deleteError: "Could not delete the memory. Try again.", deleted: "Memory deleted.", show: "View memory", empty: "Prometeo has not saved anything for this account yet.", delete: "Delete" },
} as const;
function buildStyles(theme: ReturnType<typeof useTheme>) { return StyleSheet.create({ container: { padding: theme.spacing.lg, gap: theme.spacing.md }, hero: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, title: { color: theme.colors.ink, fontSize: 24, fontWeight: "800" }, subtitle: { color: theme.colors.muted, lineHeight: 20, marginTop: theme.spacing.xs }, input: { minHeight: 110, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: theme.spacing.md, color: theme.colors.ink, backgroundColor: theme.colors.surface, textAlignVertical: "top" }, button: { backgroundColor: theme.colors.brand, borderRadius: theme.radius.md, minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: theme.spacing.lg }, disabled: { opacity: 0.5 }, buttonText: { color: "#ffffff", fontWeight: "800" }, error: { color: theme.colors.error }, response: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, responseLabel: { color: theme.colors.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase" }, responseText: { color: theme.colors.ink, lineHeight: 22, marginTop: theme.spacing.sm }, web: { height: 560, marginTop: theme.spacing.sm, backgroundColor: "transparent" }, notice: { color: theme.colors.warn, marginTop: theme.spacing.md, fontWeight: "700" }, link: { color: theme.colors.brand, fontWeight: "700", marginTop: theme.spacing.sm }, memoryRow: { marginTop: theme.spacing.sm, gap: 4 }, chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }, chip: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: 99, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, backgroundColor: theme.colors.surface }, chipText: { color: theme.colors.ink, fontSize: 13, fontWeight: "700" } }); }
