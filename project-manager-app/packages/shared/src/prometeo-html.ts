/**
 * HTML de las respuestas de Prometeo.
 * Los estilos son los del encargo de producto (inline, listos para el navegador).
 * El saneamiento es una lista blanca de etiquetas y de propiedades CSS: sin scripts,
 * sin manejadores de eventos y sin recursos externos.
 */

export const PROMETEO_HTML_STYLES = {
  page: "font-family: Arial, sans-serif; max-width: 800px; margin: auto; padding: 16px; color: #1a1a1a;",
  section: "background:#f4f6f9; border-left: 4px solid #2563eb; padding:14px 16px; border-radius:8px; margin-bottom:16px;",
  heading: "margin:0 0 8px; color:#1e40af;",
  table: "width:100%; border-collapse:collapse; font-size:14px;",
  headRow: "background:#2563eb; color:white;",
  headCell: "padding:10px; text-align:left;",
  bodyRow: "background:#f9fafb;",
  cell: "padding:10px; border-bottom:1px solid #e5e7eb;",
  alert: "background:#fff7ed; border:1px solid #fb923c; padding:12px; border-radius:8px; margin:8px 0;",
  info: "background:#eff6ff; border:1px solid #93c5fd; padding:12px; border-radius:8px; margin:8px 0;",
  copy: "white-space:pre-wrap;margin:0;font-family:Arial, sans-serif;",
  badge: {
    completo: "background:#dcfce7;color:#166534;padding:2px 10px;border-radius:12px;font-size:12px;",
    progreso: "background:#fef9c3;color:#854d0e;padding:2px 10px;border-radius:12px;font-size:12px;",
    pendiente: "background:#f1f5f9;color:#475569;padding:2px 10px;border-radius:12px;font-size:12px;",
    alerta: "background:#fee2e2;color:#991b1b;padding:2px 10px;border-radius:12px;font-size:12px;",
  },
} as const;

export type PrometeoBadgeKind = keyof typeof PROMETEO_HTML_STYLES.badge;

const ALLOWED_TAGS = new Set(["div", "h2", "table", "thead", "tbody", "tr", "th", "td", "span", "strong", "p", "ul", "ol", "li", "pre", "br", "em", "a"]);

const STYLE_PROPS = new Set([
  "font-family", "max-width", "margin", "margin-bottom", "margin-top", "margin-left", "margin-right",
  "padding", "color", "background", "background-color", "border", "border-left", "border-bottom",
  "border-radius", "border-collapse", "width", "font-size", "text-align", "white-space",
]);

export type PrometeoHtmlNode =
  | { type: "text"; text: string }
  | { type: "element"; tag: string; style: Record<string, string>; href?: string; children: PrometeoHtmlNode[] };

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function htmlPage(innerHtml: string): string {
  return `<div style="${PROMETEO_HTML_STYLES.page}">${innerHtml}</div>`;
}

export function htmlSection(title: string, innerHtml: string): string {
  return `<div style="${PROMETEO_HTML_STYLES.section}"><h2 style="${PROMETEO_HTML_STYLES.heading}">${escapeHtml(title)}</h2>${innerHtml}</div>`;
}

export function htmlTable(headers: string[], rows: string[][]): string {
  const head = headers.map((header) => `<th style="${PROMETEO_HTML_STYLES.headCell}">${escapeHtml(header)}</th>`).join("");
  const body = rows.map((row) => {
    const cells = row.map((cell) => `<td style="${PROMETEO_HTML_STYLES.cell}">${cell}</td>`).join("");
    return `<tr style="${PROMETEO_HTML_STYLES.bodyRow}">${cells}</tr>`;
  }).join("");
  return `<table style="${PROMETEO_HTML_STYLES.table}"><thead><tr style="${PROMETEO_HTML_STYLES.headRow}">${head}</tr></thead><tbody>${body}</tbody></table>`;
}

export function htmlBadge(kind: PrometeoBadgeKind, label: string): string {
  return `<span style="${PROMETEO_HTML_STYLES.badge[kind]}">${escapeHtml(label)}</span>`;
}

