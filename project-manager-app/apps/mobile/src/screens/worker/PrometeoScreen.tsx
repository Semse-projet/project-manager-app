import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { WebView } from "react-native-webview";
import { presentPrometeoReply, prometeoHtmlToPlain, shouldRenderPrometeoHtml } from "@semse/shared/prometeo-html";
import { suggestionsFromContext } from "@semse/shared/prometeo-suggestions";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { chatWithPrometeo, fetchPrometeoOperationalContext, type PrometeoChatResponse } from "../../api/prometeo";
import { useTheme } from "../../theme/theme";
import type { WorkerMoreStackParamList } from "../../navigation/types";

type Props = NativeStackScreenProps<WorkerMoreStackParamList, "Prometeo">;
export default function PrometeoScreen(_props: Props) {
  const theme = useTheme(); const styles = buildStyles(theme);
  const [message, setMessage] = useState(""); const [result, setResult] = useState<PrometeoChatResponse | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  const lang = suggestionLanguage();
  const [chips, setChips] = useState<string[]>(() => suggestionsFromContext({}, lang));
  useEffect(() => {
    fetchPrometeoOperationalContext()
      .then((ctx) => setChips(suggestionsFromContext({
        pendingEvidence: ctx.evidences?.pendingReview,
        waitingJobs: ctx.jobs?.waitingProposals,
        openDisputes: ctx.disputes?.open,
        pendingMilestones: ctx.milestones?.pendingApproval,
      }, lang)))
      .catch(() => setChips(suggestionsFromContext({}, lang)));
  }, [lang]);
  const sendText = async (trimmed: string) => { if (!trimmed || loading) return; setLoading(true); setError(null); try { setResult(await chatWithPrometeo({ message: trimmed, agentId: "prometeo" })); setMessage(""); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo contactar a Prometeo."); } finally { setLoading(false); } };
  return <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
    <View style={styles.hero}><Text style={styles.title}>Prometeo</Text><Text style={styles.subtitle}>Asistente de obra: cronograma de hitos, riesgos y mensajes al cliente. Las acciones sensibles siguen requiriendo tu aprobación.</Text></View>
    {!result && !loading ? <View style={styles.chips}>{chips.map((chip) => <Pressable key={chip} accessibilityRole="button" onPress={() => void sendText(chip)} style={styles.chip}><Text style={styles.chipText}>{chip}</Text></Pressable>)}</View> : null}
    <TextInput accessibilityLabel="Mensaje para Prometeo" multiline value={message} onChangeText={setMessage} placeholder="Ej. Proyecto nuevo de pintura, inicio 16/03/2026, 3 semanas, monto 8500 USD" placeholderTextColor={theme.colors.muted} style={styles.input} />
    <Pressable accessibilityRole="button" accessibilityLabel="Enviar mensaje" onPress={() => void sendText(message.trim())} disabled={!message.trim() || loading} style={[styles.button, (!message.trim() || loading) && styles.disabled]}>{loading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>Consultar a Prometeo</Text>}</Pressable>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {result ? <PrometeoReply response={result.response} styles={styles} /> : null}
    {result?.proposedActions?.length ? <Text style={styles.notice}>Hay acciones propuestas; revísalas antes de ejecutarlas.</Text> : null}
  </ScrollView>;
}
function suggestionLanguage(): "es" | "en" {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("en") ? "en" : "es";
  } catch {
    return "es";
  }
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
function buildStyles(theme: ReturnType<typeof useTheme>) { return StyleSheet.create({ container: { padding: theme.spacing.lg, gap: theme.spacing.md }, hero: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, title: { color: theme.colors.ink, fontSize: 24, fontWeight: "800" }, subtitle: { color: theme.colors.muted, lineHeight: 20, marginTop: theme.spacing.xs }, input: { minHeight: 110, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: theme.spacing.md, color: theme.colors.ink, backgroundColor: theme.colors.surface, textAlignVertical: "top" }, button: { backgroundColor: theme.colors.brand, borderRadius: theme.radius.md, minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: theme.spacing.lg }, disabled: { opacity: 0.5 }, buttonText: { color: "#ffffff", fontWeight: "800" }, error: { color: theme.colors.error }, response: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, responseLabel: { color: theme.colors.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase" }, responseText: { color: theme.colors.ink, lineHeight: 22, marginTop: theme.spacing.sm }, web: { height: 560, marginTop: theme.spacing.sm, backgroundColor: "transparent" }, notice: { color: theme.colors.warn, marginTop: theme.spacing.md, fontWeight: "700" }, chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }, chip: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: 99, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, backgroundColor: theme.colors.surface }, chipText: { color: theme.colors.ink, fontSize: 13, fontWeight: "700" } }); }
