/**
 * PDF de Prometeo. Helvetica con WinAnsiEncoding: sin esa codificación el
 * visor usa StandardEncoding y los acentos españoles se corrompen
 * (é→Ø, á→Æ, ú→œ, ó/í desaparecen, ñ→æ).
 * Los emoji no caben en WinAnsi; se quitan en lugar de dejar un "?".
 */
import {
  parsePrometeoHtml,
  presentPrometeoReply,
  shouldRenderPrometeoHtml,
  type PrometeoHtmlNode,
} from "./prometeo-html.js";

export type PrometeoPdfLanguage = "es" | "en";

export type PrometeoPdfMessage = {
  role: "user" | "assistant";
  text: string;
  at?: Date | string | number;
};

export type PrometeoPdfInput = {
  title: string;
  body?: string;
  messages?: PrometeoPdfMessage[];
  language?: PrometeoPdfLanguage;
  exportedAt?: Date | string | number;
  timeZone?: string;
  userName?: string;
  projectName?: string;
  jobName?: string;
  jobId?: string;
};

type RGB = [number, number, number];
type FontName = "F1" | "F2" | "F3" | "F4";
type Span = { text: string; bold?: boolean; italic?: boolean; code?: boolean };
type Atom = { text: string; font: FontName; size: number };
type Block =
  | { type: "heading"; level: 1 | 2 | 3; spans: Span[] }
  | { type: "paragraph"; spans: Span[] }
  | { type: "list"; ordered: boolean; items: Span[][] }
  | { type: "table"; header: Span[][]; rows: Span[][][] }
  | { type: "pre"; text: string }
  | { type: "callout"; tone: "alert" | "info"; spans: Span[] }
  | { type: "rule" }
  | { type: "message"; role: "user" | "assistant"; at?: Date | string | number; blocks: Block[] };

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;
const CONTENT_BOTTOM = 50;
const MAX_PAGES = 40;

const NAVY: RGB = [30 / 255, 58 / 255, 138 / 255];
const BLUE: RGB = [37 / 255, 99 / 255, 235 / 255];
const ACCENT: RGB = [194 / 255, 65 / 255, 12 / 255];
const INK: RGB = [15 / 255, 23 / 255, 42 / 255];
const MUTED: RGB = [71 / 255, 85 / 255, 105 / 255];
const WHITE: RGB = [1, 1, 1];
const ZEBRA: RGB = [244 / 255, 247 / 255, 251 / 255];
const LINE: RGB = [215 / 255, 224 / 255, 234 / 255];
const ALERT_BG: RGB = [255 / 255, 247 / 255, 237 / 255];
const INFO_BG: RGB = [239 / 255, 246 / 255, 255 / 255];
const CODE_BG: RGB = [241 / 255, 245 / 255, 249 / 255];
const META_BG: RGB = [248 / 255, 250 / 255, 252 / 255];
const USER_BG: RGB = [255 / 255, 247 / 255, 237 / 255];
const PALE: RGB = [191 / 255, 219 / 255, 254 / 255];

const WINANSI_EXTRA: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
  0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
  0x017e: 0x9e, 0x0178: 0x9f,
};

const HELVETICA: Record<string, number> = {};
for (const [chars, width] of [
  [" ", 278], ["!", 278], ["\"", 355], ["#", 556], ["$", 556], ["%", 889], ["&", 667], ["'", 191],
  ["(", 333], [")", 333], ["*", 389], ["+", 584], [",", 278], ["-", 333], [".", 278], ["/", 278],
  ["0", 556], ["1", 556], ["2", 556], ["3", 556], ["4", 556], ["5", 556], ["6", 556], ["7", 556], ["8", 556], ["9", 556],
  [":", 278], [";", 278], ["<", 584], ["=", 584], [">", 584], ["?", 556], ["@", 1015],
  ["A", 667], ["B", 667], ["C", 722], ["D", 722], ["E", 667], ["F", 611], ["G", 778], ["H", 722], ["I", 278], ["J", 500],
  ["K", 667], ["L", 556], ["M", 833], ["N", 722], ["O", 778], ["P", 667], ["Q", 778], ["R", 722], ["S", 667], ["T", 611],
  ["U", 722], ["V", 667], ["W", 944], ["X", 667], ["Y", 667], ["Z", 611],
  ["a", 556], ["b", 556], ["c", 500], ["d", 556], ["e", 556], ["f", 278], ["g", 556], ["h", 556], ["i", 222], ["j", 222],
  ["k", 500], ["l", 222], ["m", 833], ["n", 556], ["o", 556], ["p", 556], ["q", 556], ["r", 333], ["s", 500], ["t", 278],
  ["u", 556], ["v", 500], ["w", 722], ["x", 500], ["y", 500], ["z", 500],
] as Array<[string, number]>) {
  HELVETICA[chars] = width;
}

