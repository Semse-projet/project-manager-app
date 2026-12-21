import { Pressable, Text, View } from "react-native";
import type { PrometeoJobCard, PrometeoJobCardAction } from "@semse/shared/prometeo-job-cards";
import { prometeoT, type PrometeoCopyKey, type PrometeoLang } from "../i18n/prometeo-catalog";
import type { Theme } from "../theme/theme";

const VERIFY = /\[(?:VERIFICAR CON CLIENTE|VERIFY WITH CLIENT)\]/;
const KIND_KEY: Record<PrometeoJobCard["kind"], PrometeoCopyKey> = {
  budget: "prometeo.jobCards.kind.budget",
  schedule: "prometeo.jobCards.kind.schedule",
  evidence: "prometeo.jobCards.kind.evidence",
  jobs: "prometeo.jobCards.kind.jobs",
};

export function PrometeoJobCards({
  cards,
  lang,
  theme,
  fieldMode,
  onOpen,
  onPdf,
  onShare,
  onMutate,
}: {
  cards: PrometeoJobCard[];
  lang: PrometeoLang;
  theme: Theme;
  fieldMode: boolean;
  onOpen: (href: string) => void;
  onPdf: (title: string) => void;
  onShare: (text: string) => void;
  onMutate: (action: Extract<PrometeoJobCardAction, { requiresConfirmation: true }>) => void;
}) {
  if (cards.length === 0) return null;
  const touch = fieldMode ? 48 : undefined;
  return (
    <View testID="prometeo-job-cards" accessibilityLabel={prometeoT(lang, "prometeo.jobCards.aria")} style={{ gap: 8, marginBottom: 8 }}>
      {cards.map((card) => (
        <View
          key={card.id}
          testID="prometeo-job-card"
          style={{ borderWidth: fieldMode ? 2 : 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, borderRadius: 12, padding: 10 }}
        >
          <Text style={{ color: theme.colors.brand, fontSize: fieldMode ? 13 : 11, fontWeight: "800", textTransform: "uppercase" }}>{prometeoT(lang, KIND_KEY[card.kind])}</Text>
          <Text style={{ color: theme.colors.ink, fontSize: fieldMode ? 18 : 16, fontWeight: "800", marginTop: 2 }}>{card.title}</Text>
          {card.facts.map((fact, index) => (
            <Text key={`${card.id}-${index}`} style={{ color: VERIFY.test(fact.value) ? theme.colors.warn : theme.colors.ink, fontSize: fieldMode ? 16 : 14, marginTop: 4 }}>
              {fact.label}: {fact.value}
            </Text>
          ))}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {card.actions.map((action) => (
              <Pressable
                key={action.id}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                testID={`prometeo-job-card-${action.kind}`}
                onPress={() => {
                  if (action.kind === "open_job") onOpen(action.href);
                  else if (action.kind === "export_pdf") onPdf(action.label);
                  else if (action.kind === "share_whatsapp") onShare(action.text);
                  else onMutate(action);
                }}
                style={{
                  minHeight: touch,
                  minWidth: touch,
                  justifyContent: "center",
                  borderWidth: fieldMode ? 2 : 1,
                  borderColor: theme.colors.border,
                  backgroundColor: action.requiresConfirmation ? theme.colors.accentDim : theme.colors.raised,
                  borderRadius: 99,
                  paddingHorizontal: 12,
                  paddingVertical: fieldMode ? 10 : 6,
                }}
              >
                <Text style={{ color: theme.colors.ink, fontWeight: "800", fontSize: fieldMode ? 16 : 13 }}>{action.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
