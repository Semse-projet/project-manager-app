import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (path) => readFile(new URL(`../../apps/web/${path}`, import.meta.url), "utf8");

test("landing carousels contain no invented reviews or professionals", async () => {
  const [testimonials, professionals] = await Promise.all([
    read("components/landing/testimonials-carousel.tsx"),
    read("components/landing/professionals-carousel.tsx"),
  ]);

  for (const source of [testimonials, professionals]) {
    assert.doesNotMatch(source, /FALLBACK_/);
    // Literal people in object data; form placeholders such as "Ej: ..." are fine.
    assert.doesNotMatch(source, /(displayName|authorName|targetName):\s*"/);
  }
});

test("landing only renders social proof the API returned", async () => {
  const page = await read("app/(public)/page.tsx");

  assert.match(page, /overview\.testimonials\.length > 0 && \(/);
  assert.match(page, /overview\.topProfessionals\.length > 0 \? \(/);
  // The header links to /#profesionales, so the anchor must exist in both states.
  assert.equal(page.match(/id="profesionales"/g)?.length, 2);
});