const COPY = {
  es: {
    page: (current: number, total: number) => `Página ${current} de ${total}`,
    user: "Usuario",
    project: "Proyecto",
    job: "Trabajo",
    date: "Fecha",
    language: "Idioma",
    languageName: "Español",
    you: "Tú",
    assistant: "Prometeo",
    continued: "continúa",
    confidential: "Confidencial. Documento interno de SEMSE. No compartir fuera de la cuenta.",
    empty: "No hay contenido para exportar.",
    cut: "El documento se cortó por longitud.",
  },
  en: {
    page: (current: number, total: number) => `Page ${current} of ${total}`,
    user: "User",
    project: "Project",
    job: "Job",
    date: "Date",
    language: "Language",
    languageName: "English",
    you: "You",
    assistant: "Prometeo",
    continued: "continued",
    confidential: "Confidential. SEMSE internal document. Do not share outside this account.",
    empty: "There is no content to export.",
    cut: "This document was cut off because it is too long.",
  },
} as const;

const MONTHS = {
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
} as const;

const VERIFY = /\[(?:VERIFICAR CON CLIENTE|VERIFY WITH CLIENT)\]/;

function winAnsiByte(code: number): number | null {
  if (code >= 32 && code <= 126) return code;
  if (code >= 160 && code <= 255) return code;
  return WINANSI_EXTRA[code] ?? null;
}

/** Quita emoji y cualquier carácter fuera de WinAnsi. No inserta "?". */
export function sanitizePdfText(value: string): string {
  let out = "";
  for (const ch of value) {
    if (ch === "\n") {
      out += "\n";
      continue;
    }
    if (ch === "\u00a0") {
      out += " ";
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if (winAnsiByte(code) === null) continue;
    out += ch;
  }
  return out.replace(/[^\S\n]{2,}/g, " ");
}

function pdfString(value: string): string {
  let out = "";
  for (const ch of sanitizePdfText(value)) {
    if (ch === "\n") continue;
    const byte = winAnsiByte(ch.codePointAt(0) ?? 32);
    if (byte === null) continue;
    if (byte === 0x5c || byte === 0x28 || byte === 0x29) out += `\\${String.fromCharCode(byte)}`;
    else if (byte >= 32 && byte <= 126) out += String.fromCharCode(byte);
    else out += `\\${byte.toString(8).padStart(3, "0")}`;
  }
  return out;
}

function measure(value: string, font: FontName, size: number): number {
  let units = 0;
  for (const ch of value) {
    if (font === "F4") {
      units += 600;
      continue;
    }
    const base = ch.normalize("NFD")[0] ?? ch;
    const width = HELVETICA[base] ?? HELVETICA[ch] ?? 520;
    units += font === "F2" ? Math.round(width * 1.08) : width;
  }
  return (units * size) / 1000;
}

function asDate(value: Date | string | number | undefined): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Zona IANA válida, o UTC si falta o no se reconoce. */
export function resolvePrometeoTimeZone(timeZone?: string): string {
  const candidate = timeZone?.trim();
  if (candidate && isValidTimeZone(candidate)) return candidate;
  return "UTC";
}

/** Zona del dispositivo cuando `Intl` la expone; si no, UTC. */
export function prometeoDeviceTimeZone(): string {
  try {
    return resolvePrometeoTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return "UTC";
  }
}

function zonedParts(value: Date, timeZone: string): { year: number; month: number; day: number; hours: string; minutes: string } {
  const bag: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hours: (bag.hour ?? "00").padStart(2, "0"),
    minutes: (bag.minute ?? "00").padStart(2, "0"),
  };
}

function formatStamp(value: Date, language: PrometeoPdfLanguage, timeZone: string): string {
  const parts = zonedParts(value, timeZone);
  const month = MONTHS[language][parts.month - 1] ?? "";
  const zone = timeZone === "UTC" ? "UTC" : timeZone;
  return language === "en"
    ? `${month} ${parts.day}, ${parts.year}, ${parts.hours}:${parts.minutes} ${zone}`
    : `${parts.day} ${month} ${parts.year}, ${parts.hours}:${parts.minutes} ${zone}`;
}

