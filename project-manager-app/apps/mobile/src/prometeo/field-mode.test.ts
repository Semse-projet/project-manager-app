import AsyncStorage from "@react-native-async-storage/async-storage";
import { darkTheme, lightTheme } from "../theme/theme";
import {
  FIELD_MODE_STORAGE_KEY,
  applyFieldModeTheme,
  contrastRatio,
  fieldModeDarkColors,
  fieldModeLightColors,
  fieldModeTextMetrics,
  loadFieldModePreference,
  parseFieldModePreference,
  saveFieldModePreference,
} from "./field-mode";

beforeEach(async () => {
  await AsyncStorage.clear();
});

it("trata una preferencia ausente o corrupta como modo obra apagado", () => {
  expect(parseFieldModePreference(null)).toBe(false);
  expect(parseFieldModePreference("yes")).toBe(false);
  expect(parseFieldModePreference("1")).toBe(true);
});

it("guarda y recupera el modo obra en el dispositivo", async () => {
  expect(await loadFieldModePreference()).toBe(false);
  await saveFieldModePreference(true);
  expect(await AsyncStorage.getItem(FIELD_MODE_STORAGE_KEY)).toBe("1");
  expect(await loadFieldModePreference()).toBe(true);
  await saveFieldModePreference(false);
  expect(await loadFieldModePreference()).toBe(false);
});

it("sube el contraste de texto y controles a WCAG AA en claro y oscuro", () => {
  expect(contrastRatio(fieldModeLightColors.ink, fieldModeLightColors.surface)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(fieldModeLightColors.muted, fieldModeLightColors.surface)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio("#ffffff", fieldModeLightColors.brandFill)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(fieldModeLightColors.brand, fieldModeLightColors.surface)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(fieldModeDarkColors.ink, fieldModeDarkColors.surface)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(fieldModeDarkColors.muted, fieldModeDarkColors.surface)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio("#ffffff", fieldModeDarkColors.brandFill)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(fieldModeDarkColors.brand, fieldModeDarkColors.surface)).toBeGreaterThanOrEqual(4.5);
});

it("aplica la paleta de obra solo cuando el modo está activo", () => {
  expect(applyFieldModeTheme(lightTheme, false, "light")).toBe(lightTheme);
  expect(applyFieldModeTheme(lightTheme, true, "light").colors.ink).toBe("#000000");
  expect(applyFieldModeTheme(darkTheme, true, "dark").colors.ink).toBe("#ffffff");
  expect(fieldModeTextMetrics(true).fontSize).toBe(18);
  expect(fieldModeTextMetrics(false).fontSize).toBeUndefined();
});

it("no lanza rechazo sin capturar si AsyncStorage falla al guardar", async () => {
  const spy = jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk full"));
  await expect(saveFieldModePreference(true)).resolves.toBeUndefined();
  spy.mockRestore();
});
