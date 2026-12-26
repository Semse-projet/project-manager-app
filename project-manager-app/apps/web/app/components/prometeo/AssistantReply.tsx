"use client";

import { createElement, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { parsePrometeoHtml, PROMETEO_RESPONSIVE_CSS, shouldRenderPrometeoHtml, type PrometeoHtmlNode } from "@semse/shared/prometeo-html";
import { canonicalPrometeoMessage, decoratePrometeoReply } from "@semse/shared/prometeo-message";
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

const APPEAR_CSS = `
@keyframes prometeo-reply-appear {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}
.prometeo-reply-appear {
  animation: prometeo-reply-appear 180ms ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .prometeo-reply-appear { animation: none; }
  .prometeo-thinking-dot { animation: none !important; opacity: 0.7; }
}
`;

/** Pinta el cuerpo completo. La API entrega el JSON entero; no hay recorte por fotograma. */
export function AppearingAssistantReply({
  text,
  appear,
  onSettled,
  copyMenu = true,
}: {
  text: string;
  appear?: boolean;
  onSettled?: () => void;
  copyMenu?: boolean;
}) {
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;
  useEffect(() => {
    if (!appear) return;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    if (reduce) {
      settledRef.current?.();
      return;
    }
    const timer = window.setTimeout(() => settledRef.current?.(), 220);
    return () => window.clearTimeout(timer);
  }, [appear]);

  return (
    <div
      className={appear ? "prometeo-reply-appear" : undefined}
      onAnimationEnd={(event) => {
        if (appear && event.target === event.currentTarget) settledRef.current?.();
      }}
    >
      <style>{APPEAR_CSS}</style>
      <AssistantReply text={text} interactive copyMenu={copyMenu} />
    </div>
  );
}

export function ThinkingDots({ label }: { label: string }) {
  return (
    <span role="status" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <style>{`@keyframes prometeo-dot{0%,80%,100%{opacity:.25}40%{opacity:1}}${APPEAR_CSS}`}</style>
      {label}
      {[0, 1, 2].map((dot) => (
        <span key={dot} className="prometeo-thinking-dot" aria-hidden style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor", display: "inline-block", animation: `prometeo-dot 1.2s ${dot * 0.15}s infinite` }} />
      ))}
    </span>
  );
}