function calendarDate(value: Date, timeZone: string): string {
  const parts = zonedParts(value, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function fileSlug(value: string | undefined): string {
  if (!value?.trim()) return "";
  return sanitizePdfText(value)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Nombre de archivo con fecha local y, si hay, proyecto o trabajo. */
export function prometeoPdfFilename(input: {
  exportedAt?: Date | string | number;
  timeZone?: string;
  projectName?: string;
  jobName?: string;
} = {}): string {
  const timeZone = resolvePrometeoTimeZone(input.timeZone);
  const date = calendarDate(asDate(input.exportedAt), timeZone);
  const label = fileSlug(input.projectName) || fileSlug(input.jobName);
  return label ? `prometeo-${label}-${date}.pdf` : `prometeo-${date}.pdf`;
}

function plainOf(spans: Span[]): string {
  return spans.map((span) => span.text).join("");
}

function cleanSpans(spans: Span[]): Span[] {
  return spans
    .map((span) => ({ ...span, text: sanitizePdfText(span.text) }))
    .filter((span) => span.text.length > 0);
}

function fontOf(span: Span): FontName {
  if (span.code) return "F4";
  if (span.bold) return "F2";
  if (span.italic) return "F3";
  return "F1";
}

function spansToAtoms(spans: Span[], size: number): Atom[] {
  return cleanSpans(spans).map((span) => ({
    text: span.text,
    font: fontOf(span),
    size: span.code ? Math.max(8, size - 1) : size,
  }));
}

function wrapAtoms(atoms: Atom[], maxWidth: number): Atom[][] {
  const lines: Atom[][] = [];
  let line: Atom[] = [];
  let used = 0;
  const commit = () => {
    if (line.length === 0) return;
    lines.push(line);
    line = [];
    used = 0;
  };
  const pushToken = (atom: Atom, token: string) => {
    const width = measure(token, atom.font, atom.size);
    if (used > 0 && used + width > maxWidth) commit();
    if (width <= maxWidth || token.length <= 1) {
      line.push({ ...atom, text: token });
      used += width;
      return;
    }
    let rest = token;
    while (rest) {
      let take = rest.length;
      while (take > 1 && measure(rest.slice(0, take), atom.font, atom.size) > maxWidth) take -= 1;
      const chunkWidth = measure(rest.slice(0, take), atom.font, atom.size);
      if (used > 0 && used + chunkWidth > maxWidth) commit();
      line.push({ ...atom, text: rest.slice(0, take) });
      used += chunkWidth;
      rest = rest.slice(take);
      if (rest) commit();
    }
  };
  for (const atom of atoms) {
    const parts = atom.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) commit();
      for (const token of part.split(/(\s+)/)) {
        if (!token) continue;
        if (/^\s+$/.test(token)) {
          if (used === 0) continue;
          const width = measure(" ", atom.font, atom.size);
          if (used + width > maxWidth) {
            commit();
            continue;
          }
          line.push({ ...atom, text: " " });
          used += width;
          continue;
        }
        pushToken(atom, token);
      }
    });
  }
  commit();
  return lines.map((items) => {
    const merged: Atom[] = [];
    for (const item of items) {
      const previous = merged[merged.length - 1];
      if (previous && previous.font === item.font && previous.size === item.size) previous.text += item.text;
      else merged.push({ ...item });
    }
    return merged;
  });
}

function wrapSpans(spans: Span[], maxWidth: number, size: number): Atom[][] {
  return wrapAtoms(spansToAtoms(spans, size), maxWidth);
}

function wrapPlain(value: string, maxWidth: number, font: FontName, size: number): string[] {
  const lines = wrapAtoms([{ text: sanitizePdfText(value), font, size }], maxWidth);
  return lines.map((line) => line.map((atom) => atom.text).join(""));
}

function truncate(value: string, maxWidth: number, font: FontName, size: number): string {
  const clean = sanitizePdfText(value).replace(/\s+/g, " ").trim();
  if (measure(clean, font, size) <= maxWidth) return clean;
  let out = "";
  for (const ch of clean) {
    if (measure(`${out}${ch}...`, font, size) > maxWidth) break;
    out += ch;
  }
  return `${out.trimEnd()}...`;
}

function parseInline(source: string): Span[] {
  const spans: Span[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+?\*\*)|(\*[^*\s][^*]*\*)/g;
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) spans.push({ text: source.slice(last, index) });
    const token = match[0];
    if (match[1]) spans.push({ text: token.slice(1, -1), code: true });
    else if (match[2]) spans.push({ text: token.slice(2, -2), bold: true });
    else spans.push({ text: token.slice(1, -1), italic: true });
    last = index + token.length;
  }
  if (last < source.length) spans.push({ text: source.slice(last) });
  return spans.filter((span) => span.text.length > 0);
}

function paragraphOrCallout(spans: Span[]): Block {
  return VERIFY.test(plainOf(spans))
    ? { type: "callout", tone: "alert", spans }
    : { type: "paragraph", spans };
}

const isTableRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const isTableSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes("-");
const splitRow = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => parseInline(cell.trim()));

function blocksFromMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length === 0) return;
    blocks.push(paragraphOrCallout(parseInline(paragraph.join(" "))));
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
      blocks.push({ type: "pre", text: code.join("\n") });
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: "heading", level: heading[1]!.length as 1 | 2 | 3, spans: parseInline(heading[2]!.trim()) });
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      blocks.push({ type: "rule" });
      continue;
    }
    if (isTableRow(line) && index + 1 < lines.length && isTableSeparator(lines[index + 1] ?? "")) {
      flush();
      const header = splitRow(line);
      const rows: Span[][][] = [];
      index += 2;
      while (index < lines.length && isTableRow(lines[index] ?? "")) {
        rows.push(splitRow(lines[index] ?? ""));
        index += 1;
      }
      index -= 1;
      blocks.push({ type: "table", header, rows });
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
        items.push(parseInline(match[1]!.trim()));
        index += 1;
      }
      index -= 1;
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

function inlineFrom(nodes: PrometeoHtmlNode[]): Span[] {
  const spans: Span[] = [];
  for (const node of nodes) {
    if (node.type === "text") {
      const text = node.text.replace(/\s+/g, " ");
      if (text) spans.push({ text });
      continue;
    }
    if (node.tag === "br") {
      spans.push({ text: "\n" });
      continue;
    }
    const nested = inlineFrom(node.children);
    if (node.tag === "strong") spans.push(...nested.map((span) => ({ ...span, bold: true })));
    else if (node.tag === "em") spans.push(...nested.map((span) => ({ ...span, italic: true })));
    else spans.push(...nested);
  }
  return spans;
}

function textOf(nodes: PrometeoHtmlNode[]): string {
  return nodes.map((node) => node.type === "text" ? node.text : textOf(node.children)).join("");
}

function isAlert(style: Record<string, string>): boolean {
  const paint = `${style.background ?? ""} ${style.backgroundColor ?? ""} ${style.border ?? ""}`;
  return /fff7ed|fb923c|f97316/i.test(paint);
}

function isInfo(style: Record<string, string>): boolean {
  const paint = `${style.background ?? ""} ${style.backgroundColor ?? ""} ${style.border ?? ""}`;
  return /eff6ff|93c5fd/i.test(paint);
}

function tableFrom(node: PrometeoHtmlNode & { type: "element" }): Block {
  let header: Span[][] = [];
  const rows: Span[][][] = [];
  const visit = (current: PrometeoHtmlNode) => {
    if (current.type !== "element") return;
    if (current.tag === "tr") {
      const cells = current.children.filter((child): child is PrometeoHtmlNode & { type: "element" } => child.type === "element" && (child.tag === "td" || child.tag === "th"));
      const parsed = cells.map((cell) => inlineFrom(cell.children));
      if (header.length === 0 && cells.some((cell) => cell.tag === "th")) header = parsed;
      else rows.push(parsed);
      return;
    }
    current.children.forEach(visit);
  };
  visit(node);
  return { type: "table", header, rows };
}

function appendHtml(node: PrometeoHtmlNode, blocks: Block[]) {
  if (node.type === "text") {
    const text = node.text.replace(/\s+/g, " ").trim();
    if (text) blocks.push(paragraphOrCallout([{ text }]));
    return;
  }
  if (node.tag === "h2") {
    blocks.push({ type: "heading", level: 2, spans: inlineFrom(node.children) });
    return;
  }
  if (node.tag === "p") {
    blocks.push(paragraphOrCallout(inlineFrom(node.children)));
    return;
  }
  if (node.tag === "ul" || node.tag === "ol") {
    const items = node.children
      .filter((child): child is PrometeoHtmlNode & { type: "element" } => child.type === "element" && child.tag === "li")
      .map((child) => inlineFrom(child.children));
    if (items.length) blocks.push({ type: "list", ordered: node.tag === "ol", items });
    return;
  }
  if (node.tag === "pre") {
    blocks.push({ type: "pre", text: textOf(node.children) });
    return;
  }
  if (node.tag === "table") {
    blocks.push(tableFrom(node));
    return;
  }
  if (node.tag === "div" && isAlert(node.style)) {
    blocks.push({ type: "callout", tone: "alert", spans: inlineFrom(node.children) });
    return;
  }
  if (node.tag === "div" && isInfo(node.style)) {
    blocks.push({ type: "callout", tone: "info", spans: inlineFrom(node.children) });
    return;
  }
  node.children.forEach((child) => appendHtml(child, blocks));
}

function blocksFromSource(source: string): Block[] {
  const presented = presentPrometeoReply(source);
  if (!shouldRenderPrometeoHtml(presented)) return blocksFromMarkdown(presented);
  const blocks: Block[] = [];
  parsePrometeoHtml(presented).forEach((node) => appendHtml(node, blocks));
  return blocks;
}

