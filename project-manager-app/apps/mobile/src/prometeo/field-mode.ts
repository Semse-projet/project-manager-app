import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ColorPalette } from "@semse/design-tokens";
import type { Theme } from "../theme/theme";

export const FIELD_MODE_STORAGE_KEY = "semse.prometeo.fieldMode";
export const FIELD_TOUCH_MIN = 48;
export const FIELD_CAMERA_MIN = 56;

export const fieldModeLightColors: Pick<
  ColorPalette,
  | "brand"
  | "brandDim"
  | "brandBright"
  | "brandFill"
  | "base"
  | "surface"
  | "raised"
  | "overlay"
  | "border"
  | "border2"
  | "ink"
  | "muted"
  | "faint"
  | "ok"
  | "warn"
  | "error"
> = {
  brand: "#0b3d91",
  brandDim: "#dbeafe",
  brandBright: "#0b3d91",
  brandFill: "#0b3d91",
  base: "#ffffff",
  surface: "#ffffff",
  raised: "#ffffff",
  overlay: "#f3f4f6",
  border: "#111111",
  border2: "#000000",
  ink: "#000000",
  muted: "#111111",
  faint: "#1f2937",
  ok: "#14532d",
  warn: "#7c2d12",
  error: "#7f1d1d",
};

export const fieldModeDarkColors: typeof fieldModeLightColors = {
  brand: "#93c5fd",
  brandDim: "#1e3a8a",
  brandBright: "#bfdbfe",
  brandFill: "#1d4ed8",
  base: "#000000",
  surface: "#000000",
  raised: "#0a0a0a",
  overlay: "#111111",
  border: "#f5f5f5",
  border2: "#ffffff",
  ink: "#ffffff",
  muted: "#f5f5f5",
  faint: "#e5e7eb",
  ok: "#86efac",
  warn: "#fde68a",
  error: "#fecaca",
};

export function parseFieldModePreference(raw: string | null): boolean {
  return raw === "1";
}

export async function loadFieldModePreference(): Promise<boolean> {
  try {
    return parseFieldModePreference(await AsyncStorage.getItem(FIELD_MODE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export async function saveFieldModePreference(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(FIELD_MODE_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // El modo obra sigue activo en memoria aunque AsyncStorage falle.
  }
}

export function applyFieldModeTheme(theme: Theme, enabled: boolean, scheme: "light" | "dark"): Theme {
  if (!enabled) return theme;
  const overlay = scheme === "light" ? fieldModeLightColors : fieldModeDarkColors;
  return { ...theme, colors: { ...theme.colors, ...overlay } };
}

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const normalized = hex.replace("#", "");
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function fieldModeTextMetrics(enabled: boolean): { fontSize?: number; lineHeight: number; titleSize: number } {
  return enabled
    ? { fontSize: 18, lineHeight: 28, titleSize: 28 }
    : { lineHeight: 22, titleSize: 24 };
}
