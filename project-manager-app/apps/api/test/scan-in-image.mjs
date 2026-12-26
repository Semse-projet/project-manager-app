// Reads the fictitious scope PDF with the compiled API code and the OCR installed next to it.
// Made to run inside the API image (.github/workflows/container-images.yml):
//   docker run --rm --network none -v "$PWD/apps/api/test:/check:ro" <api image> node /check/scan-in-image.mjs
// The app folder is /app; pass another one as the first argument.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const app = resolve(process.argv[2] ?? "/app");
const load = (file) => import(pathToFileURL(`${app}/apps/api/dist/modules/restoration-estimate/${file}`).href);
const { ocrFromEnv } = await load("scan-ocr.js");
const { scanScopePdf } = await load("scope-scan.js");

if (process.platform === "linux") assert.notEqual(process.getuid(), 0, "the API must not run as root");
const { name, ocr } = ocrFromEnv(process.env);
const started = Date.now();
const result = await scanScopePdf(readFileSync(new URL("./fixtures/fictitious-scope.pdf", import.meta.url)), ocr);
const seconds = ((Date.now() - started) / 1000).toFixed(1);
for (const l of result.lines) console.log(`  ${l.item}. ${l.description} | ${l.quantity} ${l.unit} | ${l.zone} | ${l.group} | ${l.status}`);

assert.equal(result.pages, 2);
// Recognising words under a stroke depends on the OCR. Whatever it does, a struck line is never charged
// nor lost in silence: it comes out excluded, or its number is reported as missing.
const struck = result.lines.find((l) => l.item === 10);
const missing = result.notes.find((n) => n.code === "missing")?.values ?? [];
console.log(`  struck line 10: ${struck ? struck.status : "not read"}; numbers reported missing: ${missing.join(", ") || "none"}`);
if (struck) assert.deepEqual([struck.status, struck.zone], ["excluded", "Hallway"]);
assert.deepEqual(missing, struck ? [] : [10]);
assert.deepEqual(result.lines.filter((l) => l !== struck).map((l) => [l.item, l.page, l.quantity, l.unit, l.zone, l.group, l.status]), [
  [1, 1, 120, "LF", "Kitchen", "baseboard", "included"],
  [2, 1, 120, "LF", "Kitchen", "trim_mask", "included"],
  [3, 1, 120, "LF", "Kitchen", "trim_finish", "included"],
  [4, 1, 300, "SF", "Kitchen", "primer", "included"],
  [5, 1, 1500, "SF", "Kitchen", "wall_paint", "included"],
  [6, 1, 40, "LF", "Bedroom", "drywall", "included"],
  [7, 1, 900, "SF", "Bedroom", "wall_paint", "included"],
  [8, 1, 80, "LF", "Bedroom", "baseboard", "included"],
  [9, 1, null, null, "Bedroom", "fees", "open"],
  [11, 2, 250, "SF", "Hallway", "wall_paint", "included"],
]);
console.log(`PASS: 10 lines on 2 pages, and the struck one not charged, read with ${name} in ${seconds} s`);
