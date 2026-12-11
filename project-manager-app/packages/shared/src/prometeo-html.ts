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

const ALLOWED_TAGS = new Set(["div", "h2", "table", "thead", "tbody", "tr", "th", "td", "span", "strong", "p", "ul", "ol", "li", "pre", "br", "em"]);

const STYLE_PROPS = new Set([
  "font-family", "max-width", "margin", "margin-bottom", "margin-top", "margin-left", "margin-right",
  "padding", "color", "background", "background-color", "border", "border-left", "border-bottom",
  "border-radius", "border-collapse", "width", "font-size", "text-align", "white-space",
]);

export type PrometeoHtmlNode =
  | { type: "text"; text: string }
  | { type: "element"; tag: string; style: Record<string, string>; children: PrometeoHtmlNode[] };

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

/**
 * Deja solo etiquetas de la lista blanca y estilos inline seguros.
 * El texto que no es HTML se devuelve igual, para no romper el markdown anterior.
 */
export function sanitizePrometeoHtml(input: string): string {
  if (!/<[a-z!/]/i.test(input)) return input;
  let html = input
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
    return style ? `<${tag} style="${escapeHtml(style)}">` : `<${tag}>`;
  });
  return html;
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
      const style = styleDeclarationObject(styleFromAttribute(match[2] ?? ""));
      const node: PrometeoHtmlNode = { type: "element", tag, style, children: [] };
      stack[stack.length - 1]?.push(node);
      if (tag !== "br") stack.push(node.children);
      continue;
    }
    const text = decodeHtml(raw);
    if (text) stack[stack.length - 1]?.push({ type: "text", text });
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

export function prometeoHtmlToPlain(value: string): string {
  return sanitizePrometeoHtml(value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h2|tr|li|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, "\"")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
