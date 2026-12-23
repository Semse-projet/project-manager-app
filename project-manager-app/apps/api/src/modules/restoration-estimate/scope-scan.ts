// Reads a scanned scope PDF into scope lines: page images -> OCR -> "N. description QTY UNIT" rows.
// The OCR is injected so the same rules run with the Windows OCR on a developer machine and with
// Tesseract on the Linux server.
// Only node:zlib is imported, so this file is tested alone with `node --experimental-strip-types`.
import { deflateSync, inflateSync } from "node:zlib";

/** A piece of recognised text with its pixel box on the page image. */
export type OcrBox = { x: number; y: number; right: number; bottom: number; text: string };
/** One page image as stored in the PDF (JPEG) or rebuilt from raw pixels (PNG). */
export type PageImage = { ext: "jpg" | "png"; data: Buffer };
export type Ocr = (image: PageImage) => Promise<OcrBox[]>;

type Page = PageImage & { width?: number; height?: number; isDark?: (x: number, y: number) => boolean };
type Box = { x: number; right: number; y: number; bottom: number };

export type ScannedLine = {
  item: number;
  page: number;
  description: string;
  quantity: number | null;
  unit: string | null;
  /** Engine group, or "" when wording and unit do not both match one. */
  group: string;
  /** Room heading the line sits under, exactly as the document writes it. Null when there is none. */
  zone: string | null;
  status: "included" | "excluded" | "open";
  /** What a person should check: item_number, no_quantity, quantity_recovered. */
  doubts: string[];
  y: number;
};
export type ScanNote = { code: "missing" | "duplicated" | "no_strike_check"; values: number[] };
export type ScanResult = { pages: number; lines: ScannedLine[]; dailyRates: { amount: number; page: number }[]; notes: ScanNote[] };

export class ScopeScanError extends Error {}

export const MAX_SCAN_PAGES = 40;

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const v of buf) c = CRC[(c ^ v) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4), sum = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]);
  len.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
}
function png(width: number, height: number, bits: number, channels: number, raw: Buffer, row: number) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = bits;
  head[9] = channels === 3 ? 2 : 0;
  const lines = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) raw.copy(lines, y * (row + 1) + 1, y * row, (y + 1) * row);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(lines)), chunk("IEND", Buffer.alloc(0))]);
}

/** Pixel size of a JPEG, read from its start-of-frame marker. Null when it cannot be read. */
export function jpgSize(data: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < data.length) {
    if (data[i] !== 0xff) { i++; continue; }
    const m = data[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = data.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const h = data.readUInt16BE(i + 5), w = data.readUInt16BE(i + 7);
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    i += 2 + len;
  }
  return null;
}

/** Page images of a scanner PDF, in file order. */
export function extractPages(pdf: Buffer): Page[] {
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ScopeScanError("El archivo no es un PDF / Not a PDF");
  const text = pdf.toString("latin1"), pages: Page[] = [];
  for (const m of text.matchAll(/\d+\s+\d+\s+obj\s*<<((?:(?!endobj)[\s\S])*?)>>\s*stream\r?\n/g)) {
    const dict = m[1];
    if (!/\/Subtype\s*\/Image/.test(dict)) continue;
    const num = (k: string) => Number(dict.match(new RegExp(`/${k}\\s+(\\d+)`))?.[1]);
    const width = num("Width"), height = num("Height"), bits = num("BitsPerComponent");
    if (!(width >= 400 && height >= 400) || width * height > 40_000_000) continue; // logos and absurd sizes
    const start = (m.index ?? 0) + m[0].length, data = pdf.subarray(start, text.indexOf("endstream", start));
    if (/\/DCTDecode/.test(dict)) { pages.push({ ext: "jpg", data, ...(jpgSize(data) ?? {}) }); continue; }
    if (!/\/FlateDecode/.test(dict) || /\/Predictor/.test(dict) || ![1, 8].includes(bits)) continue;
    const raw = inflateSync(data, { maxOutputLength: width * height * 3 + 1024 });
    const channels = bits === 8 && raw.length >= width * height * 3 ? 3 : 1;
    const row = Math.ceil((width * channels * bits) / 8);
    if (raw.length < row * height) continue;
    const isDark = bits === 1
      ? (x: number, y: number) => !((raw[y * row + (x >> 3)] >> (7 - (x & 7))) & 1)
      : (x: number, y: number) => raw[y * row + x * channels] < 128;
    pages.push({ ext: "png", data: png(width, height, bits, channels, raw, row), isDark, width, height });
  }
  if (!pages.length) throw new ScopeScanError("No encontré páginas escaneadas legibles en el PDF / No readable scanned pages in the PDF");
  if (pages.length > MAX_SCAN_PAGES) throw new ScopeScanError(`El PDF tiene más de ${MAX_SCAN_PAGES} páginas; divídelo / The PDF has more than ${MAX_SCAN_PAGES} pages; split it`);
  return pages;
}

