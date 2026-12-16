import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (path) => readFile(new URL(`../../apps/web/${path}`, import.meta.url), "utf8");

test("jobs feed has no invented jobs, timestamps or fake live refresh", async () => {
  const feed = await read("components/landing/featured-jobs-feed.tsx");

  assert.doesNotMatch(feed, /FALLBACK_/);
  assert.doesNotMatch(feed, /timeSince|hace \d+ (min|horas)/);
  assert.doesNotMatch(feed, /setInterval|Autorefrescando|Tiempo Real/);
  assert.doesNotMatch(feed, /Tallahassee|Orlando|Jacksonville/);
});

test("landing renders the jobs section only when the API returned jobs", async () => {
  const page = await read("app/(public)/page.tsx");

  assert.match(page, /overview\.featuredJobs\.length > 0 && \(/);
});