function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function colorOp(color: RGB, stroke = false): string {
  return `${color.map((channel) => channel.toFixed(3)).join(" ")} ${stroke ? "RG" : "rg"}`;
}

function fillRect(x: number, y: number, w: number, h: number, color: RGB): string {
  return `${colorOp(color)} ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`;
}

function strokeRect(x: number, y: number, w: number, h: number, color: RGB): string {
  return `${colorOp(color, true)} 0.7 w ${num(x)} ${num(y)} ${num(w)} ${num(h)} re S`;
}

function textOp(x: number, y: number, value: string, font: FontName, size: number, color: RGB): string {
  const encoded = pdfString(value);
  if (!encoded) return "";
  return `${colorOp(color)} BT /${font} ${num(size)} Tf 1 0 0 1 ${num(x)} ${num(y)} Tm (${encoded}) Tj ET`;
}

type Layout = {
  ops: string[];
  pages: string[][];
  cursor: number;
  inset: number;
  atTop: boolean;
  cut: boolean;
  openMessage: "user" | "assistant" | null;
  language: PrometeoPdfLanguage;
  timeZone: string;
  title: string;
};

function contentX(layout: Layout): number {
  return MARGIN + layout.inset;
}

function contentWidth(layout: Layout): number {
  return CONTENT_W - layout.inset;
}

function pushText(layout: Layout, x: number, y: number, value: string, font: FontName, size: number, color: RGB) {
  const op = textOp(x, y, value, font, size, color);
  if (op) layout.ops.push(op);
}

function drawAtoms(layout: Layout, x: number, baseline: number, atoms: Atom[], color: RGB) {
  let cursor = x;
  for (const atom of atoms) {
    pushText(layout, cursor, baseline, atom.text, atom.font, atom.size, color);
    cursor += measure(atom.text, atom.font, atom.size);
  }
}

function paintRunningHeader(layout: Layout): number {
  const bandBottom = PAGE_H - 36;
  layout.ops.push(fillRect(0, bandBottom, PAGE_W, 36, NAVY));
  layout.ops.push(fillRect(0, bandBottom - 3, PAGE_W, 3, ACCENT));
  layout.ops.push(fillRect(MARGIN, bandBottom + 9, 18, 18, WHITE));
  pushText(layout, MARGIN + 5.5, bandBottom + 13, "S", "F2", 11, NAVY);
  pushText(layout, MARGIN + 26, bandBottom + 14, "SEMSE", "F2", 11, WHITE);
  const title = truncate(layout.title || "Prometeo", CONTENT_W - 110, "F1", 9);
  pushText(layout, MARGIN + 92, bandBottom + 14, title, "F1", 9, PALE);
  return bandBottom - 16;
}

function paintMessageLabel(layout: Layout, role: "user" | "assistant", stamp: string, continued: boolean) {
  const copy = COPY[layout.language];
  const user = role === "user";
  const height = 20;
  if (layout.cursor - height < CONTENT_BOTTOM && !layout.atTop) return;
  const top = layout.cursor;
  const bottom = top - height;
  layout.ops.push(fillRect(MARGIN, bottom, CONTENT_W, height, user ? USER_BG : INFO_BG));
  layout.ops.push(fillRect(MARGIN, bottom, 3, height, user ? ACCENT : BLUE));
  const label = continued ? `${user ? copy.you : copy.assistant} (${copy.continued})` : (user ? copy.you : copy.assistant);
  pushText(layout, MARGIN + 10, bottom + 6, label, "F2", 9, user ? ACCENT : NAVY);
  if (stamp && !continued) {
    const width = measure(stamp, "F1", 8);
    pushText(layout, MARGIN + CONTENT_W - 8 - width, bottom + 6, stamp, "F1", 8, MUTED);
  }
  layout.cursor = bottom - 8;
  layout.atTop = false;
}

function breakPage(layout: Layout): boolean {
  if (layout.pages.length + 1 >= MAX_PAGES) {
    layout.cut = true;
    return false;
  }
  layout.pages.push(layout.ops);
  layout.ops = [];
  layout.cursor = paintRunningHeader(layout);
  layout.atTop = true;
  if (layout.openMessage) paintMessageLabel(layout, layout.openMessage, "", true);
  return true;
}

function ensure(layout: Layout, height: number) {
  if (layout.cursor - height >= CONTENT_BOTTOM) return;
  if (layout.atTop) return;
  breakPage(layout);
}

