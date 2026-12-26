import { useState } from "react";
import { Pressable, Share, Text, View } from "react-native";
import { canonicalPrometeoMessage, prometeoCopyText, type PrometeoCopyFormat } from "@semse/shared/prometeo-message";
import { prometeoT, type PrometeoLang } from "../i18n/prometeo-catalog";
import type { Theme } from "../theme/theme";

const FORMATS: PrometeoCopyFormat[] = ["plain", "markdown", "whatsapp", "email"];

const FORMAT_KEYS = {
  plain: "prometeo.copy.plain",
  markdown: "prometeo.copy.markdown",
  whatsapp: "prometeo.copy.whatsapp",
  email: "prometeo.copy.email",
} as const;

export function PrometeoCopyAsMenu({
  text,
  lang,
  theme,
  fieldMode = false,
}: {
  text: string;
  lang: PrometeoLang;
  theme: Theme;
  fieldMode?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = prometeoT(lang, "prometeo.copy.as");

  const shareFormat = (format: PrometeoCopyFormat) => {
    const message = canonicalPrometeoMessage(text);
    const payload = format === "email" ? message.plain : prometeoCopyText(message, format);
    if (payload.trim()) void Share.share({ message: payload });
    setOpen(false);
  };

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={{
          borderWidth: fieldMode ? 2 : 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.raised,
          borderRadius: 8,
          paddingHorizontal: fieldMode ? 14 : 10,
          paddingVertical: fieldMode ? 12 : 6,
          minHeight: fieldMode ? 48 : undefined,
          minWidth: fieldMode ? 48 : undefined,
          justifyContent: "center",
        }}
      >
        <Text style={{ color: theme.colors.ink, fontSize: fieldMode ? 16 : 12, fontWeight: "700" }}>{label}</Text>
      </Pressable>
      {open ? (
        <View
          accessibilityRole="menu"
          accessibilityLabel={prometeoT(lang, "prometeo.copy.menu")}
          style={{
            marginTop: 6,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface,
            borderRadius: 10,
            padding: 4,
            gap: 2,
          }}
        >
          {FORMATS.map((format) => (
            <Pressable
              key={format}
              accessibilityRole="menuitem"
              accessibilityLabel={prometeoT(lang, FORMAT_KEYS[format])}
              onPress={() => shareFormat(format)}
              style={{
                borderRadius: 8,
                paddingVertical: fieldMode ? 12 : 7,
                paddingHorizontal: 10,
                minHeight: fieldMode ? 48 : undefined,
                justifyContent: "center",
              }}
            >
              <Text style={{ color: theme.colors.ink, fontSize: fieldMode ? 16 : 12, fontWeight: "700" }}>
                {prometeoT(lang, FORMAT_KEYS[format])}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
