/**
 * Mapeo de la plantilla HTML de Prometeo al tema de la app.
 * Solo se usa al pintar en pantalla. No cambia el HTML de la API, el PDF ni la copia.
 */

export const PROMETEO_VERIFY_MARK = /\[(?:VERIFICAR CON CLIENTE|VERIFY WITH CLIENT)\]/;

const COLOR_MAP: Record<string, string> = {
  "#1a1a1a": "var(--ink)",
  "#1e40af": "var(--brand-dark)",
  "#166534": "var(--ok)",
  "#854d0e": "var(--warn)",
  "#475569": "var(--muted)",
  "#991b1b": "var(--error)",
  "#2563eb": "var(--brand-fill)",
  white: "#fff",
  "#fff": "#fff",
  "#ffffff": "#fff",
};

const BACKGROUND_MAP: Record<string, string> = {
  "#f4f6f9": "var(--raised)",
  "#f9fafb": "var(--surface)",
  "#2563eb": "var(--brand-fill)",
  "#fff7ed": "var(--accent-dim)",
  "#eff6ff": "var(--brand-dim)",
  "#dcfce7": "color-mix(in srgb, var(--ok) 18%, var(--surface))",
  "#fef9c3": "color-mix(in srgb, var(--warn) 18%, var(--surface))",
  "#f1f5f9": "var(--raised)",
  "#fee2e2": "color-mix(in srgb, var(--error) 18%, var(--surface))",
};

const BORDER_COLOR_MAP: Record<string, string> = {
  "#2563eb": "var(--brand)",
  "#e5e7eb": "var(--border)",
  "#fb923c": "var(--warn)",
  "#93c5fd": "var(--brand)",
  "#f97316": "var(--warn)",
};

