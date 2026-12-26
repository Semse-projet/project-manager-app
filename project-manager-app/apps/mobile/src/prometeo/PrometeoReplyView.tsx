import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { parsePrometeoHtml, type PrometeoHtmlNode } from "@semse/shared/prometeo-html";
import { canonicalPrometeoMessage } from "@semse/shared/prometeo-message";
import { prometeoT, type PrometeoLang } from "../i18n/prometeo-catalog";
import type { Theme } from "../theme/theme";
import { nativePrometeoStyle } from "./native-style";
import { fieldModeTextMetrics } from "./field-mode";

export function PrometeoReplyView({
  response,
  theme,
  lang,
  onCopy,
  onOpen,
  fieldMode = false,
}: {
  response: string;
  theme: Theme;
  lang: PrometeoLang;
  onCopy: (value: string) => void;
  onOpen: (href: string) => void;
  fieldMode?: boolean;
}) {
  const message = canonicalPrometeoMessage(response);
  return (
    <View>
      {message.html
        ? renderHtmlNodes(parsePrometeoHtml(message.display), theme, lang, onCopy, onOpen, fieldMode)
        : <LinkedText text={message.plain} theme={theme} onOpen={onOpen} fieldMode={fieldMode} />}
    </View>
  );
}

function renderHtmlNodes(
  nodes: PrometeoHtmlNode[],
  theme: Theme,
  lang: PrometeoLang,
  onCopy: (value: string) => void,
  onOpen: (href: string) => void,
  fieldMode: boolean,
): ReactNode {
  return nodes.map((node, index) => renderHtmlNode(node, index, theme, lang, onCopy, onOpen, fieldMode));
}

function renderHtmlNode(
  node: PrometeoHtmlNode,
  key: number,
  theme: Theme,
  lang: PrometeoLang,
  onCopy: (value: string) => void,
  onOpen: (href: string) => void,
  fieldMode: boolean,
): ReactNode {
  const metrics = fieldModeTextMetrics(fieldMode);
  if (node.type === "text") {
    return <Text key={key} style={{ color: theme.colors.ink, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight }}>{node.text}</Text>;
  }
  if (node.tag === "br") return <Text key={key}>{"\n"}</Text>;
  const painted = nativePrometeoStyle(node.style, theme.colors);
  const children = renderHtmlNodes(node.children, theme, lang, onCopy, onOpen, fieldMode);
  if (node.tag === "a" && node.href) {
    const href = node.href;
    return <Text key={key} style={[{ color: theme.colors.brand, fontWeight: "700", fontSize: metrics.fontSize }, painted]} onPress={() => onOpen(href)}>{children}</Text>;
  }
  if (node.tag === "pre") {
    const plain = nodeText(node);
    return (
      <View key={key} style={[{ backgroundColor: theme.colors.raised, borderRadius: theme.radius.md, padding: theme.spacing.sm }, painted]}>
        <Text style={{ color: theme.colors.ink, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight }}>{plain}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={prometeoT(lang, "prometeo.copy.block")}
          onPress={() => onCopy(plain)}
          style={fieldMode ? { minHeight: 48, minWidth: 48, justifyContent: "center" } : undefined}
        >
          <Text style={{ color: theme.colors.brand, fontWeight: "700", marginTop: 6, fontSize: fieldMode ? 16 : 14 }}>{prometeoT(lang, "prometeo.copy.block")}</Text>
        </Pressable>
      </View>
    );
  }
  if (node.tag === "table") return <View key={key}>{renderLabeledTable(node, theme, fieldMode)}</View>;
  if (node.tag === "h2" || node.tag === "strong") {
    return <Text key={key} style={[{ color: theme.colors.ink, fontWeight: "800", fontSize: metrics.fontSize, lineHeight: metrics.lineHeight }, painted]}>{children}</Text>;
  }
  if (node.tag === "li") {
    return (
      <View key={key} style={{ flexDirection: "row", gap: 6, marginTop: 4 }}>
        <Text style={{ color: theme.colors.ink, fontSize: metrics.fontSize }}>•</Text>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    );
  }
  if (node.tag === "span" || node.tag === "em" || node.tag === "p") {
    return <Text key={key} style={[{ color: theme.colors.ink, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight }, painted, node.tag === "em" ? { fontStyle: "italic" } : null]}>{children}</Text>;
  }
  return <View key={key} style={[{ marginBottom: 8 }, painted]}>{children}</View>;
}

export function renderLabeledTable(table: Extract<PrometeoHtmlNode, { type: "element" }>, theme: Theme, fieldMode = false): ReactNode {
  const rows: PrometeoHtmlNode[][] = [];
  const walk = (node: PrometeoHtmlNode) => {
    if (node.type !== "element") return;
    if (node.tag === "tr") {
      rows.push(node.children.filter((child): child is Extract<PrometeoHtmlNode, { type: "element" }> => child.type === "element" && (child.tag === "th" || child.tag === "td")));
      return;
    }
    node.children.forEach(walk);
  };
  walk(table);
  if (rows.length === 0) return null;
  return (
    <ScrollView horizontal nestedScrollEnabled style={{ marginTop: 8 }}>
      <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, overflow: "hidden" }}>
        {rows.map((row, rowIndex) => (
          <View
            key={rowIndex}
            style={{
              flexDirection: "row",
              backgroundColor: rowIndex === 0 ? theme.colors.brandFill : rowIndex % 2 === 0 ? theme.colors.raised : theme.colors.surface,
            }}
          >
            {row.map((cell, cellIndex) => (
              <View
                key={cellIndex}
                style={{
                  minWidth: 96,
                  paddingVertical: 8,
                  paddingHorizontal: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: theme.colors.border,
                }}
              >
                <Text style={{ color: rowIndex === 0 ? "#ffffff" : theme.colors.ink, fontWeight: rowIndex === 0 ? "800" : "500", fontSize: fieldMode ? 16 : 13 }}>
                  {nodeText(cell).replace(/\s+/g, " ").trim()}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function nodeText(node: PrometeoHtmlNode): string {
  if (node.type === "text") return node.text;
  return node.children.map(nodeText).join(node.tag === "br" ? "\n" : "");
}

function LinkedText({ text, theme, onOpen, fieldMode }: { text: string; theme: Theme; onOpen: (href: string) => void; fieldMode: boolean }) {
  const metrics = fieldModeTextMetrics(fieldMode);
  const parts = text.split(/(https?:\/\/[^\s)]+|\/jobs\/[A-Za-z0-9_-]+)/g);
  return (
    <Text style={{ color: theme.colors.ink, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight }}>
      {parts.map((part, index) => (
        /^https?:\/\//.test(part) || part.startsWith("/jobs/")
          ? <Text key={index} style={{ color: theme.colors.brand, fontWeight: "700", fontSize: metrics.fontSize }} onPress={() => onOpen(part)}>{part}</Text>
          : <Text key={index}>{part}</Text>
      ))}
    </Text>
  );
}