export function htmlAlert(innerHtml: string): string {
  return `<div style="${PROMETEO_HTML_STYLES.alert}">${innerHtml}</div>`;
}

export function htmlInfo(innerHtml: string): string {
  return `<div style="${PROMETEO_HTML_STYLES.info}">${innerHtml}</div>`;
}

export function htmlList(items: string[]): string {
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

/** Texto plano para copiar (WhatsApp o email). No es HTML del cliente. */
export function htmlCopyBlock(plain: string): string {
  return `<pre style="${PROMETEO_HTML_STYLES.copy}">${escapeHtml(plain)}</pre>`;
}

export function looksLikePrometeoHtml(value: string): boolean {
  return value.trimStart().startsWith("<div") && value.includes("font-family: Arial, sans-serif");
}

const GLUED_TAG_PATTERN = "div|h2|table|thead|tbody|tr|th|td|span|strong|ul|ol|li|pre|br|em";
const TAG_FRAGMENT_BODY = "\\s+[a-z][\\w-]*\\s*=\\s*(?:\"[^\"]*|'[^']*)?";

/** Un corte a mitad de etiqueta deja `td style="padding:…` pegado al texto. */
function trailingTagFragment(value: string): RegExpExecArray | null {
  return new RegExp(`(${GLUED_TAG_PATTERN})${TAG_FRAGMENT_BODY}$`, "i").exec(value);
}

function dropDanglingMarkup(value: string): string {
  let next = value;
  const open = next.lastIndexOf("<");
  if (open >= 0 && !next.slice(open).includes(">")) next = next.slice(0, open);
  const fragment = trailingTagFragment(next);
  if (fragment?.index !== undefined) next = next.slice(0, fragment.index);
  return next;
}

function stripTagFragments(text: string): string {
  return text
    .replace(/<\/?[a-z][^>\n]*/gi, "")
    .replace(new RegExp(`(?:${GLUED_TAG_PATTERN})${TAG_FRAGMENT_BODY}`, "gi"), "")
    .replace(new RegExp(`(?:^|[^a-z])p${TAG_FRAGMENT_BODY}`, "gi"), "");
}

function balanceTags(html: string): string {
  const stack: string[] = [];
  for (const match of html.matchAll(/<\/?([a-z0-9]+)[^>]*>/gi)) {
    const tag = (match[1] ?? "").toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) continue;
    if (match[0].startsWith("</")) {
      const index = stack.lastIndexOf(tag);
      if (index >= 0) stack.splice(index, 1);
      continue;
    }
    if (tag !== "br") stack.push(tag);
  }
  if (stack.length === 0) return html;
  return html + stack.reverse().map((tag) => `</${tag}>`).join("");
}

function hasRawMarkup(value: string): boolean {
  const withoutTags = value.replace(/<\/?[a-z0-9]+(?:\s+(?:style|href)="[^"]*")*\s*>/gi, "");
  return /<[a-z!/]|style\s*=\s*["']|(?:^|\s)(?:td|th|tr|div|span)\s+style\b/i.test(withoutTags);
}

const HUMAN_JSON_KEYS = ["message", "response", "output", "text", "content", "reply"] as const;

function humanTextFromJson(raw: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed === "string") return parsed;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  for (const key of HUMAN_JSON_KEYS) {
    const value = record[key];
    if (typeof value !== "string" || value.trim().length === 0) continue;
    const trimmed = value.trim();
    if ((trimmed.startsWith("{") || trimmed.startsWith("[")) && humanTextFromJson(trimmed) === null && trimmed !== value) continue;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      const nested = humanTextFromJson(trimmed);
      if (nested) return nested;
      continue;
    }
    return value;
  }
  return null;
}

function incompleteReply(source: string): string {
  const english = /\b(the|and|with|reply|quote)\b/i.test(source)
    && !/[áéíóúñ¿¡]/i.test(source)
    && !/\b(el|la|de|que|una|para|respuesta)\b/i.test(source);
  return english
    ? "The reply was cut off. Ask again and I will prepare it once more."
    : "La respuesta quedó incompleta. Vuelve a preguntar y la preparo de nuevo.";
}

