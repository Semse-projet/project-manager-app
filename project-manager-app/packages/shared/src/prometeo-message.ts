/**
 * Formato canónico de un mensaje de Prometeo.
 * Web, móvil y la copia (texto, Markdown, WhatsApp, email) salen de aquí.
 * El generador de PDF no se toca: recibe `plain`, que ya no trae etiquetas.
 */
import {
  escapeHtml,
  parsePrometeoHtml,
  presentPrometeoReply,
  safePrometeoHref,
  shouldRenderPrometeoHtml,
  type PrometeoHtmlNode,
} from "./prometeo-html.js";

export type PrometeoCopyFormat = "plain" | "markdown" | "whatsapp" | "email";

type Span = { text: string; bold?: boolean; italic?: boolean; href?: string };
type Block =
  | { kind: "p"; spans: Span[] }
  | { kind: "h"; spans: Span[] }
  | { kind: "list"; ordered: boolean; items: Span[][] }
  | { kind: "table"; header: string[]; rows: string[][] }
  | { kind: "pre"; text: string };

export type PrometeoCanonicalMessage = {
  /** Texto listo para pintar (HTML saneado o Markdown con enlaces). */
  display: string;
  html: boolean;
  plain: string;
  markdown: string;
  whatsapp: string;
  emailHtml: string;
  /** Contenido de cada `<pre>`, para el botón de un clic. */
  copyBlocks: string[];
};