/** OCR skips a figure that sits far from its text. Redraw those rows with the quantity next to the description. */
function compactRows(page: Required<Pick<Page, "width" | "height" | "isDark">>, items: { mid: number; right: number }[]) {
  const ROW = 44, GAP = 90, W = page.width, H = items.length * GAP, raw = Buffer.alloc(W * H, 255);
  // The right edge of a scan often carries a black border; leave it out.
  const column = Math.floor(page.width * 0.78), edge = Math.floor(page.width * 0.96);
  items.forEach((item, i) => {
    const top = Math.round(item.mid) - ROW / 2, textEnd = Math.min(column, Math.ceil(item.right) + 24);
    let figure = column;
    const inked = (x: number) => {
      for (let y = Math.max(0, top + 6); y < Math.min(page.height, top + ROW - 6); y++) if (page.isDark(x, y)) return true;
      return false;
    };
    while (figure < edge && !inked(figure)) figure++;
    for (let y = 0; y < ROW; y++) {
      const from = top + y, to = i * GAP + 20 + y;
      if (from < 0 || from >= page.height) continue;
      for (let x = 0; x < textEnd; x++) if (page.isDark(x, from)) raw[to * W + x] = 0;
      for (let x = figure; x < edge; x++) {
        const at = textEnd + x - figure;
        if (at < W && page.isDark(x, from)) raw[to * W + at] = 0;
      }
    }
  });
  return { image: { ext: "png" as const, data: png(W, H, 8, 1, raw, W) }, mids: items.map((_, i) => i * GAP + 20 + ROW / 2) };
}

/** True when one near-continuous horizontal stroke crosses the middle of the text box. */
export function isStruck(page: Page, box: Box): boolean {
  if (!page.isDark || !page.width) return false;
  const left = Math.max(1, box.x + 2), right = Math.min(page.width - 2, box.right - 2), h = box.bottom - box.y;
  if (right - left < 60) return false;
  for (let y = Math.round(box.y + h * 0.2); y <= Math.round(box.y + h * 0.8); y++) {
    let dark = 0;
    // A scanned stroke can be slightly tilted, so look one pixel above and below.
    for (let x = left; x <= right; x++) if (page.isDark(x, y) || page.isDark(x, y - 1) || page.isDark(x, y + 1)) dark++;
    if (dark / (right - left + 1) > 0.92) return true;
  }
  return false;
}

// A line is mapped to an engine activity only when both wording and unit agree.
const GROUPS: [string, RegExp, string | null][] = [
  ["debris_protection", /under (the )?(dumpster|container)|lumber under|2\W{0,3}x\W{0,3}10\W{0,3} ?lumber/i, "LF"],
  ["debris", /dumpster|debris/i, "EA"],
  ["protection", /plastic/i, "SF"],
  ["trim_mask", /mask and prep/i, "LF"],
  ["trim_finish", /(seal|paint)[^.]*baseboard/i, "LF"],
  ["baseboard", /^baseboard/i, "LF"],
  ["drywall", /drywall per LF/i, "LF"],
  ["drywall_finish", /\bsand(ing)?\b.*drywall|drywall.*\bsand(ing)?\b/i, "LF"],
  ["texture", /textur/i, "SF"],
  ["primer", /\bPVA\b/i, "SF"],
  ["wall_paint", /paint.{0,16}alls?\b.*(two|2) coats/i, "SF"],
  ["insulation_R13", /R ?-?13\b/i, "SF"],
  ["bifold", /bi-?fold/i, "EA"],
  ["cabinet", /lower cabinet|cabinetry - lower/i, "LF"],
  ["appliance", /refrigerator|dishwasher|appliance|\brange\b/i, "EA"],
  ["touchup", /touch-? ?up|final clean/i, "EA"],
  ["fees", /taxes|permits|fees/i, null],
];
export const groupFor = (description: string, unit: string | null) => GROUPS.find(([, re, u]) => re.test(description) && (u === null || u === unit))?.[0] ?? "";

