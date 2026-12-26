import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "../..");

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

test("client job detail reserves mobile clearance below its final content", () => {
  const source = read("apps/web/app/(app)/client/jobs/[jobId]/page.tsx");

  assert.match(source, /<div className="pb-24 md:pb-0"/);
});

test("client professional matching uses product language instead of algorithm internals", () => {
  const source = read("apps/web/app/(app)/client/professionals/page.tsx");
  const dict = read("apps/web/lib/language-context.tsx");

  assert.doesNotMatch(source, /Jaccard/i);
  assert.doesNotMatch(dict, /Jaccard/i);
  assert.match(source, /t\("pros\.subtitle"\)/);
  assert.match(dict, /"pros\.subtitle": "Encuentra profesionales compatibles con tu trabajo"/);
  assert.match(dict, /"pros\.badge": "Matching SEMSE"/);
  assert.match(dict, /"pros\.topSort": "Ordenados por confianza"/);
  assert.match(dict, /rankeados por compatibilidad/);
});
