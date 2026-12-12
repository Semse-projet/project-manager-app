"use client";

import { createElement, type CSSProperties, type ReactNode } from "react";
import { parsePrometeoHtml, presentPrometeoReply, PROMETEO_RESPONSIVE_CSS, shouldRenderPrometeoHtml, type PrometeoHtmlNode } from "@semse/shared/prometeo-html";
import { MarkdownLite } from "./MarkdownLite";

function renderNode(node: PrometeoHtmlNode, key: number): ReactNode {
  if (node.type === "text") return node.text;
  const children = node.tag === "br" ? undefined : node.children.map((child, index) => renderNode(child, index));
  return createElement(node.tag, { key, style: node.style as CSSProperties }, children);
}

/** HTML de Prometeo se pinta como árbol React (la misma idea que MarkdownLite: sin innerHTML). El resto sigue en MarkdownLite. */
export function AssistantReply({ text }: { text: string }) {
  const safe = presentPrometeoReply(text);
  if (!shouldRenderPrometeoHtml(safe)) return <MarkdownLite text={safe} />;
  return (
    <div className="prometeo-reply">
      <style>{PROMETEO_RESPONSIVE_CSS}</style>
      {parsePrometeoHtml(safe).map((node, index) => renderNode(node, index))}
    </div>
  );
}