function compact(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

function mapToken(value: string, table: Record<string, string>): string {
  return table[compact(value)] ?? value;
}

function mapBorder(value: string): string {
  return value.replace(/#(?:[0-9a-f]{3,8})\b/gi, (hex) => BORDER_COLOR_MAP[hex.toLowerCase()] ?? hex);
}

/** Sustituye colores y Arial de la plantilla por tokens. Conserva padding, márgenes y radios. */
export function themePrometeoReplyStyle(style: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = { ...style };
  if (next.fontFamily && /arial/i.test(next.fontFamily)) next.fontFamily = "var(--font-sans)";
  if (next.color) next.color = mapToken(next.color, COLOR_MAP);
  if (next.background) next.background = mapToken(next.background, BACKGROUND_MAP);
  if (next.backgroundColor) next.backgroundColor = mapToken(next.backgroundColor, BACKGROUND_MAP);
  if (next.border) next.border = mapBorder(next.border);
  if (next.borderLeft) next.borderLeft = mapBorder(next.borderLeft);
  if (next.borderBottom) next.borderBottom = mapBorder(next.borderBottom);
  return next;
}

export function prometeoReplyPart(
  tag: string,
  style: Record<string, string>,
  text = "",
): string | undefined {
  const background = compact(style.background ?? style.backgroundColor ?? "");
  const color = compact(style.color ?? "");
  const font = compact(style.fontFamily ?? "");
  const borderLeft = compact(style.borderLeft ?? "");
  const border = compact(style.border ?? "");

  if (tag === "div" && font.includes("arial") && color.includes("1a1a1a")) return "page";
  if (tag === "div" && (background.includes("f4f6f9") || borderLeft.includes("2563eb"))) return "section";
  if (tag === "h2") return "heading";
  if (tag === "table") return "table";
  if (tag === "tr" && background.includes("2563eb")) return "head-row";
  if (tag === "th") return "head-cell";
  if (tag === "tr" && background.includes("f9fafb")) return "body-row";
  if (tag === "td") return "cell";
  if (tag === "div" && (background.includes("fff7ed") || border.includes("fb923c"))) return "alert";
  if (tag === "div" && (background.includes("eff6ff") || border.includes("93c5fd"))) return "info";
  if (tag === "pre") return "copy";
  if (tag === "span" && background.includes("dcfce7")) return "badge-completo";
  if (tag === "span" && background.includes("fef9c3")) return "badge-progreso";
  if (tag === "span" && background.includes("f1f5f9")) return "badge-pendiente";
  if (tag === "span" && background.includes("fee2e2")) return "badge-alerta";
  if ((tag === "p" || tag === "div") && PROMETEO_VERIFY_MARK.test(text)) return "verify";
  return undefined;
}

/** CSS acotado a la respuesta. Pisa Arial y hex claros aunque el HTML inline no se reescriba. */
export const PROMETEO_REPLY_THEME_CSS = [
  ".prometeo-reply, .prometeo-reply * { font-family: var(--font-sans) !important; }",
  ".prometeo-reply { color: var(--ink) !important; background: transparent !important; max-width: 100% !important; }",
  ".prometeo-reply [data-prometeo-part=\"page\"] { color: var(--ink) !important; background: transparent !important; padding: 0 !important; }",
  ".prometeo-reply [data-prometeo-part=\"section\"] { background: var(--raised) !important; border-left-color: var(--brand) !important; color: var(--ink) !important; }",
  ".prometeo-reply h2, .prometeo-reply [data-prometeo-part=\"heading\"] { color: var(--brand-dark) !important; font-weight: 800; }",
  ".prometeo-reply p { margin: 4px 0; line-height: 1.55; color: var(--ink) !important; }",
  ".prometeo-reply ul, .prometeo-reply ol { margin: 4px 0; padding-left: 20px; color: var(--ink) !important; }",
  ".prometeo-reply ul { list-style-type: disc; }",
  ".prometeo-reply ol { list-style-type: decimal; }",
  ".prometeo-reply li { margin: 2px 0; color: var(--ink) !important; }",
  ".prometeo-reply table { width: 100%; border-collapse: collapse; color: var(--ink) !important; }",
  ".prometeo-reply thead tr, .prometeo-reply [data-prometeo-part=\"head-row\"] { background: var(--brand-fill) !important; color: #fff !important; }",
  ".prometeo-reply th, .prometeo-reply [data-prometeo-part=\"head-cell\"] { background: var(--brand-fill) !important; color: #fff !important; text-align: left; }",
  ".prometeo-reply tbody tr, .prometeo-reply [data-prometeo-part=\"body-row\"] { background: var(--surface) !important; color: var(--ink) !important; }",
  ".prometeo-reply td, .prometeo-reply [data-prometeo-part=\"cell\"] { border-bottom-color: var(--border) !important; color: var(--ink) !important; }",
  ".prometeo-reply [data-prometeo-part=\"alert\"], .prometeo-reply [data-prometeo-part=\"verify\"] { background: var(--accent-dim) !important; border: 1px solid var(--warn) !important; color: var(--ink) !important; padding: 12px; border-radius: 8px; margin: 8px 0; }",
  ".prometeo-reply [data-prometeo-part=\"info\"] { background: var(--brand-dim) !important; border: 1px solid var(--brand) !important; color: var(--ink) !important; padding: 12px; border-radius: 8px; margin: 8px 0; }",
  ".prometeo-reply pre, .prometeo-reply [data-prometeo-part=\"copy\"] { font-family: var(--font-sans) !important; background: var(--raised) !important; color: var(--ink) !important; border: 1px solid var(--border); border-radius: 8px; padding: 10px; overflow-x: auto; white-space: pre-wrap; }",
  ".prometeo-reply [data-prometeo-part=\"badge-completo\"] { background: color-mix(in srgb, var(--ok) 18%, var(--surface)) !important; color: var(--ok) !important; }",
  ".prometeo-reply [data-prometeo-part=\"badge-progreso\"] { background: color-mix(in srgb, var(--warn) 18%, var(--surface)) !important; color: var(--warn) !important; }",
  ".prometeo-reply [data-prometeo-part=\"badge-pendiente\"] { background: var(--raised) !important; color: var(--muted) !important; }",
  ".prometeo-reply [data-prometeo-part=\"badge-alerta\"] { background: color-mix(in srgb, var(--error) 18%, var(--surface)) !important; color: var(--error) !important; }",
  ".prometeo-reply a { color: var(--brand-dark) !important; }",
  "@media (max-width: 479px) {",
  ".prometeo-reply tr { border-color: var(--border) !important; }",
  "}",
].join("\n");