const QTY = /(?:^|\s)([\d,]*\d[.,]\d{2})\s*(LF|SF|EA|DA|SY|HR|CY|MO|WK)\s*$/i;
// A decimal such as "19.50 LF" is a measurement, not item 19.
const toNumber = (s: string) => Number(s.replace(/,(?=\d{2}$)/, ".").replace(/,/g, ""));
const NUMBER = /^([0-9IlO|]{1,3})\s?[.,](?!\d)\s*(?=\S)/;

const ROOM = "(?:kitchen|(?:living|family|dining|laundry|utility|mud|bed|bath|powder|sun|play|storage) ?room|bath|hall(?: ?way)?|(?:walk-in )?closet|garage|laundry|basement|attic|office|den|foyer|entry(?: ?way)?|stair(?:s|way|well)?|pantry|cocina|sala|comedor|dormitorio|rec[aá]mara|habitaci[oó]n|cuarto|ba[nñ]o|pasillo|cl[oó]set|garaje|lavander[ií]a|s[oó]tano|[aá]tico|oficina|entrada|escaleras?)";
const HEADING = new RegExp(`^(?:(?:room|area|zone|zona|[aá]rea)\\s*[:#-]?\\s*)?((?:(?:master|main|primary|principal|guest|half|front|rear|back|left|right|upper|lower|upstairs|downstairs|north|south|east|west)\\s+)*${ROOM}(?:\\s+(?:principal|de visitas))?(?:\\s*#?\\s*\\d{1,2})?)\\s*:?$`, "i");
/** Room name when the row is nothing but a room heading; null for notes, totals and drawing labels. */
export const roomHeading = (text: string): string | null => HEADING.exec(text)?.[1].trim() ?? null;

type Found = ScannedLine & { struck: boolean; mid: number; right: number };

function rowsOf(boxes: OcrBox[], tolerance: number) {
  const rows: { mid: number; parts: OcrBox[] }[] = [];
  for (const b of [...boxes].sort((a, c) => a.y + a.bottom - (c.y + c.bottom))) {
    const mid = (b.y + b.bottom) / 2, row = rows.at(-1);
    if (row && Math.abs(mid - row.mid) < tolerance) row.parts.push(b);
    else rows.push({ mid, parts: [b] });
  }
  return rows;
}

/**
 * Join OCR fragments into visual rows and keep those that look like "N. description QTY UNIT".
 * `under` carries the current room heading from one page to the next.
 */
export function parsePage(boxes: OcrBox[], pageNumber: number, page: Page = { ext: "jpg", data: Buffer.alloc(0) }, under: { zone: string | null } = { zone: null }): Found[] {
  const items: Found[] = [];
  for (const row of rowsOf(boxes, 16)) {
    const parts = row.parts.sort((a, b) => a.x - b.x);
    let text = parts.map((p) => p.text).join(" ").replace(/\s+/g, " ").trim();
    // Item numbers and room headings sit in the left margin; anything indented further is a note or a drawing label.
    if (page.width && parts[0].x > page.width * 0.2) continue;
    const n = text.match(NUMBER);
    if (!n) { under.zone = roomHeading(text) ?? under.zone; continue; }
    const item = Number(n[1].replace(/[Il|]/g, "1").replace(/O/g, "0"));
    if (!item) continue;
    const doubts = /[IlO|]/.test(n[1]) ? ["item_number"] : [];
    text = text.slice(n[0].length);
    const q = text.match(QTY);
    const quantity = q ? toNumber(q[1]) : null;
    const unit = q ? q[2].toUpperCase() : null;
    const description = (q ? text.slice(0, q.index) : text).trim();
    if (!/[A-Za-z]{3}/.test(description)) continue;
    // Measure the stroke over the description only, not the gap before the quantity column.
    const words = parts.filter((p) => /[A-Za-z]{3}/.test(p.text));
    const box = words.length ? { x: words[0].x, right: Math.max(...words.map((p) => p.right)), y: Math.min(...words.map((p) => p.y)), bottom: Math.max(...words.map((p) => p.bottom)) } : null;
    const struck = box ? isStruck(page, box) : false;
    // "As incurred" charges have no agreed amount, whatever figure sits next to them.
    const incurred = /as incurred/i.test(text);
    const status = struck ? "excluded" : quantity === null || incurred || /taxes.*(permits|fees)/i.test(description) ? "open" : "included";
    if (quantity === null && status === "open" && !struck && !incurred) doubts.push("no_quantity");
    items.push({ item, page: pageNumber, description, quantity, unit, group: groupFor(description, unit), zone: under.zone, status, struck, doubts, y: Math.round(row.mid), mid: row.mid, right: box?.right ?? 0 });
  }
  return items;
}

