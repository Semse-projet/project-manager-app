import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { WebView } from "react-native-webview";
import { presentPrometeoReply, prometeoHtmlToPlain, shouldRenderPrometeoHtml } from "@semse/shared/prometeo-html";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { chatWithPrometeo, submitPrometeoFeedback, type PrometeoChatResponse } from "../../api/prometeo";
import { useTheme } from "../../theme/theme";
import type { WorkerMoreStackParamList } from "../../navigation/types";

type Props = NativeStackScreenProps<WorkerMoreStackParamList, "Prometeo">;
export default function PrometeoScreen(_props: Props) {
  const theme = useTheme(); const styles = buildStyles(theme);
  const [message, setMessage] = useState(""); const [prompt, setPrompt] = useState(""); const [result, setResult] = useState<PrometeoChatResponse | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false); const [thanks, setThanks] = useState(false); const [note, setNote] = useState("");
  const lang = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("en") ? "en" : "es";
  const copy = lang === "en"
    ? { up: "Helpful", down: "Not helpful", comment: "Comment (optional)", send: "Send", thanks: "Thanks, it was saved." }
    : { up: "Útil", down: "No útil", comment: "Comentario (opcional)", send: "Enviar", thanks: "Gracias, quedó registrado." };
  const send = async () => { const trimmed = message.trim(); if (!trimmed || loading) return; setLoading(true); setError(null); setThanks(false); try { setResult(await chatWithPrometeo({ message: trimmed, agentId: "prometeo" })); setPrompt(trimmed); setMessage(""); } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo contactar a Prometeo."); } finally { setLoading(false); } };
  const rate = async (rating: "up" | "down") => { if (!result) return; await submitPrometeoFeedback({ rating, prompt, response: result.response, comment: note, model: undefined }); setThanks(true); };
  return <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
    <View style={styles.hero}><Text style={styles.title}>Prometeo</Text><Text style={styles.subtitle}>Asistente de obra: cronograma de hitos, riesgos y mensajes al cliente. Las acciones sensibles siguen requiriendo tu aprobación.</Text></View>
    <TextInput accessibilityLabel="Mensaje para Prometeo" multiline value={message} onChangeText={setMessage} placeholder="Ej. Proyecto nuevo de pintura, inicio 16/03/2026, 3 semanas, monto 8500 USD" placeholderTextColor={theme.colors.muted} style={styles.input} />
    <Pressable accessibilityRole="button" accessibilityLabel="Enviar mensaje" onPress={() => void send()} disabled={!message.trim() || loading} style={[styles.button, (!message.trim() || loading) && styles.disabled]}>{loading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.buttonText}>Consultar a Prometeo</Text>}</Pressable>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {result ? <PrometeoReply response={result.response} styles={styles} /> : null}
    {result && !thanks ? <View style={styles.hero}>
      <Pressable accessibilityRole="button" accessibilityLabel={copy.up} onPress={() => void rate("up")}><Text style={styles.link}>{copy.up}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={copy.down} onPress={() => void rate("down")}><Text style={styles.link}>{copy.down}</Text></Pressable>
      <TextInput accessibilityLabel={copy.comment} value={note} onChangeText={setNote} placeholder={copy.comment} placeholderTextColor={theme.colors.muted} style={styles.input} />
    </View> : null}
    {thanks ? <Text style={styles.notice}>{copy.thanks}</Text> : null}
    {result?.proposedActions?.length ? <Text style={styles.notice}>Hay acciones propuestas; revísalas antes de ejecutarlas.</Text> : null}
  </ScrollView>;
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
function buildStyles(theme: ReturnType<typeof useTheme>) { return StyleSheet.create({ container: { padding: theme.spacing.lg, gap: theme.spacing.md }, hero: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, title: { color: theme.colors.ink, fontSize: 24, fontWeight: "800" }, subtitle: { color: theme.colors.muted, lineHeight: 20, marginTop: theme.spacing.xs }, input: { minHeight: 110, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: theme.spacing.md, color: theme.colors.ink, backgroundColor: theme.colors.surface, textAlignVertical: "top" }, button: { backgroundColor: theme.colors.brand, borderRadius: theme.radius.md, minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: theme.spacing.lg }, disabled: { opacity: 0.5 }, buttonText: { color: "#ffffff", fontWeight: "800" }, error: { color: theme.colors.error }, response: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: theme.colors.border }, responseLabel: { color: theme.colors.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase" }, responseText: { color: theme.colors.ink, lineHeight: 22, marginTop: theme.spacing.sm }, web: { height: 560, marginTop: theme.spacing.sm, backgroundColor: "transparent" }, notice: { color: theme.colors.warn, marginTop: theme.spacing.md, fontWeight: "700" }, link: { color: theme.colors.brand, fontWeight: "700", marginTop: theme.spacing.sm } }); }
