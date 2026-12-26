// Draws apps/api/test/fixtures/fictitious-scope.pdf. Run from project-manager-app/ only to change it:
//   node apps/api/test/support/make-scope-pdf.mjs
// Everything in it is invented. Page 1 is a JPEG and page 2 raw pixels, the two kinds scope-scan.ts reads;
// page 2 carries a struck line, which can only be seen on raw pixels.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { chromium } from "playwright";

const W = 1700, H = 2200;
const PAGES = [
  [["Kitchen"], ["1.  Baseboard - 3 1/4 inch", "120.00 LF"], ["2.  Mask and prep for paint", "120.00 LF"], ["3.  Seal &amp; paint baseboard", "120.00 LF"], ["4.  Seal the walls with PVA primer", "300.00 SF"], ["5.  Paint the walls - two coats", "1500.00 SF"],
    ["Bedroom"], ["6.  1/2 inch drywall per LF - up to 2 ft", "40.00 LF"], ["7.  Paint the walls - two coats", "900.00 SF"], ["8.  Baseboard - 3 1/4 inch", "80.00 LF"], ["9.  Taxes, permits &amp; fees - as incurred", ""]],
  [["Hallway"], ["10.  Baseboard - 3 1/4 inch", "25.00 LF", "struck"], ["11.  Paint the walls - two coats", "250.00 SF"]],
];
const html = (rows) => `<body style="margin:0;background:#fff;color:#000;font:40px Arial"><b style="position:absolute;left:560px;top:110px">FICTITIOUS SCOPE - TEST ONLY</b>${rows.map(([text, qty, struck], i) => {
  const at = (left) => `position:absolute;left:${left}px;top:${280 + i * 115}px;white-space:pre`;
  return qty === undefined ? `<b style="${at(120)}">${text}</b>` : `<span style="${at(120)}">${text}${struck ? '<i style="position:absolute;left:0;right:0;top:24px;height:4px;background:#000"></i>' : ""}</span><span style="${at(1250)}">${qty}</span>`;
}).join("")}</body>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(html(PAGES[0]));
const jpg = await page.screenshot({ type: "jpeg", quality: 80 });
await page.setContent(html(PAGES[1]));
const shot = (await page.screenshot({ type: "png" })).toString("base64");
const gray = Buffer.from(await page.evaluate(async ({ shot, W, H }) => {
  const img = new Image();
  img.src = "data:image/png;base64," + shot;
  await img.decode();
  const ctx = Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d");
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
  let s = "";
  for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode(...out.subarray(i, i + 8192));
  return btoa(s);
}, { shot, W, H }), "base64");
await browser.close();

const parts = [], offsets = [];
let length = 0;
const add = (b) => { const buf = Buffer.from(b, "latin1"); parts.push(buf); length += buf.length; };
const obj = (body) => { offsets.push(length); add(`${offsets.length} 0 obj\n`); for (const b of [body].flat()) add(b); add("\nendobj\n"); };
const image = (space, filter, data) => [`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /${space} /BitsPerComponent 8 /Filter /${filter} /Length ${data.length} >>\nstream\n`, data, "\nendstream"];
const sheet = (img) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 ${img} 0 R >> >> /Contents 7 0 R >>`;
add("%PDF-1.4\n");
obj("<< /Type /Catalog /Pages 2 0 R >>");
obj("<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>");
obj(sheet(5));
obj(sheet(6));
obj(image("DeviceRGB", "DCTDecode", jpg));
obj(image("DeviceGray", "FlateDecode", deflateSync(gray, { level: 9 })));
const draw = "q 612 0 0 792 0 0 cm /Im1 Do Q";
obj(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
const xref = length;
add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
writeFileSync("apps/api/test/fixtures/fictitious-scope.pdf", Buffer.concat(parts));
console.log(`fictitious-scope.pdf: ${length} bytes`);
