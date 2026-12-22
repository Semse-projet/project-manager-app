import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { prometeoT } from "../../apps/mobile/src/i18n/prometeo-catalog.ts";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

test("el catálogo móvil nombra el modo obra en español e inglés", () => {
  assert.equal(prometeoT("es", "prometeo.fieldMode.toggle"), "Modo obra");
  assert.equal(prometeoT("en", "prometeo.fieldMode.toggle"), "Field mode");
  assert.equal(prometeoT("es", "prometeo.fieldMode.hint").includes("guantes"), true);
  assert.equal(prometeoT("en", "prometeo.fieldMode.hint").toLowerCase().includes("gloves"), true);
});

test("la pantalla móvil declara modo obra, toques grandes y cámara principal", () => {
  const screen = read("apps/mobile/src/screens/worker/PrometeoScreen.tsx");
  const field = read("apps/mobile/src/prometeo/field-mode.ts");
  const catalog = read("apps/mobile/src/i18n/prometeo-catalog.ts");
  const reply = read("apps/mobile/src/prometeo/PrometeoReplyView.tsx");
  const copy = read("apps/mobile/src/prometeo/PrometeoCopyAsMenu.tsx");

  assert.match(screen, /loadFieldModePreference/);
  assert.match(screen, /saveFieldModePreference/);
  assert.match(screen, /prometeo-field-mode-toggle/);
  assert.match(screen, /FIELD_TOUCH_MIN/);
  assert.match(screen, /prometeo-camera-btn/);
  assert.match(screen, /fieldMode \?/);
  assert.match(screen, /launchCameraAsync/);
  assert.match(screen, /applyDictationTranscript/);
  assert.match(screen, /Alert.alert/);
  assert.match(screen, /listPrometeoConversations/);
  assert.doesNotMatch(screen, /allowFontScaling=\{false\}/);
  assert.match(field, /FIELD_TOUCH_MIN = 48/);
  assert.match(field, /semse.prometeo.fieldMode/);
  assert.match(catalog, /"prometeo.fieldMode.toggle": "Modo obra"/);
  assert.match(catalog, /"prometeo.fieldMode.toggle": "Field mode"/);
  assert.match(reply, /fieldMode/);
  assert.match(copy, /fieldMode/);
});