const JOB_ID = String.raw`(?:c[a-z0-9]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})`;
const JOB_MENTION = new RegExp(String.raw`\b(job(?:Id)?|trabajo)\b(\s*[#:=]?\s*)(${JOB_ID})\b`, "gi");
const JOB_PATH = /(?:^|[\s(])(\/(?:client\/jobs|worker\/jobs|jobs)\/[A-Za-z0-9_-]+)/g;
const BARE_URL = /https?:\/\/[^\s<>"')\]]+/gi;

export function canonicalPrometeoMessage(raw: string): PrometeoCanonicalMessage {
  const display = decoratePrometeoReply(raw);
  const html = shouldRenderPrometeoHtml(display);
  const blocks = html ? blocksFromHtml(parsePrometeoHtml(display)) : blocksFromMarkdown(display);
  return {
    display,
    html,
    plain: blocksToPlain(blocks),
    markdown: blocksToMarkdown(blocks),
    whatsapp: blocksToWhatsapp(blocks),
    emailHtml: blocksToEmailHtml(blocks),
    copyBlocks: blocks.filter((block): block is { kind: "pre"; text: string } => block.kind === "pre").map((block) => block.text),
  };
}

export function prometeoCopyText(message: PrometeoCanonicalMessage, format: PrometeoCopyFormat): string {
  if (format === "markdown") return message.markdown;
  if (format === "whatsapp") return message.whatsapp;
  if (format === "email") return message.emailHtml;
  return message.plain;
}

/** HTML de plantilla o Markdown, con enlaces http(s) y trabajos clicables. */
export function decoratePrometeoReply(raw: string): string {
  const safe = presentPrometeoReply(raw);
  if (shouldRenderPrometeoHtml(safe)) return linkifyHtml(safe);
  return linkifyMarkdown(safe);
}

/** Cierra un corte de stream para que tablas, listas y `<pre>` se puedan pintar sin etiquetas sueltas. */
export function streamingPresent(partial: string): string {
  if (!partial) return "";
  if (/<[a-z!/]/i.test(partial) || /(?:div|h2|table|td|th|tr|span|pre)\s+[a-z][\w-]*\s*=\s*["']?[^"'>]*$/i.test(partial)) {
    return presentPrometeoReply(partial);
  }
  return closeMarkdownPartial(partial);
}

export function shouldAnimateReply(text: string): boolean {
  return text.trim().length > 80;
}

/** Avanza el cursor sin cortar una etiqueta a la mitad. */
export function nextStreamCursor(source: string, cursor: number): number {
  if (cursor >= source.length) return source.length;
  const min = Math.min(source.length, cursor + 48);
  const max = Math.min(source.length, cursor + 180);
  const window = source.slice(min, max);
  const newline = window.lastIndexOf("\n");
  const tagEnd = window.lastIndexOf(">");
  let cut = newline >= 0 ? min + newline + 1 : tagEnd >= 0 ? min + tagEnd + 1 : max;
  const lastOpen = source.lastIndexOf("<", cut - 1);
  const lastClose = source.lastIndexOf(">", cut - 1);
  if (lastOpen > lastClose) {
    const close = source.indexOf(">", cut);
    if (close !== -1 && close - cut < 160) cut = close + 1;
  }
  return Math.max(cut, Math.min(source.length, cursor + 1));
}

/** El visor sigue el final solo si el usuario no se alejó hacia arriba. */
export function shouldFollowTranscript(distanceFromBottom: number, threshold = 72): boolean {
  return distanceFromBottom <= threshold;
}

/** Id de trabajo solo en una ruta interna. Una URL absoluta, aunque contenga `/jobs/`, no cuenta. */
export function prometeoJobIdFromHref(href: string): string | null {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const match = /^\/(?:client\/jobs|worker\/jobs|jobs)\/([^/?#]+)/.exec(href);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function closeMarkdownPartial(source: string): string {
  const lines = source.split("\n");
  const last = lines[lines.length - 1] ?? "";
  if (/^\s*\|/.test(last) && !/\|\s*$/.test(last)) {
    lines[lines.length - 1] = `${last.trimEnd()} |`;
  }
  let next = lines.join("\n");
  const fences = next.match(/```/g)?.length ?? 0;
  if (fences % 2 === 1) next += "\n```";
  return next;
}

function linkifyMarkdown(source: string): string {
  const masks: string[] = [];
  let fence = false;
  const lines = source.split("\n").map((line) => {
    if (/^\s*```/.test(line)) {
      fence = !fence;
      return line;
    }
    if (fence) return line;
    const masked = line.replace(/`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)/g, (token) => {
      masks.push(token);
      return `\u0000${masks.length - 1}\u0000`;
    });
    return linkifyPlain(masked, "md");
  });
  return lines.join("\n").replace(/\u0000(\d+)\u0000/g, (_all, index: string) => masks[Number(index)] ?? "");
}

function linkifyHtml(html: string): string {
  let skip = 0;
  return html.replace(/<\/?[^>]+>|[^<]+/g, (part) => {
    if (part.startsWith("<")) {
      if (/^<(?:pre|a)\b/i.test(part)) skip += 1;
      if (/^<\/(?:pre|a)\b/i.test(part)) skip = Math.max(0, skip - 1);
      return part;
    }
    if (skip > 0) return part;
    return linkifyPlain(part, "html");
  });
}

function linkifyPlain(text: string, mode: "html" | "md"): string {
  const anchor = (href: string, label: string) => {
    const safe = safePrometeoHref(href);
    if (!safe) return label;
    if (mode === "html") return `<a href="${escapeHtml(safe)}">${label}</a>`;
    return `[${label}](${safe})`;
  };
  let next = text.replace(JOB_PATH, (full, path: string) => {
    const safe = safePrometeoHref(path);
    if (!safe) return full;
    const lead = full.slice(0, full.length - path.length);
    return `${lead}${anchor(safe, path)}`;
  });
  next = next.replace(BARE_URL, (url) => {
    const trimmed = url.replace(/[.,;:!?]+$/, "");
    const tail = url.slice(trimmed.length);
    const decoded = trimmed.replace(/&amp;/g, "&");
    const linked = anchor(decoded, mode === "html" ? trimmed : decoded);
    return linked === decoded ? `${trimmed}${tail}` : `${linked}${tail}`;
  });
  const generated: string[] = [];
  const masked = next.replace(mode === "html" ? /<a\b[^>]*>[\s\S]*?<\/a>/gi : /\[[^\]]*\]\([^)\s]+\)/g, (token) => {
    generated.push(token);
    return `\u0001${generated.length - 1}\u0001`;
  });
  const mentioned = masked.replace(JOB_MENTION, (_all, word: string, gap: string, id: string) => `${word}${gap}${anchor(`/jobs/${id}`, id)}`);
  return mentioned.replace(/\u0001(\d+)\u0001/g, (_all, index: string) => generated[Number(index)] ?? "");
}

function blocksFromHtml(nodes: PrometeoHtmlNode[]): Block[] {
  const blocks: Block[] = [];
  let paragraph: Span[] = [];
  const flush = () => {
    const spans = paragraph.filter((span) => span.text.length > 0);
    paragraph = [];
    if (spans.length > 0) blocks.push({ kind: "p", spans });
  };
  const visit = (node: PrometeoHtmlNode, marks: { bold?: boolean; italic?: boolean; href?: string }) => {
    if (node.type === "text") {
      if (node.text) paragraph.push({ text: node.text, ...marks });
      return;
    }
    const tag = node.tag;
    if (tag === "br") {
      paragraph.push({ text: "\n", ...marks });
      return;
    }
    if (tag === "pre") {
      flush();
      blocks.push({ kind: "pre", text: textOf(node) });
      return;
    }
    if (tag === "h2") {
      flush();
      blocks.push({ kind: "h", spans: collectSpans(node, marks) });
      return;
    }
    if (tag === "ul" || tag === "ol") {
      flush();
      const items = node.children
        .filter((child): child is Extract<PrometeoHtmlNode, { type: "element" }> => child.type === "element" && child.tag === "li")
        .map((item) => collectSpans(item, marks));
      blocks.push({ kind: "list", ordered: tag === "ol", items });
      return;
    }
    if (tag === "table") {
      flush();
      blocks.push(tableBlock(node));
      return;
    }
    const next = tag === "strong"
      ? { ...marks, bold: true }
      : tag === "em"
        ? { ...marks, italic: true }
        : tag === "a" && node.href
          ? { ...marks, href: node.href }
          : marks;
    if (tag === "div" || tag === "p") {
      flush();
      for (const child of node.children) visit(child, next);
      flush();
      return;
    }
    for (const child of node.children) visit(child, next);
  };
  for (const node of nodes) visit(node, {});
  flush();
  return blocks;
}

function tableBlock(table: Extract<PrometeoHtmlNode, { type: "element" }>): Block {
  const rows: string[][] = [];
  const walk = (node: PrometeoHtmlNode) => {
    if (node.type !== "element") return;
    if (node.tag === "tr") {
      const cells = node.children
        .filter((child): child is Extract<PrometeoHtmlNode, { type: "element" }> => child.type === "element" && (child.tag === "td" || child.tag === "th"))
        .map((cell) => textOf(cell).replace(/\s+/g, " ").trim());
      if (cells.length > 0) rows.push(cells);
      return;
    }
    for (const child of node.children) walk(child);
  };
  walk(table);
  return { kind: "table", header: rows[0] ?? [], rows: rows.slice(1) };
}

function collectSpans(node: PrometeoHtmlNode, marks: { bold?: boolean; italic?: boolean; href?: string }): Span[] {
  const spans: Span[] = [];
  const visit = (current: PrometeoHtmlNode, active: { bold?: boolean; italic?: boolean; href?: string }) => {
    if (current.type === "text") {
      if (current.text) spans.push({ text: current.text, ...active });
      return;
    }
    const next = current.tag === "strong"
      ? { ...active, bold: true }
      : current.tag === "em"
        ? { ...active, italic: true }
        : current.tag === "a" && current.href
          ? { ...active, href: current.href }
          : active;
    if (current.tag === "br") {
      spans.push({ text: "\n", ...active });
      return;
    }
    for (const child of current.children) visit(child, next);
  };
  visit(node, marks);
  return spans;
}

function textOf(node: PrometeoHtmlNode): string {
  if (node.type === "text") return node.text;
  return node.children.map(textOf).join(node.tag === "br" ? "\n" : "");
}

function blocksFromMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: "p", spans: spansFromMarkdown(paragraph.join(" ")) });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index] ?? "")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      blocks.push({ kind: "pre", text: code.join("\n") });
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "h", spans: spansFromMarkdown(heading[2] ?? "") });
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && index + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[index + 1] ?? "")) {
      flush();
      const header = splitRow(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index] ?? "")) {
        rows.push(splitRow(lines[index] ?? ""));
        index += 1;
      }
      index -= 1;
      blocks.push({ kind: "table", header, rows });
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flush();
      const ordered = Boolean(numbered);
      const items: Span[][] = [];
      while (index < lines.length) {
        const current = lines[index] ?? "";
        const match = ordered ? /^\s*\d+[.)]\s+(.*)$/.exec(current) : /^\s*[-*•]\s+(.*)$/.exec(current);
        if (!match) break;
        items.push(spansFromMarkdown(match[1] ?? ""));
        index += 1;
      }
      index -= 1;
      blocks.push({ kind: "list", ordered, items });
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function spansFromMarkdown(source: string): Span[] {
  const spans: Span[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*\*)/g;
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) spans.push({ text: source.slice(last, index) });
    const token = match[0];
    if (match[1]) spans.push({ text: token.slice(1, -1) });
    else if (match[2]) spans.push({ text: token.slice(2, -2), bold: true });
    else if (match[3]) {
      const split = token.indexOf("](");
      const text = token.slice(1, split);
      const href = safePrometeoHref(token.slice(split + 2, -1));
      spans.push(href ? { text, href } : { text: token });
    } else spans.push({ text: token.slice(1, -1), italic: true });
    last = index + token.length;
  }
  if (last < source.length) spans.push({ text: source.slice(last) });
  return spans;
}