function paintHeading(layout: Layout, block: Extract<Block, { type: "heading" }>) {
  const size = block.level === 1 ? 16 : block.level === 2 ? 13 : 11;
  const lines = wrapSpans(block.spans, contentWidth(layout), size);
  if (lines.length === 0) return;
  const lineH = size + 4;
  ensure(layout, lineH + 8);
  layout.cursor -= 8;
  for (const line of lines) {
    ensure(layout, lineH);
    drawAtoms(layout, contentX(layout), layout.cursor - size, line, NAVY);
    layout.cursor -= lineH;
    layout.atTop = false;
  }
  layout.cursor -= 2;
}

function paintParagraph(layout: Layout, spans: Span[]) {
  const lines = wrapSpans(spans, contentWidth(layout), 10);
  for (const line of lines) {
    ensure(layout, 14);
    drawAtoms(layout, contentX(layout), layout.cursor - 10, line, INK);
    layout.cursor -= 14;
    layout.atTop = false;
  }
  if (lines.length) layout.cursor -= 4;
}

function paintList(layout: Layout, block: Extract<Block, { type: "list" }>) {
  block.items.forEach((item, index) => {
    const marker = block.ordered ? `${index + 1}.` : "•";
    const lines = wrapSpans(item, contentWidth(layout) - 16, 10);
    const usable = lines.length ? lines : [[]];
    usable.forEach((line, lineIndex) => {
      ensure(layout, 14);
      if (lineIndex === 0) pushText(layout, contentX(layout), layout.cursor - 10, marker, "F2", 10, BLUE);
      drawAtoms(layout, contentX(layout) + 16, layout.cursor - 10, line, INK);
      layout.cursor -= 14;
      layout.atTop = false;
    });
  });
  layout.cursor -= 4;
}

function paintTable(layout: Layout, block: Extract<Block, { type: "table" }>) {
  const cols = Math.max(block.header.length, ...block.rows.map((row) => row.length), 0);
  if (cols === 0) return;
  const width = contentWidth(layout);
  const colW = width / cols;
  const size = 8.5;
  const lineH = 11;
  const pad = 4;
  const cellLines = (spans: Span[], bold: boolean) => {
    const source = bold ? spans.map((span) => ({ ...span, bold: true, italic: false, code: false })) : spans;
    const lines = wrapSpans(source, colW - pad * 2, size);
    return lines.length ? lines : [[]];
  };
  const headerLines = Array.from({ length: cols }, (_, index) => cellLines(block.header[index] ?? [], true));
  const headerH = Math.max(...headerLines.map((lines) => lines.length * lineH), lineH) + pad * 2;
  const paintHeader = () => {
    if (block.header.length === 0) return;
    ensure(layout, headerH);
    const top = layout.cursor;
    const bottom = top - headerH;
    layout.ops.push(fillRect(contentX(layout), bottom, width, headerH, NAVY));
    headerLines.forEach((lines, column) => {
      lines.forEach((line, lineIndex) => {
        drawAtoms(layout, contentX(layout) + column * colW + pad, top - pad - size - lineIndex * lineH, line, WHITE);
      });
    });
    layout.cursor = bottom;
    layout.atTop = false;
  };
  paintHeader();
  block.rows.forEach((row, rowIndex) => {
    const lines = Array.from({ length: cols }, (_, index) => cellLines(row[index] ?? [], false));
    const rowH = Math.max(...lines.map((cell) => cell.length * lineH), lineH) + pad * 2;
    if (layout.cursor - rowH < CONTENT_BOTTOM && !layout.atTop) {
      if (breakPage(layout)) paintHeader();
    }
    const top = layout.cursor;
    const bottom = top - rowH;
    layout.ops.push(fillRect(contentX(layout), bottom, width, rowH, rowIndex % 2 === 0 ? ZEBRA : WHITE));
    for (let column = 0; column < cols; column += 1) {
      layout.ops.push(strokeRect(contentX(layout) + column * colW, bottom, colW, rowH, LINE));
      (lines[column] ?? []).forEach((line, lineIndex) => {
        drawAtoms(layout, contentX(layout) + column * colW + pad, top - pad - size - lineIndex * lineH, line, INK);
      });
    }
    layout.cursor = bottom;
    layout.atTop = false;
  });
  layout.cursor -= 10;
}

