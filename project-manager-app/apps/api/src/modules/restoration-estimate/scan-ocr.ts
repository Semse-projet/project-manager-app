// OCR engines for scope-scan.ts. Both run on the machine that hosts the API: page images never leave it.
//  - tesseract: the Tesseract command-line program (Linux server; `apk add tesseract-ocr tesseract-ocr-data-eng`).
//  - windows:   the OCR built into Windows, for a developer machine.
// SEMSE_SCAN_OCR picks one; without it, Windows uses "windows" and everything else "tesseract".
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Ocr, OcrBox, PageImage } from "./scope-scan.js";

export class OcrUnavailableError extends Error {}

type Run = (file: string, args: string[], timeoutMs: number) => Promise<string>;

const run: Run = (file, args, timeoutMs) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { encoding: "utf8", timeout: timeoutMs, maxBuffer: 8_000_000, windowsHide: true }, (error, stdout) => {
      if (error) {
        const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
        reject(missing ? new OcrUnavailableError(`OCR program not found: ${file}`) : new Error("OCR failed"));
      } else resolve(stdout);
    }),
  );

/** Writes the image to a private temp folder for the OCR program, and always removes it. */
async function withTempImage<T>(image: PageImage, use: (path: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "semse-ocr-"));
  try {
    const path = join(dir, `page.${image.ext}`);
    await writeFile(path, image.data);
    return await use(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Tesseract TSV (level page/block/paragraph/line/word, left, top, width, height, conf, text).
 * Words are joined back into Tesseract's own lines, the same unit the Windows OCR returns.
 */
export function boxesFromTesseractTsv(tsv: string): OcrBox[] {
  const lines = new Map<string, { words: { x: number; y: number; right: number; bottom: number; text: string }[] }>();
  for (const row of tsv.split(/\r?\n/).slice(1)) {
    const c = row.split("\t");
    if (c.length < 12 || c[0] !== "5") continue;
    const text = c.slice(11).join("\t").trim();
    const conf = Number(c[10]);
    if (!text || !(conf >= 0)) continue;
    const [left, top, width, height] = c.slice(6, 10).map(Number);
    if (![left, top, width, height].every(Number.isFinite)) continue;
    const key = `${c[1]}:${c[2]}:${c[3]}:${c[4]}`;
    const line = lines.get(key) ?? { words: [] };
    line.words.push({ x: left, y: top, right: left + width, bottom: top + height, text });
    lines.set(key, line);
  }
  return [...lines.values()].map(({ words }) => {
    words.sort((a, b) => a.x - b.x);
    return {
      x: words[0].x,
      y: Math.min(...words.map((w) => w.y)),
      right: Math.max(...words.map((w) => w.right)),
      bottom: Math.max(...words.map((w) => w.bottom)),
      text: words.map((w) => w.text).join(" "),
    };
  });
}

export function tesseractOcr(options: { command?: string; run?: Run } = {}): Ocr {
  const command = options.command ?? "tesseract";
  const exec = options.run ?? run;
  // psm 4: a single column of text of variable sizes, which is how scope sheets are laid out.
  return (image) => withTempImage(image, async (path) => boxesFromTesseractTsv(await exec(command, [path, "stdout", "-l", "eng", "--psm", "4", "tsv"], 90_000)));
}

/** Prints: x <tab> y <tab> right <tab> bottom <tab> text, one OCR line per row. Same as packages/tools/demo/ocr.ps1. */
const WINDOWS_SCRIPT = String.raw`param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${"`"}1'
} | Select-Object -First 1
function Wait-Op($op, [type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(); $t.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) { throw 'No OCR language installed' }
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
$stream = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Wait-Op ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$result = Wait-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
foreach ($line in $result.Lines) {
  $rects = @($line.Words) | ForEach-Object { $_ } | ForEach-Object { $_.BoundingRect }
  $x = ($rects | ForEach-Object { $_.X } | Measure-Object -Minimum).Minimum
  $y = ($rects | ForEach-Object { $_.Y } | Measure-Object -Minimum).Minimum
  $r = ($rects | ForEach-Object { $_.X + $_.Width } | Measure-Object -Maximum).Maximum
  $b = ($rects | ForEach-Object { $_.Y + $_.Height } | Measure-Object -Maximum).Maximum
  "{0}${"`"}t{1}${"`"}t{2}${"`"}t{3}${"`"}t{4}" -f [int]$x, [int]$y, [int]$r, [int]$b, $line.Text
}
$stream.Dispose()
`;

export function boxesFromWindowsOcr(out: string): OcrBox[] {
  return out.split(/\r?\n/).filter(Boolean).flatMap((l) => {
    const [x, y, right, bottom, ...text] = l.split("\t");
    const box = { x: +x, y: +y, right: +right, bottom: +bottom, text: text.join(" ").trim() };
    return [box.x, box.y, box.right, box.bottom].every(Number.isFinite) && box.text ? [box] : [];
  });
}

export function windowsOcr(options: { run?: Run } = {}): Ocr {
  const exec = options.run ?? run;
  return (image) => withTempImage(image, async (path) => {
    const script = join(path, "..", "ocr.ps1");
    await writeFile(script, WINDOWS_SCRIPT, "utf8");
    return boxesFromWindowsOcr(await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-Path", path], 60_000));
  });
}

export function ocrFromEnv(env: Record<string, string | undefined>, platform: string = process.platform): { name: "tesseract" | "windows"; ocr: Ocr } {
  const wanted = env.SEMSE_SCAN_OCR ?? (platform === "win32" ? "windows" : "tesseract");
  if (wanted === "windows") {
    if (platform !== "win32") throw new OcrUnavailableError("The Windows OCR only runs on Windows");
    return { name: "windows", ocr: windowsOcr() };
  }
  if (wanted === "tesseract") return { name: "tesseract", ocr: tesseractOcr({ command: env.SEMSE_TESSERACT_PATH || "tesseract" }) };
  throw new OcrUnavailableError(`Unknown SEMSE_SCAN_OCR value: ${wanted}`);
}
