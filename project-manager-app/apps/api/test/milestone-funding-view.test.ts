import test from "node:test";
import assert from "node:assert/strict";
import { classifyMilestoneFunding, fundingBlocker } from "../dist/modules/milestones/milestone-funding-view.js";

test("approved hito still requires a confirmed deposit", () => {
  assert.equal(classifyMilestoneFunding(97_000, 0, 0), "missing_deposit");
  assert.match(fundingBlocker("missing_deposit") ?? "", /no confirmed escrow deposit/);
});

test("balance must cover the whole milestone after committed debits", () => {
  assert.equal(classifyMilestoneFunding(97_000, 97_000, 1), "insufficient_funds");
  assert.equal(classifyMilestoneFunding(97_000, 100_000, 3_000), "funded");
  assert.equal(fundingBlocker("funded"), undefined);
});

test("unknown or invalid funding does not become ready", () => {
  assert.equal(classifyMilestoneFunding(0, 100_000, 0), "unverified");
  assert.equal(classifyMilestoneFunding(97_000, NaN, 0), "unverified");
  assert.match(fundingBlocker("unverified") ?? "", /not verified/);
});