function paintPre(layout: Layout, value: string) {
  const source = sanitizePdfText(value).replace(/^\n+|\n+$/g, "");
  const wrapped = (source.length ? source : " ").split("\n").flatMap((line) => {
    const parts = wrapPlain(line.length ? line : " ", contentWidth(layout) - 16, "F4", 9);
    return parts.length ? parts : [" "];
  });
  const lineH = 12;
  const pad = 6;
  let index = 0;
  while (index < wrapped.length) {
    let room = Math.floor((layout.cursor - CONTENT_BOTTOM - pad * 2) / lineH);
    if (room < 1) {
      if (!breakPage(layout)) room = 1;
      else room = Math.max(1, Math.floor((layout.cursor - CONTENT_BOTTOM - pad * 2) / lineH));
    }
    const chunk = wrapped.slice(index, index + room);
    const height = chunk.length * lineH + pad * 2;
    const top = layout.cursor;
    const bottom = top - height;
    layout.ops.push(fillRect(contentX(layout), bottom, contentWidth(layout), height, CODE_BG));
    layout.ops.push(strokeRect(contentX(layout), bottom, contentWidth(layout), height, LINE));
    chunk.forEach((line, lineIndex) => {
      pushText(layout, contentX(layout) + 6, top - pad - 9 - lineIndex * lineH, line, "F4", 9, INK);
    });
    layout.cursor = bottom - 8;
    layout.atTop = false;
    index += chunk.length;
  }
}

function paintCallout(layout: Layout, block: Extract<Block, { type: "callout" }>) {
  const lines = wrapSpans(block.spans, contentWidth(layout) - 18, 10);
  if (lines.length === 0) return;
  const lineH = 13;
  const pad = 6;
  let index = 0;
  while (index < lines.length) {
    let room = Math.floor((layout.cursor - CONTENT_BOTTOM - pad * 2) / lineH);
    if (room < 1) {
      if (!breakPage(layout)) room = 1;
      else room = Math.max(1, Math.floor((layout.cursor - CONTENT_BOTTOM - pad * 2) / lineH));
    }
    const chunk = lines.slice(index, index + room);
    const height = chunk.length * lineH + pad * 2;
    const top = layout.cursor;
    const bottom = top - height;
    const alert = block.tone === "alert";
    layout.ops.push(fillRect(contentX(layout), bottom, contentWidth(layout), height, alert ? ALERT_BG : INFO_BG));
    layout.ops.push(fillRect(contentX(layout), bottom, 3, height, alert ? ACCENT : BLUE));
    chunk.forEach((line, lineIndex) => {
      drawAtoms(layout, contentX(layout) + 10, top - pad - 10 - lineIndex * lineH, line, INK);
    });
    layout.cursor = bottom - 8;
    layout.atTop = false;
    index += chunk.length;
  }
}

function paintBlock(layout: Layout, block: Block) {
  if (layout.cut) return;
  if (block.type === "heading") paintHeading(layout, block);
  else if (block.type === "paragraph") paintParagraph(layout, block.spans);
  else if (block.type === "list") paintList(layout, block);
  else if (block.type === "table") paintTable(layout, block);
  else if (block.type === "pre") paintPre(layout, block.text);
  else if (block.type === "callout") paintCallout(layout, block);
  else if (block.type === "rule") {
    ensure(layout, 12);
    const y = layout.cursor - 6;
    layout.ops.push(fillRect(contentX(layout), y, contentWidth(layout), 1, LINE));
    layout.cursor -= 14;
    layout.atTop = false;
  } else paintMessage(layout, block);
}

function paintMessage(layout: Layout, block: Extract<Block, { type: "message" }>) {
  const stamp = block.at ? formatStamp(asDate(block.at), layout.language, layout.timeZone) : "";
  ensure(layout, 28);
  paintMessageLabel(layout, block.role, stamp, false);
  const previous = layout.openMessage;
  const previousInset = layout.inset;
  layout.openMessage = block.role;
  layout.inset = 8;
  for (const child of block.blocks) paintBlock(layout, child);
  layout.inset = previousInset;
  layout.openMessage = previous;
  layout.cursor -= 6;
}

function paintCover(layout: Layout, input: PrometeoPdfInput, exportedAt: Date): void {
  const copy = COPY[layout.language];
  const bandBottom = PAGE_H - 86;
  layout.ops.push(fillRect(0, bandBottom, PAGE_W, 86, NAVY));
  layout.ops.push(fillRect(0, bandBottom - 4, PAGE_W, 4, ACCENT));
  layout.ops.push(fillRect(MARGIN, PAGE_H - 52, 28, 28, WHITE));
  pushText(layout, MARGIN + 9, PAGE_H - 43, "S", "F2", 14, NAVY);
  pushText(layout, MARGIN + 38, PAGE_H - 42, "SEMSE", "F2", 16, WHITE);
  pushText(layout, MARGIN + 116, PAGE_H - 40, "PROJECT", "F1", 8, PALE);
  const title = truncate(sanitizePdfText(input.title).replace(/\s+/g, " ").trim() || "Prometeo", CONTENT_W, "F1", 12);
  pushText(layout, MARGIN, bandBottom + 12, title, "F1", 12, WHITE);

  const rows: Array<[string, string]> = [];
  if (input.userName?.trim()) rows.push([copy.user, input.userName.trim()]);
  if (input.projectName?.trim()) rows.push([copy.project, input.projectName.trim()]);
  if (input.jobName?.trim() || input.jobId?.trim()) rows.push([copy.job, (input.jobName?.trim() || input.jobId?.trim()) ?? ""]);
  rows.push([copy.date, formatStamp(exportedAt, layout.language, layout.timeZone)]);
  rows.push([copy.language, copy.languageName]);
  const rowH = 14;
  const height = 12 + rows.length * rowH;
  const top = bandBottom - 16;
  const bottom = top - height;
  layout.ops.push(fillRect(MARGIN, bottom, CONTENT_W, height, META_BG));
  layout.ops.push(strokeRect(MARGIN, bottom, CONTENT_W, height, LINE));
  rows.forEach((row, index) => {
    const baseline = top - 16 - index * rowH;
    pushText(layout, MARGIN + 10, baseline, row[0], "F2", 8, MUTED);
    pushText(layout, MARGIN + 78, baseline, truncate(row[1], CONTENT_W - 96, "F1", 9), "F1", 9, INK);
  });
  layout.cursor = bottom - 16;
}