function blocksToPlain(blocks: Block[]): string {
  return blocks.map((block) => {
    if (block.kind === "pre") return block.text;
    if (block.kind === "list") {
      return block.items.map((item, index) => `${block.ordered ? `${index + 1}. ` : "- "}${spanPlain(item)}`).join("\n");
    }
    if (block.kind === "table") return tableLines(block.header, block.rows).join("\n");
    return spanPlain(block.spans);
  }).filter((part) => part.trim().length > 0).join("\n\n").trim();
}

function blocksToMarkdown(blocks: Block[]): string {
  return blocks.map((block) => {
    if (block.kind === "pre") return `\`\`\`\n${block.text}\n\`\`\``;
    if (block.kind === "h") return `## ${spanMarkdown(block.spans)}`;
    if (block.kind === "list") {
      return block.items.map((item, index) => `${block.ordered ? `${index + 1}. ` : "- "}${spanMarkdown(item)}`).join("\n");
    }
    if (block.kind === "table") {
      const header = block.header.length > 0 ? block.header : (block.rows[0] ?? []).map((_cell, index) => `Col ${index + 1}`);
      const rows = block.header.length > 0 ? block.rows : block.rows.slice(1);
      if (header.length === 0) return "";
      const line = (cells: string[]) => `| ${cells.map((cell) => cell.replace(/\|/g, "\\|")).join(" | ")} |`;
      return [line(header), line(header.map(() => "---")), ...rows.map((row) => line(pad(row, header.length)))].join("\n");
    }
    return spanMarkdown(block.spans);
  }).filter((part) => part.trim().length > 0).join("\n\n").trim();
}

