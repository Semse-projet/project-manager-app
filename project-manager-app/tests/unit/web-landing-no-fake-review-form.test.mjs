import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (path) => readFile(new URL(`../../apps/web/${path}`, import.meta.url), "utf8");

test("landing carousel cannot create reviews that are not saved anywhere", async () => {
  const carousel = await read("components/landing/testimonials-carousel.tsx");

  assert.doesNotMatch(carousel, /<form|handleFormSubmit|Publicar Valoración|custom-\$\{Date\.now\(\)\}/);
  assert.doesNotMatch(carousel, /setItems/);
});

test("marketplace demo labels its candidates as examples, not real people", async () => {
  const modulePage = await read("app/(public)/modules/[id]/page.tsx");

  assert.doesNotMatch(modulePage, /Ing\. Carlos Mendieta|Marcos Torres|"Adrián Reyes"/);
  assert.match(modulePage, /Profesional de ejemplo A/);
  assert.match(modulePage, /no son profesionales reales/);
});