/** La respuesta se cortó: finish_reason length, HTML reparado o el texto de respaldo. */
export function prometeoReplyWasCutOff(raw: string, finishReason?: string | null): boolean {
  if (finishReason === "length") return true;
  const presented = presentPrometeoReply(raw);
  if (presented.startsWith("La respuesta quedó incompleta") || presented.startsWith("The reply was cut off")) return true;
  return trailingTagFragment(raw) !== null;
}

export function continuePrompt(language: "es" | "en"): string {
  return language === "en"
    ? "Continue the previous reply from where it was cut off. Do not repeat what was already said."
    : "Continúa la respuesta anterior desde donde se cortó. No repitas lo que ya dijiste.";
}

/** HTML listo para pintar, o texto limpio si el HTML o el JSON no se pueden recuperar. */
export function presentPrometeoReply(input: string): string {
  const trimmed = input.trim();
  let source = trimmed;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const human = humanTextFromJson(trimmed);
    if (!human) return incompleteReply(trimmed);
    source = human.trim();
  }
  const safe = sanitizePrometeoHtml(source);
  if (hasRawMarkup(safe)) {
    const plain = stripTagFragments(prometeoHtmlToPlain(safe)).replace(/\n{3,}/g, "\n\n").trim();
    return plain || incompleteReply(source);
  }
  if (/<[a-z!/]/i.test(source) && prometeoHtmlToPlain(safe).length === 0) return incompleteReply(source);
  return safe;
}

export function shouldRenderPrometeoHtml(value: string): boolean {
  return /<(?:div|h2|table|thead|tbody|tr|th|td|span|strong|p|ul|ol|li|pre|em|br|a)\b/i.test(value);
}