function blocksToWhatsapp(blocks: Block[]): string {
  return blocks.map((block) => {
    if (block.kind === "pre") return block.text;
    if (block.kind === "h") return `*${spanPlain(block.spans)}*`;
    if (block.kind === "list") {
      return block.items.map((item, index) => `${block.ordered ? `${index + 1}. ` : "- "}${spanWhatsapp(item)}`).join("\n");
    }
    if (block.kind === "table") return tableLines(block.header, block.rows).join("\n");
    return spanWhatsapp(block.spans);
  }).filter((part) => part.trim().length > 0).join("\n\n").trim();
}

function blocksToEmailHtml(blocks: Block[]): string {
  const body = blocks.map((block) => {
    if (block.kind === "pre") return `<pre>${escapeHtml(block.text)}</pre>`;
    if (block.kind === "h") return `<h2>${spanEmail(block.spans)}</h2>`;
    if (block.kind === "list") {
      const tag = block.ordered ? "ol" : "ul";
      return `<${tag}>${block.items.map((item) => `<li>${spanEmail(item)}</li>`).join("")}</${tag}>`;
    }
    if (block.kind === "table") {
      const head = block.header.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("");
      const rows = block.rows.map((row) => `<tr>${pad(row, block.header.length).map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
      return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
    }
    return `<p>${spanEmail(block.spans)}</p>`;
  }).join("");
  return `<div>${body}</div>`;
}

function tableLines(header: string[], rows: string[][]): string[] {
  if (rows.length === 0) return header.length > 0 ? [header.join(" · ")] : [];
  return rows.map((row) => {
    if (header.length === 0) return row.join(" · ");
    return pad(row, header.length).map((cell, index) => `${header[index] ?? ""}: ${cell}`.trim()).join(" · ");
  });
}

function pad(row: string[], width: number): string[] {
  const next = row.slice(0, Math.max(width, row.length));
  while (next.length < width) next.push("");
  return next;
}

function spanPlain(spans: Span[]): string {
  return spans.map((span) => span.href && span.href !== span.text ? `${span.text} (${span.href})` : span.text).join("").replace(/[ \t]+\n/g, "\n").trim();
}

function spanMarkdown(spans: Span[]): string {
  return spans.map((span) => {
    let text = span.text;
    if (span.bold) text = `**${text}**`;
    if (span.italic) text = `*${text}*`;
    if (span.href) text = span.text === span.href ? span.href : `[${span.text}](${span.href})`;
    return text;
  }).join("").trim();
}

function spanWhatsapp(spans: Span[]): string {
  return spans.map((span) => {
    let text = span.text;
    if (span.bold) text = `*${text}*`;
    if (span.italic) text = `_${text}_`;
    if (span.href && span.href !== span.text) text = `${span.text} ${span.href}`;
    return text;
  }).join("").replace(/[ \t]+\n/g, "\n").trim();
}

function spanEmail(spans: Span[]): string {
  return spans.map((span) => {
    let text = escapeHtml(span.text).replace(/\n/g, "<br>");
    if (span.bold) text = `<strong>${text}</strong>`;
    if (span.italic) text = `<em>${text}</em>`;
    if (span.href) text = `<a href="${escapeHtml(span.href)}">${text}</a>`;
    return text;
  }).join("");
}
