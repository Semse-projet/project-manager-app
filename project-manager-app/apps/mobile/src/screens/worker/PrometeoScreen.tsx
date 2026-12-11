import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { WebView } from "react-native-webview";
import { presentPrometeoReply, prometeoHtmlToPlain, shouldRenderPrometeoHtml } from "@semse/shared/prometeo-html";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { chatWithPrometeo, deletePrometeoMemory, invokePrometeoTool, listPrometeoMemories, type PrometeoChatAction, type PrometeoChatResponse, type PrometeoMemory } from "../../api/prometeo";
import { useTheme } from "../../theme/theme";
import type { WorkerMoreStackParamList } from "../../navigation/types";

type Props = NativeStackScreenProps<WorkerMoreStackParamList, "Prometeo">;
export default function PrometeoScreen({ navigation }: Props) {
  const theme = useTheme(); const styles = buildStyles(theme);
  const [message, setMessage] = useState(""); const [result, setResult] = useState<PrometeoChatResponse | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const [memories, setMemories] = useState<PrometeoMemory[]>([]);
  const lang = deviceLang();
  const copy = MEMORY_COPY[lang];
  const reloadMemories = async () => { try { const data = await listPrometeoMemories(); setMemories(data.memories ?? []); } catch { setMemories([]); } };
  const send = async () => { const trimmed = message.trim(); if (!trimmed || loading) return; setLoading(true); setError(null); try { setResult(await chatWithPrometeo({ message: trimmed, agentId: "prometeo" })); setMessage(""); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo contactar a Prometeo."); } finally { setLoading(false); } };
  return <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
    <View style={styles.hero}><Text style={styles.title}>Prometeo</Text><Text style={styles.subtitle}>Asistente de obra: cronograma de hitos, riesgos y mensajes al cliente. Las acciones sensibles siguen requiriendo tu aprobación.</Text></View>
    <TextInput accessibilityLabel="Mensaje para Prometeo" multiline value={message} onChangeText={setMessage} placeholder="Ej. Proyecto nuevo de pintura, inicio 16/03/2026, 3 semanas, monto 8500 USD" placeholderTextColor={theme.colors.muted} style={styles.input} />
    <Pressable accessibilityRole="button" accessibilityLabel="Enviar mensaje" onPress={() => void send()} disabled={!message.trim() || loading} style={[styles.button, (!message.trim() || loading) && styles.disabled]}>{loading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>Consultar a Prometeo</Text>}</Pressable>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {result ? <PrometeoReply response={result.response} styles={styles} /> : null}
    {result?.proposedActions?.length ? <InlineActions actions={result.proposedActions} navigation={navigation} styles={styles} /> : null}
    <View style={styles.hero}>
      <Text style={styles.responseLabel}>{copy.title}</Text>
      <Text style={styles.subtitle}>{copy.hint}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={copy.show} onPress={() => void reloadMemories()}><Text style={styles.link}>{copy.show}</Text></Pressable>
      {memories.length === 0 ? <Text style={styles.subtitle}>{copy.empty}</Text> : memories.map((memory) => (
        <View key={memory.id} style={styles.memoryRow}>
          <Text style={styles.responseText}>{memory.text}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={copy.delete} onPress={() => void deletePrometeoMemory(memory.id).then(() => setMemories((current) => current.filter((item) => item.id !== memory.id)))}><Text style={styles.link}>{copy.delete}</Text></Pressable>
        </View>
      ))}
    </View>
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
        { text: copy.confirm, onPress: () => void invokePrometeoTool({
          namespace: String(input.registryNamespace ?? ""),
          name: String(input.registryTool ?? ""),
          input: {
            ...(milestoneId ? { milestoneId } : {}),
            ...(typeof input.body === "string" ? { body: input.body } : {}),
            ...(typeof input.projectId === "string" ? { projectId: input.projectId } : {}),
            ...(typeof input.jobId === "string" ? { jobId: input.jobId } : {}),
          },
        }) },
      ]);
    }}><Text style={styles.buttonText}>{action.label}</Text></Pressable>
  ))}</View>;
}
function PrometeoReply({ response, styles }: { response: string; styles: ReturnType<typeof buildStyles> }) {
  const safe = presentPrometeoReply(response);
  if (!shouldRenderPrometeoHtml(safe)) {
    return <View style={styles.response}><Text style={styles.responseLabel}>Respuesta</Text><Text style={styles.responseText}>{safe}</Text></View>;
  }
  const document = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0">${safe}</body></html>`;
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
  const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
  return locale.startsWith("en") ? "en" : "es";
}
const MEMORY_COPY = {
  es: { title: "Memoria", hint: "Hechos de esta cuenta. No se comparten con otros usuarios.", show: "Ver memoria", empty: "Prometeo aún no guardó datos de esta cuenta.", delete: "Borrar" },
  en: { title: "Memory", hint: "Facts for this account. They are not shared with other users.", show: "View memory", empty: "Prometeo has not saved anything for this account yet.", delete: "Delete" },
} as const;
function buildStyles(theme: ReturnType<typeof useTheme>) { return StyleSheet.create({ container: { padding: theme.spacing.lg, gap: theme.spacing.md }, hero: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, title: { color: theme.colors.ink, fontSize: 24, fontWeight: "800" }, subtitle: { color: theme.colors.muted, lineHeight: 20, marginTop: theme.spacing.xs }, input: { minHeight: 110, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: theme.spacing.md, color: theme.colors.ink, backgroundColor: theme.colors.surface, textAlignVertical: "top" }, button: { backgroundColor: theme.colors.brand, borderRadius: theme.radius.md, minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: theme.spacing.lg }, disabled: { opacity: 0.5 }, buttonText: { color: "#ffffff", fontWeight: "800" }, error: { color: theme.colors.error }, response: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, responseLabel: { color: theme.colors.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase" }, responseText: { color: theme.colors.ink, lineHeight: 22, marginTop: theme.spacing.sm }, web: { height: 560, marginTop: theme.spacing.sm, backgroundColor: "transparent" }, notice: { color: theme.colors.warn, marginTop: theme.spacing.md, fontWeight: "700" }, link: { color: theme.colors.brand, fontWeight: "700", marginTop: theme.spacing.sm }, memoryRow: { marginTop: theme.spacing.sm, gap: 4 } }); }
