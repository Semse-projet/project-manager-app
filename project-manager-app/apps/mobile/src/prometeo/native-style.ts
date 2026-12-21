import type { ColorPalette } from "@semse/design-tokens";
import type { TextStyle, ViewStyle } from "react-native";

const COLOR_MAP: Record<string, keyof ColorPalette | "#fff"> = {
  "#1a1a1a": "ink",
  "#1e40af": "brandBright",
  "#166534": "ok",
  "#854d0e": "warn",
  "#475569": "muted",
  "#991b1b": "error",
  "#2563eb": "brandFill",
  white: "#fff",
  "#fff": "#fff",
  "#ffffff": "#fff",
};

const BACKGROUND_MAP: Record<string, keyof ColorPalette> = {
  "#f4f6f9": "raised",
  "#f9fafb": "surface",
  "#2563eb": "brandFill",
  "#fff7ed": "accentDim",
  "#eff6ff": "brandDim",
  "#dcfce7": "raised",
  "#fef9c3": "raised",
  "#f1f5f9": "raised",
  "#fee2e2": "raised",
};

const BORDER_MAP: Record<string, keyof ColorPalette> = {
  "#2563eb": "brand",
  "#e5e7eb": "border",
  "#fb923c": "warn",
  "#93c5fd": "brand",
  "#f97316": "warn",
};

function compact(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

function px(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  return match ? Number(match[1]) : undefined;
}

function mapColor(value: string | undefined, colors: ColorPalette, table: Record<string, keyof ColorPalette | "#fff">): string | undefined {
  if (!value) return undefined;
  const mapped = table[compact(value)];
  if (!mapped) return value;
  return mapped === "#fff" ? "#fff" : colors[mapped];
}

function firstBorderColor(value: string | undefined, colors: ColorPalette): string | undefined {
  if (!value) return undefined;
  const hex = value.match(/#(?:[0-9a-f]{3,8})\b/i)?.[0]?.toLowerCase();
  if (!hex) return colors.border;
  const mapped = BORDER_MAP[hex];
  return mapped ? colors[mapped] : hex;
}

/** Pasa los estilos inline de la plantilla HTML a tokens del tema nativo. */
export function nativePrometeoStyle(style: Record<string, string>, colors: ColorPalette): ViewStyle & TextStyle {
  const next: ViewStyle & TextStyle = {};
  const color = mapColor(style.color, colors, COLOR_MAP);
  if (color) next.color = color;
  const background = mapColor(style.background ?? style.backgroundColor, colors, BACKGROUND_MAP);
  if (background) next.backgroundColor = background;
  const padding = px(style.padding);
  if (padding !== undefined) next.padding = padding;
  const margin = px(style.margin);
  if (margin !== undefined) next.margin = margin;
  const marginBottom = px(style.marginBottom);
  if (marginBottom !== undefined) next.marginBottom = marginBottom;
  const marginTop = px(style.marginTop);
  if (marginTop !== undefined) next.marginTop = marginTop;
  const radius = px(style.borderRadius);
  if (radius !== undefined) next.borderRadius = radius;
  const fontSize = px(style.fontSize);
  if (fontSize !== undefined) next.fontSize = fontSize;
  if (style.borderLeft) {
    next.borderLeftWidth = 4;
    next.borderLeftColor = firstBorderColor(style.borderLeft, colors);
  }
  if (style.border) {
    next.borderWidth = 1;
    next.borderColor = firstBorderColor(style.border, colors);
  }
  if (style.borderBottom) {
    next.borderBottomWidth = 1;
    next.borderBottomColor = firstBorderColor(style.borderBottom, colors);
  }
  if (style.textAlign === "left" || style.textAlign === "center" || style.textAlign === "right") {
    next.textAlign = style.textAlign;
  }
  return next;
}