/** Fill missing quantities from strip boxes that sit on the same visual row. */
export function fillQuantities(items: Found[], boxes: OcrBox[], mids: number[]): Found[] {
  for (const [i, item] of items.entries()) {
    const row = boxes.filter((b) => Math.abs((b.y + b.bottom) / 2 - mids[i]) < 30).sort((a, c) => a.x - c.x).map((b) => b.text).join(" ").trim();
    const hit = row.match(QTY);
    if (!hit) continue;
    item.quantity = toNumber(hit[1]);
    item.unit = hit[2].toUpperCase();
    item.group = groupFor(item.description, item.unit);
    item.status = "included";
    item.doubts = [...item.doubts.filter((d) => d !== "no_quantity"), "quantity_recovered"];
  }
  return items;
}

/** Problems a person has to look at before trusting the list. */
export function reviewNotes(items: { item: number }[], pages: Page[]): ScanNote[] {
  const notes: ScanNote[] = [], seen = new Set(items.map((i) => i.item)), max = Math.max(0, ...seen);
  const missing = Array.from({ length: max }, (_, i) => i + 1).filter((n) => !seen.has(n));
  if (missing.length) notes.push({ code: "missing", values: missing });
  if (seen.size !== items.length) notes.push({ code: "duplicated", values: [...new Set(items.filter((a, i) => items.findIndex((b) => b.item === a.item) !== i).map((a) => a.item))] });
  if (pages.some((p) => !p.isDark)) notes.push({ code: "no_strike_check", values: [] });
  return notes;
}

/** Only an explicitly labeled standalone USD daily charge is a candidate, never a total or a unit rate. */
export function findDailyRates(boxes: OcrBox[], pageNumber: number, page: Page = { ext: "jpg", data: Buffer.alloc(0) }) {
  return rowsOf(boxes, 12).flatMap(({ parts }) => {
    const ordered = parts.sort((a, b) => a.x - b.x);
    const text = ordered.map((b) => b.text).join(" ").replace(/\s+/g, " ").trim();
    const hit = text.match(/^(?:cobro por jornada|precio por jornada|precio por d[ií]a|daily (?:billing rate|charge|price)|(?:charge|price) per day|agreed daily rate)\s*[:=]\s*(?:USD\s*\$?\s*|\$\s*)(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+(?:[.,]\d{2})?)\s*$/iu);
    if (!hit) return [];
    const box = { x: ordered[0].x, right: Math.max(...ordered.map((b) => b.right)), y: Math.min(...ordered.map((b) => b.y)), bottom: Math.max(...ordered.map((b) => b.bottom)) };
    if (isStruck(page, box)) return [];
    const amount = Number(hit[1].replace(/,(?=\d{2}$)/, ".").replace(/,/g, ""));
    return Number.isFinite(amount) && amount > 0 ? [{ amount, page: pageNumber }] : [];
  });
}

/** The whole read. Page images stay in memory; nothing is written by this function. */
export async function scanScopePdf(pdf: Buffer, ocr: Ocr): Promise<ScanResult> {
  const pages = extractPages(pdf);
  const under = { zone: null as string | null };
  const lines: ScannedLine[] = [], dailyRates: ScanResult["dailyRates"] = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const boxes = await ocr({ ext: page.ext, data: page.data });
    const found = parsePage(boxes, i + 1, page, under);
    dailyRates.push(...findDailyRates(boxes, i + 1, page));
    const unread = found.filter((f) => f.quantity === null && !f.struck);
    if (page.isDark && page.width && page.height && unread.length) {
      const compact = compactRows({ width: page.width, height: page.height, isDark: page.isDark }, unread);
      fillQuantities(unread, await ocr(compact.image), compact.mids);
    }
    lines.push(...found.map(({ struck: _s, mid: _m, right: _r, ...line }) => line));
  }
  return { pages: pages.length, lines, dailyRates, notes: reviewNotes(lines, pages) };
}