function footerOps(layout: Layout, pageIndex: number, pageCount: number): string {
  const copy = COPY[layout.language];
  const label = copy.page(pageIndex + 1, pageCount);
  const labelWidth = measure(label, "F1", 8);
  const note = truncate(copy.confidential, CONTENT_W - labelWidth - 16, "F1", 8);
  return [
    fillRect(MARGIN, 36, CONTENT_W, 0.6, LINE),
    textOp(MARGIN, 20, note, "F1", 8, MUTED),
    textOp(PAGE_W - MARGIN - labelWidth, 20, label, "F1", 8, NAVY),
  ].filter(Boolean).join("\n");
}

function fontObject(base: string): string {
  return `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`;
}

function serialize(pages: string[], info: string): Uint8Array {
  const firstPage = 8;
  const kids = pages.map((_, index) => `${firstPage + index * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    fontObject("Helvetica"),
    fontObject("Helvetica-Bold"),
    fontObject("Helvetica-Oblique"),
    fontObject("Courier"),
    info,
  ];
  pages.forEach((stream, index) => {
    const contentId = firstPage + index * 2 + 1;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    body += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}

function pdfDate(value: Date): string {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  const hours = String(value.getUTCHours()).padStart(2, "0");
  const minutes = String(value.getUTCMinutes()).padStart(2, "0");
  const seconds = String(value.getUTCSeconds()).padStart(2, "0");
  return `D:${year}${month}${day}${hours}${minutes}${seconds}Z`;
}

function blocksFor(input: PrometeoPdfInput, language: PrometeoPdfLanguage): Block[] {
  const blocks: Block[] = [];
  if (input.messages && input.messages.length > 0) {
    for (const message of input.messages) {
      blocks.push({
        type: "message",
        role: message.role === "user" ? "user" : "assistant",
        at: message.at,
        blocks: blocksFromSource(message.text ?? ""),
      });
    }
  } else if (input.body && input.body.trim()) {
    blocks.push(...blocksFromSource(input.body));
  }
  if (blocks.length === 0) blocks.push({ type: "paragraph", spans: [{ text: COPY[language].empty }] });
  return blocks;
}

/** PDF con marca SEMSE, metadatos y el contenido estructurado de la respuesta. */
export function buildPrometeoPdf(input: PrometeoPdfInput): Uint8Array {
  const language: PrometeoPdfLanguage = input.language === "en" ? "en" : "es";
  const exportedAt = asDate(input.exportedAt);
  const timeZone = resolvePrometeoTimeZone(input.timeZone);
  const layout: Layout = {
    ops: [],
    pages: [],
    cursor: PAGE_H,
    inset: 0,
    atTop: false,
    cut: false,
    openMessage: null,
    language,
    timeZone,
    title: sanitizePdfText(input.title).replace(/\s+/g, " ").trim() || "Prometeo",
  };
  paintCover(layout, input, exportedAt);
  for (const block of blocksFor(input, language)) paintBlock(layout, block);
  if (layout.cut) paintParagraph(layout, [{ text: COPY[language].cut }]);
  if (layout.ops.length > 0) layout.pages.push(layout.ops);
  const streams = layout.pages.map((ops, index) => `${ops.filter(Boolean).join("\n")}\n${footerOps(layout, index, layout.pages.length)}`);
  const title = pdfString(layout.title);
  const info = `<< /Title (${title}) /Creator (SEMSE Prometeo) /CreationDate (${pdfDate(exportedAt)}) >>`;
  return serialize(streams, info);
}

/** Texto plano, sin etiquetas. El PDF usa el cuerpo original para conservar la estructura. */
export function plainPrometeoText(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
