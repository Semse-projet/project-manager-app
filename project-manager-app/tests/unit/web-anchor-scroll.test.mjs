import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (path) => readFile(new URL(`../../apps/web/${path}`, import.meta.url), "utf8");

test("smooth scrolling is enabled only after the initial load", async () => {
  const [layout, component, source] = await Promise.all([
    read("app/layout.tsx"),
    read("components/smooth-anchor-scroll.tsx"),
    read("app/globals.css"),
  ]);
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*html\[data-smooth-scroll\]\s*\{\s*scroll-behavior:\s*smooth;/;

  assert.doesNotMatch(layout, /<html[^>]*scroll-smooth/);
  assert.match(layout, /<SmoothAnchorScroll \/>/);
  assert.match(component, /addEventListener\("load"/);
  assert.match(css, rule);

  // Every block before the rule must be closed, or it only applies inside that block.
  const before = css.slice(0, css.search(rule));
  assert.equal(before.split("{").length, before.split("}").length);
});

test("the testimonials section does not grow after mount", async () => {
  const carousel = await read("components/landing/testimonials-carousel.tsx");

  assert.doesNotMatch(carousel, /useState<PublicLandingTestimonial\[\]>\(\[\]\)/);
});
