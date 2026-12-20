"use client";

import { createElement, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { parsePrometeoHtml, PROMETEO_RESPONSIVE_CSS, shouldRenderPrometeoHtml, type PrometeoHtmlNode } from "@semse/shared/prometeo-html";
import { canonicalPrometeoMessage, decoratePrometeoReply, nextStreamCursor, prometeoCopyText, shouldAnimateReply, streamingPresent, type PrometeoCopyFormat } from "@semse/shared/prometeo-message";
import { useLanguage } from "../../../lib/language-context";
import { MarkdownLite } from "./MarkdownLite";
import { PROMETEO_REPLY_THEME_CSS, prometeoReplyPart, themePrometeoReplyStyle } from "./prometeo-reply-theme";

function textOf(node: PrometeoHtmlNode): string {
  if (node.type === "text") return node.text;
  return node.children.map(textOf).join("");
}

function replyPaint(node: Extract<PrometeoHtmlNode, { type: "element" }>) {
  const part = prometeoReplyPart(node.tag, node.style, textOf(node));
  return {
    style: themePrometeoReplyStyle(node.style) as CSSProperties,
    ...(part ? { "data-prometeo-part": part } : {}),
  };
}

function renderNode(node: PrometeoHtmlNode, key: number, interactive: boolean, copyLabel: string, onCopy: (value: string) => void): ReactNode {
  if (node.type === "text") return node.text;
  const children = node.tag === "br" ? undefined : node.children.map((child, index) => renderNode(child, index, interactive, copyLabel, onCopy));
  const painted = replyPaint(node);
  if (node.tag === "a" && node.href) {
    const internal = node.href.startsWith("/");
    return createElement("a", {
      key,
      href: node.href,
      ...(internal ? {} : { target: "_blank", rel: "noopener noreferrer" }),
      ...painted,
      style: { color: "var(--brand-dark)", textDecoration: "underline", ...painted.style } as CSSProperties,
    }, children);
  }
  if (node.tag === "pre" && interactive) {
    const plain = textOf(node);
    return (
      <div key={key} style={{ display: "grid", gap: 6 }}>
        {createElement("pre", painted, children)}
        <button type="button" onClick={() => onCopy(plain)} style={copyButtonStyle}>{copyLabel}</button>
      </div>
    );
  }
  return createElement(node.tag, { key, ...painted }, children);
}

const copyButtonStyle: CSSProperties = {
  border: "1px solid rgba(127,127,127,0.35)",
  background: "transparent",
  color: "inherit",
  borderRadius: 99,
  padding: "4px 10px",
  fontWeight: 700,
  fontSize: 12,
  cursor: "pointer",
  width: "fit-content",
};

async function writeClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

/** HTML de Prometeo se pinta como árbol React (la misma idea que MarkdownLite: sin innerHTML). El resto sigue en MarkdownLite. */
export function AssistantReply({ text, interactive = true }: { text: string; interactive?: boolean }) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState<string | null>(null);
  const display = decoratePrometeoReply(text);
  const html = shouldRenderPrometeoHtml(display);
  const message = interactive ? canonicalPrometeoMessage(text) : null;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function copy(format: PrometeoCopyFormat | "block", value?: string) {
    const payload = format === "block" ? (value ?? "") : message ? prometeoCopyText(message, format) : "";
    void writeClipboard(payload).then(() => setCopied(format === "block" ? "block" : format));
  }

  const body = html
    ? (
      <div className="prometeo-reply">
        <style>{`${PROMETEO_RESPONSIVE_CSS}\n${PROMETEO_REPLY_THEME_CSS}`}</style>
        {parsePrometeoHtml(display).map((node, index) => renderNode(node, index, interactive, copied === "block" ? t("prometeo.copy.done") : t("prometeo.copy.block"), (value) => copy("block", value)))}
      </div>
    )
    : (
      <MarkdownLite
        text={display}
        onCopyCode={interactive ? (value) => copy("block", value) : undefined}
        copyLabel={copied === "block" ? t("prometeo.copy.done") : t("prometeo.copy.block")}
      />
    );

  if (!interactive || !message) return body;

  const formats: Array<{ id: PrometeoCopyFormat; label: string }> = [
    { id: "plain", label: t("prometeo.copy.plain") },
    { id: "markdown", label: t("prometeo.copy.markdown") },
    { id: "whatsapp", label: t("prometeo.copy.whatsapp") },
    { id: "email", label: t("prometeo.copy.email") },
  ];
  return (
    <div>
      {body}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
        {formats.map((format) => (
          <button key={format.id} type="button" onClick={() => copy(format.id)} style={copyButtonStyle}>
            {copied === format.id ? t("prometeo.copy.done") : format.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function useStreamedReply(text: string, active: boolean): { shown: string; done: boolean } {
  const [cursor, setCursor] = useState(() => (!active || !shouldAnimateReply(text) ? text.length : 0));
  useEffect(() => {
    if (!active || !shouldAnimateReply(text)) {
      setCursor(text.length);
      return;
    }
    let position = 0;
    let frame = 0;
    const step = () => {
      position = nextStreamCursor(text, position);
      setCursor(position);
      if (position < text.length) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [active, text]);
  if (!active || cursor >= text.length) return { shown: text, done: true };
  return { shown: streamingPresent(text.slice(0, cursor)), done: false };
}

export function StreamingAssistantReply({ text, animate, onSettled }: { text: string; animate?: boolean; onSettled?: () => void }) {
  const { shown, done } = useStreamedReply(text, Boolean(animate));
  useEffect(() => {
    if (done) onSettled?.();
  }, [done, onSettled]);
  return <AssistantReply text={done ? text : shown} interactive={done} />;
}

export function ThinkingDots({ label }: { label: string }) {
  return (
    <span role="status" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <style>{`@keyframes prometeo-dot{0%,80%,100%{opacity:.25}40%{opacity:1}}`}</style>
      {label}
      {[0, 1, 2].map((dot) => (
        <span key={dot} aria-hidden style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor", display: "inline-block", animation: `prometeo-dot 1.2s ${dot * 0.15}s infinite` }} />
      ))}
    </span>
  );
}
