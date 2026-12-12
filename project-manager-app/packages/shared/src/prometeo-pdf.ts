export type PrometeoPdfInput = {
  title: string;
  body: string;
};

function pdfString(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 63;
    if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else if (code >= 32 && code <= 126) out += ch;
    else if (code <= 255) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += "?";
  }
  return out;
}

export function plainPrometeoText(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function wrap(value: string, width = 88): string[] {
  const words = plainPrometeoText(value).split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = word.slice(0, width);
    } else {
      line = next.slice(0, width);
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 36);
}

function pageStream(input: PrometeoPdfInput): string {
  const lines = wrap(input.body);
  const title = pdfString(input.title.slice(0, 88) || "Prometeo");
  const body = lines.map((line, index) => `${index === 0 ? "" : "0 -14 Td\n"}(${pdfString(line)}) Tj`).join("\n");
  return [
    "0.102 0.227 0.196 rg",
    "48 742 28 28 re f",
    "1 1 1 rg",
    "BT /F1 14 Tf 55 750 Td (S) Tj ET",
    "0 0 0 rg",
    "BT /F1 16 Tf 86 750 Td (SEMSE) Tj ET",
    `BT /F1 12 Tf 48 714 Td (${title}) Tj ET`,
    "BT /F1 10 Tf 48 692 Td",
    body || "( ) Tj",
    "ET",
  ].join("\n");
}

/** PDF mínimo, Helvetica WinAnsi, con la marca SEMSE dibujada. */
export function buildPrometeoPdf(input: PrometeoPdfInput): Uint8Array {
  const stream = pageStream(input);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    body += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}
