"use client";

import { createElement, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { parsePrometeoHtml, PROMETEO_RESPONSIVE_CSS, shouldRenderPrometeoHtml, type PrometeoHtmlNode } from "@semse/shared/prometeo-html";
import { canonicalPrometeoMessage, decoratePrometeoReply, nextStreamCursor, shouldAnimateReply, streamingPresent } from "@semse/shared/prometeo-message";
import { useLanguage } from "../../../lib/language-context";
import { MarkdownLite } from "./MarkdownLite";
import { PrometeoCopyAsMenu } from "./PrometeoCopyAsMenu";
import { writePrometeoClipboard } from "./prometeo-clipboard";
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
        <button type="button" aria-label={copyLabel} onClick={() => onCopy(plain)} style={copyButtonStyle}>{copyLabel}</button>
      </div>
    );
  }
  return createElement(node.tag, { key, ...painted }, children);
}

const copyButtonStyle: CSSProperties = {
  border: "1px solid var(--border)",
  background: "var(--raised)",
  color: "var(--ink)",
  borderRadius: 99,
  padding: "4px 10px",
  fontWeight: 700,
  fontSize: 12,
  cursor: "pointer",
  width: "fit-content",
};

/** HTML de Prometeo se pinta como árbol React (la misma idea que MarkdownLite: sin innerHTML). El resto sigue en MarkdownLite. */
export function AssistantReply({
  text,
  interactive = true,
  copyMenu = true,
}: {
  text: string;
  interactive?: boolean;
  /** El panel unificado pinta el menú en la fila de acciones; otras superficies lo conservan aquí. */
  copyMenu?: boolean;
}) {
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

  function copyBlock(value: string) {
    void writePrometeoClipboard(value).then(() => setCopied("block"));
  }

  const body = html
    ? (
      <div className="prometeo-reply">
        <style>{`${PROMETEO_RESPONSIVE_CSS}\n${PROMETEO_REPLY_THEME_CSS}`}</style>
        {parsePrometeoHtml(display).map((node, index) => renderNode(node, index, interactive, copied === "block" ? t("prometeo.copy.done") : t("prometeo.copy.block"), copyBlock))}
      </div>
    )
    : (
      <MarkdownLite
        text={display}
        onCopyCode={interactive ? copyBlock : undefined}
        copyLabel={copied === "block" ? t("prometeo.copy.done") : t("prometeo.copy.block")}
      />
    );

  if (!interactive || !message || !copyMenu) return body;

  return (
    <div>
      {body}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
        <PrometeoCopyAsMenu text={text} />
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

export function StreamingAssistantReply({
  text,
  animate,
  onSettled,
  copyMenu = true,
}: {
  text: string;
  animate?: boolean;
  onSettled?: () => void;
  copyMenu?: boolean;
}) {
  const { shown, done } = useStreamedReply(text, Boolean(animate));
  useEffect(() => {
    if (done) onSettled?.();
  }, [done, onSettled]);
  return <AssistantReply text={done ? text : shown} interactive={done} copyMenu={copyMenu} />;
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