/** Enlaces http(s) sin credenciales, o una ruta interna de trabajo. `javascript:` y protocolos raros se descartan. */
export function safePrometeoHref(raw: string): string | null {
  const value = raw.trim();
  if (!value || /[\s<>"']/.test(value) || value.includes("\\") || value.includes("..")) return null;
  if (value.startsWith("/")) {
    if (value.startsWith("//")) return null;
    return /^\/(?:jobs|client\/jobs|worker\/jobs|client\/projects)\/[A-Za-z0-9_-]+(?:\/(?:evidence|escrow))?\/?$/.test(value)
      ? value
      : null;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  return url.toString();
}

function isSafeStyleValue(value: string): boolean {
  if (value.length === 0 || value.length > 160) return false;
  if (/url\s*\(|expression|javascript|@import|binding|\\/i.test(value)) return false;
  return /^[#a-z0-9%.,\s-]+$/i.test(value);
}

export function sanitizeStyleAttribute(raw: string): string {
  const kept: string[] = [];
  for (const part of raw.split(";")) {
    const split = part.indexOf(":");
    if (split < 0) continue;
    const prop = part.slice(0, split).trim().toLowerCase();
    const value = part.slice(split + 1).trim();
    if (!STYLE_PROPS.has(prop) || !isSafeStyleValue(value)) continue;
    kept.push(`${prop}: ${value}`);
  }
  return kept.join("; ");
}

function styleFromAttribute(attrs: string): string {
  const match = attrs.match(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  return sanitizeStyleAttribute(match?.[1] ?? match?.[2] ?? "");
}

function hrefFromAttribute(attrs: string): string | undefined {
  const match = attrs.match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  return safePrometeoHref(decodeHtml(match?.[1] ?? match?.[2] ?? "")) ?? undefined;
}

/**
 * Deja solo etiquetas de la lista blanca y estilos inline seguros.
 * El texto que no es HTML se devuelve igual, para no romper el markdown anterior.
 */
export function sanitizePrometeoHtml(input: string): string {
  const hasTag = /<[a-z!/]/i.test(input);
  const hasFragment = trailingTagFragment(input) !== null;
  if (!hasTag && !hasFragment) return input;
  let html = dropDanglingMarkup(input);
  if (!/<[a-z!/]/i.test(html)) return stripTagFragments(html).trim();
  html = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\s*(script|style|iframe|object|embed|link|meta|img|svg|math|video|audio|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|link|meta|img|svg|math|video|audio|form)\b[^>]*\/?\s*>/gi, "")
    .replace(/<\s*script\b[^>]*>[\s\S]*/gi, "");
  html = html.replace(/<\/?([a-z0-9:-]+)([^>]*)>/gi, (full, name: string, attrs: string) => {
    const tag = name.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (full.startsWith("</")) return `</${tag}>`;
    if (tag === "br") return "<br>";
    const style = styleFromAttribute(attrs);
    const href = tag === "a" ? hrefFromAttribute(attrs) : undefined;
    if (tag === "a" && !href) return "";
    const hrefAttr = href ? ` href="${escapeHtml(href)}"` : "";
    return style ? `<${tag}${hrefAttr} style="${escapeHtml(style)}">` : `<${tag}${hrefAttr}>`;
  });
  html = html.replace(/(^|>)([^<]*)/g, (_all, prefix: string, text: string) => `${prefix}${stripTagFragments(text)}`);
  return balanceTags(html);
}

export function parsePrometeoHtml(safeHtml: string): PrometeoHtmlNode[] {
  const root: PrometeoHtmlNode[] = [];
  const stack: PrometeoHtmlNode[][] = [root];
  const pattern = /<\/?([a-z0-9]+)([^>]*)>|[^<]+/gi;
  for (const match of safeHtml.matchAll(pattern)) {
    const raw = match[0];
    if (raw.startsWith("</")) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (raw.startsWith("<")) {
      const tag = (match[1] ?? "").toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) continue;
      const attrs = match[2] ?? "";
      const style = styleDeclarationObject(styleFromAttribute(attrs));
      const href = tag === "a" ? hrefFromAttribute(attrs) : undefined;
      const node: PrometeoHtmlNode = { type: "element", tag, style, ...(href ? { href } : {}), children: [] };
      stack[stack.length - 1]?.push(node);
      if (tag !== "br") stack.push(node.children);
      continue;
    }
    const text = stripTagFragments(decodeHtml(raw));
    if (text.trim()) stack[stack.length - 1]?.push({ type: "text", text });
  }
  return root;
}

function styleDeclarationObject(style: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of style.split(";")) {
    const split = part.indexOf(":");
    if (split < 0) continue;
    const prop = part.slice(0, split).trim();
    const value = part.slice(split + 1).trim();
    if (!prop || !value) continue;
    const camel = prop.replace(/-([a-z])/g, (_all, letter: string) => letter.toUpperCase());
    out[camel] = value;
  }
  return out;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&quot;/g, "\"")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Tablas apiladas bajo 480px. Va en la cáscara de la página, nunca en el HTML del modelo. */
export const PROMETEO_RESPONSIVE_CSS = [
  "@media (max-width: 479px) {",
  ".prometeo-reply table, .prometeo-reply thead, .prometeo-reply tbody, .prometeo-reply tr, .prometeo-reply th, .prometeo-reply td { display: block; width: 100%; box-sizing: border-box; }",
  ".prometeo-reply tr { border: 1px solid #e5e7eb; border-radius: 8px; margin: 0 0 12px; padding: 4px; }",
  ".prometeo-reply thead { display: none; }",
  "}",
].join("\n");

export function prometeoReplyDocument(bodyHtml: string): string {
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${PROMETEO_RESPONSIVE_CSS}</style></head><body style="margin:0"><div class="prometeo-reply">${bodyHtml}</div></body></html>`;
}

export function deviceTypeContextLine(deviceType: unknown): string {
  if (deviceType === "desktop") return "- deviceType: desktop";
  if (deviceType === "mobile") {
    return "- deviceType: mobile\n- En móvil prefiere formatos compactos: listas cortas en lugar de tablas anchas.";
  }
  return "";
}

export function prometeoHtmlToPlain(value: string): string {
  return stripTagFragments(sanitizePrometeoHtml(value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h2|tr|li|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, "\"")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&"))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
