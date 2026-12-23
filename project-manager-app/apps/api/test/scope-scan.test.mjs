// node --experimental-strip-types --test test/scope-scan.test.mjs
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { extractPages, groupFor, isStruck, MAX_SCAN_PAGES, parsePage, reviewNotes, scanScopePdf, ScopeScanError } from "../src/modules/restoration-estimate/scope-scan.ts";
import { boxesFromTesseractTsv, boxesFromWindowsOcr, ocrFromEnv, OcrUnavailableError, tesseractOcr } from "../src/modules/restoration-estimate/scan-ocr.ts";
import { handleScopeScanRequest, isTenantPdfKey, RestorationEstimateInvalidError, RestorationEstimateUnavailableError, ScopeScanFileNotFoundError } from "../src/modules/restoration-estimate/restoration-estimate-request.ts";

const W = 800, H = 600;
/** Fictitious one-image "scan": white page with an optional horizontal stroke across row `strokeY`. */
function fakePdf(strokeY, images = 1) {
  const px = Buffer.alloc(W * H, 255);
  if (strokeY !== undefined) for (let x = 50; x < 400; x++) px[strokeY * W + x] = 0;
  const img = deflateSync(px);
  const obj = (n) => Buffer.concat([Buffer.from(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.length} >>\nstream\n`), img, Buffer.from("\nendstream\nendobj\n")]);
  return Buffer.concat([Buffer.from("%PDF-1.4\n"), ...Array.from({ length: images }, (_, i) => obj(i + 1))]);
}
const box = (text, x, y, right = x + 300) => ({ text, x, y, right, bottom: y + 20 });
const SHEET = [
  box("1.", 20, 100, 40), box("Baseboard - 3 1/4\" (fictitious)", 60, 101, 300), box("19.50 LF", 700, 100, 780),
  box("2. Refrigerator - remove & reset", 20, 150), box("1.00 EA", 700, 151, 780),
  box("19.50 LF Floor Perimeter", 20, 200),
  box("3. Note inside a drawing", 400, 250),
  box("4. Taxes, permits & fees - as incurred", 20, 300),
  box("5. 1/2\" drywall per LF", 20, 350), box("90.00 SF", 700, 350, 780),
  box("l2. Paint the walls - two coats", 20, 400), box("297,06 SF", 700, 400, 780),
];

test("rows are rebuilt from fragments; measurements and indented notes are not items", () => {
  const items = parsePage(SHEET, 3, { ext: "jpg", data: Buffer.alloc(0), width: W, height: H });
  assert.deepEqual(items.map((i) => [i.item, i.page, i.quantity, i.unit, i.group, i.status]), [
    [1, 3, 19.5, "LF", "baseboard", "included"],
    [2, 3, 1, "EA", "appliance", "included"],
    [4, 3, null, null, "fees", "open"],
    [5, 3, 90, "SF", "", "included"],
    [12, 3, 297.06, "SF", "wall_paint", "included"],
  ]);
  assert.deepEqual(items[4].doubts, ["item_number"], "an item number read from letters is flagged");
  assert.deepEqual(reviewNotes(items, []), [{ code: "missing", values: [3, 6, 7, 8, 9, 10, 11] }]);
});

test("room headings in the document name the zone of the lines below them, also on the next page", async () => {
  const pages = [
    [box("1. Baseboard (fictitious)", 20, 60), box("10.00 LF", 700, 60, 780), box("Kitchen", 20, 100, 90), box("2. Paint the walls - two coats", 20, 150), box("300.00 SF", 700, 150, 780), box("Master Bedroom 2:", 20, 200, 160), box("3. Baseboard (fictitious)", 20, 250), box("40.00 LF", 700, 250, 780)],
    [box("4. Baseboard (fictitious)", 20, 60), box("12.00 LF", 700, 60, 780), box("Baño", 20, 100, 60), box("5. Baseboard (fictitious)", 20, 150), box("8.00 LF", 700, 150, 780)],
  ];
  const r = await scanScopePdf(fakePdf(undefined, 2), async () => pages.shift());
  assert.deepEqual(r.lines.map((l) => [l.item, l.zone]), [[1, null], [2, "Kitchen"], [3, "Master Bedroom 2"], [4, "Master Bedroom 2"], [5, "Baño"]]);
});

test("a label inside a drawing, a note or a total is not a room", () => {
  const items = parsePage([box("Kitchen", 400, 60, 470), box("Kitchen cabinets by owner", 20, 100), box("Total area 300 SF", 20, 130), box("1. Baseboard (fictitious)", 20, 160), box("10.00 LF", 700, 160, 780)], 1, { ext: "jpg", data: Buffer.alloc(0), width: W, height: H });
  assert.deepEqual(items.map((i) => i.zone), [null]);
});

test("sanding, texture and final cleaning are classified only when wording and unit agree", () => {
  for (const [text, unit, group] of [["Texture drywall - light hand texture", "SF", "texture"], ["Texture drywall", "EA", ""], ["Sand and finish drywall joints", "LF", "drywall_finish"], ["Final cleaning and touch-up", "EA", "touchup"], ["1/2\" drywall per LF - ready for texture", "LF", "drywall"]])
    assert.equal(groupFor(text, unit), group, `${text} ${unit}`);
});

test("a stroke through the text marks it struck; a rule under it does not", () => {
  const text = { x: 50, right: 400, y: 100, bottom: 130 };
  assert.equal(isStruck(extractPages(fakePdf(115))[0], text), true);
  assert.equal(isStruck(extractPages(fakePdf(129))[0], text), false);
  assert.equal(isStruck(extractPages(fakePdf())[0], text), false);
});

test("the whole read excludes struck lines, with the OCR injected", async () => {
  const pagesSeen = [];
  const result = await scanScopePdf(fakePdf(115), async (image) => { pagesSeen.push(image.ext); return [box("1. Clean the carpet", 50, 105, 400), box("300.00 SF", 700, 105, 780)]; });
  assert.equal(result.pages, 1);
  assert.equal(result.lines[0].status, "excluded");
  assert.deepEqual(pagesSeen, ["png"]);
  assert.ok(!("struck" in result.lines[0]) && !("mid" in result.lines[0]), "internal fields stay internal");
});

test("a quantity far from its text is recovered from a second, compacted read", async () => {
  let calls = 0;
  const result = await scanScopePdf(fakePdf(), async () => (++calls === 1 ? [box("1. Baseboard - 3 1/4\"", 20, 100, 300)] : [box("1. Baseboard 120.00 LF", 0, 30, 400)]));
  assert.equal(calls, 2);
  assert.deepEqual([result.lines[0].quantity, result.lines[0].unit, result.lines[0].status], [120, "LF", "included"]);
  assert.deepEqual(result.lines[0].doubts, ["quantity_recovered"]);
});

test("non PDFs, PDFs without scanned pages and very long PDFs are rejected", () => {
  assert.throws(() => extractPages(Buffer.from("hello")), ScopeScanError);
  assert.throws(() => extractPages(Buffer.from("%PDF-1.4\n")), /escaneadas|scanned/i);
  assert.throws(() => extractPages(fakePdf(undefined, MAX_SCAN_PAGES + 1)), /split/);
  assert.equal(extractPages(fakePdf(undefined, 3)).length, 3);
});

// Captured shape of `tesseract page.png stdout tsv`: level 5 rows are words.
const TSV = [
  "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
  "1\t1\t0\t0\t0\t0\t0\t0\t800\t600\t-1\t",
  "4\t1\t1\t1\t1\t0\t20\t100\t760\t22\t-1\t",
  "5\t1\t1\t1\t1\t1\t20\t100\t20\t20\t96.1\t1.",
  "5\t1\t1\t1\t1\t2\t60\t101\t110\t21\t95.0\tBaseboard",
  "5\t1\t1\t1\t1\t3\t700\t100\t40\t20\t91.2\t19.50",
  "5\t1\t1\t1\t1\t4\t745\t100\t35\t20\t90.0\tLF",
  "5\t1\t1\t1\t2\t1\t20\t150\t60\t20\t-1\t",
  "5\t1\t2\t1\t1\t1\t20\t150\t20\t20\t88.0\t2.",
  "5\t1\t2\t1\t1\t2\t60\t150\t130\t20\t87.5\tRefrigerator",
].join("\n");

test("Tesseract words are joined back into its own lines, with one box each", () => {
  const boxes = boxesFromTesseractTsv(TSV);
  assert.deepEqual(boxes, [
    { x: 20, y: 100, right: 780, bottom: 122, text: "1. Baseboard 19.50 LF" },
    { x: 20, y: 150, right: 190, bottom: 170, text: "2. Refrigerator" },
  ]);
  const items = parsePage(boxes, 1, { ext: "png", data: Buffer.alloc(0), width: W, height: H });
  assert.deepEqual(items.map((i) => [i.item, i.quantity, i.unit, i.group]), [[1, 19.5, "LF", "baseboard"], [2, null, null, ""]], "no unit, no group: wording alone never classifies");
});

test("the Tesseract engine runs locally on a temp copy of the page and cleans it up", async () => {
  let seen;
  const ocr = tesseractOcr({ command: "tess", run: async (file, args) => { seen = { file, args, existed: existsSync(args[0]) }; return TSV; } });
  const boxes = await ocr({ ext: "png", data: Buffer.from("fake") });
  assert.equal(boxes.length, 2);
  assert.equal(seen.file, "tess");
  assert.deepEqual(seen.args.slice(1), ["stdout", "-l", "eng", "--psm", "4", "tsv"]);
  assert.ok(seen.existed, "the page was on disk while the OCR ran");
  assert.ok(!existsSync(seen.args[0]), "and is gone afterwards");
});

test("Windows OCR output is parsed and blank or broken rows are dropped", () => {
  assert.deepEqual(boxesFromWindowsOcr("20\t100\t300\t120\t1. Baseboard\r\nx\ty\tz\tw\tbad\r\n5\t5\t9\t9\t \r\n"), [{ x: 20, y: 100, right: 300, bottom: 120, text: "1. Baseboard" }]);
});

test("engine choice: Windows locally, Tesseract on the server, and nothing unknown", () => {
  assert.equal(ocrFromEnv({}, "win32").name, "windows");
  assert.equal(ocrFromEnv({}, "linux").name, "tesseract");
  assert.equal(ocrFromEnv({ SEMSE_SCAN_OCR: "tesseract" }, "win32").name, "tesseract");
  assert.throws(() => ocrFromEnv({ SEMSE_SCAN_OCR: "windows" }, "linux"), OcrUnavailableError);
  assert.throws(() => ocrFromEnv({ SEMSE_SCAN_OCR: "cloud" }, "linux"), OcrUnavailableError);
});

const env = { NODE_ENV: "development", SEMSE_LOCAL_RESTORATION_ESTIMATE: "1" };
const KEY = "tenants/t1/evidence/1700000000-abc_DEF.pdf";
const request = (over = {}) => ({
  env, roles: ["PRO"], tenantId: "t1", body: { key: KEY },
  ownedElsewhere: async () => false, stat: async () => ({ exists: true, sizeBytes: 1000 }),
  read: async () => Buffer.from("%PDF-1.4 fictitious"),
  scan: async (pdf) => ({ bytes: pdf.length }),
  ...over,
});

test("scan request: gate first, then the key, then the file", async () => {
  assert.deepEqual(await handleScopeScanRequest(request()), { bytes: 19 });
  await assert.rejects(handleScopeScanRequest(request({ env: { ...env, NODE_ENV: "production" } })), RestorationEstimateUnavailableError);
  await assert.rejects(handleScopeScanRequest(request({ roles: ["CLIENT"] })), RestorationEstimateUnavailableError);
  for (const key of ["tenants/t2/evidence/a.pdf", "tenants/t1/evidence/../t2/evidence/a.pdf", "tenants/t1/evidence/a.png", "tenants/t1/evidence/sub/a.pdf", 7, undefined])
    await assert.rejects(handleScopeScanRequest(request({ body: { key } })), RestorationEstimateInvalidError, String(key));
  await assert.rejects(handleScopeScanRequest(request({ stat: async () => ({ exists: false, sizeBytes: 0 }) })), ScopeScanFileNotFoundError);
  await assert.rejects(handleScopeScanRequest(request({ stat: async () => ({ exists: true, sizeBytes: 12_000_001 }) })), /12 MB/);
  await assert.rejects(handleScopeScanRequest(request({ read: async () => Buffer.from("<html>") })), /not a PDF/);
  assert.equal(isTenantPdfKey("t1", KEY), true);
});

test("scan request: a file of another organization looks missing and is never read", async () => {
  let read = false;
  await assert.rejects(handleScopeScanRequest(request({ ownedElsewhere: async (key) => key === KEY, read: async () => { read = true; return Buffer.from("%PDF-"); } })), ScopeScanFileNotFoundError);
  assert.equal(read, false);
});

test("scan request: nothing is read before the gate and key checks pass", async () => {
  let touched = false;
  const spy = async () => { touched = true; return { exists: true, sizeBytes: 1 }; };
  await assert.rejects(handleScopeScanRequest(request({ roles: [], stat: spy })));
  await assert.rejects(handleScopeScanRequest(request({ body: { key: "tenants/t2/evidence/a.pdf" }, stat: spy })));
  assert.equal(touched, false);
});
