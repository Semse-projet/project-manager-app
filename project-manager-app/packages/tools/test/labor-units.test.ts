import test from "node:test";
import assert from "node:assert/strict";
import { estimateLabor } from "../dist/index.js";

const base = {baseHours:16, crewSize:2, ratePerHour:28, difficulty:"moderate" as const};
test("16 person hours cost 448 with two workers", () => {
  const r = estimateLabor(base);
  assert.equal(r.totalCost,448);
  assert.equal(r.days,1);
  assert.equal(r.personHours,16);
});
test("16 elapsed hours cost 896 with two workers over two shifts", () => {
  const r = estimateLabor({...base,hourUnit:"crew"});
  assert.equal(r.totalCost,896);
  assert.equal(r.days,2);
  assert.equal(r.personHours,32);
});
test("more workers shorten the schedule without multiplying fixed effort", () => {
  for (const crewSize of [1,2,3,4]) {
    const r = estimateLabor({...base,crewSize,baseHours:24,hourUnit:"person"});
    assert.equal(r.totalCost,672);
    assert.equal(r.days,Math.ceil(3/crewSize));
  }
});
test("reject ambiguous units and nonfinite amounts", () => {
  for (const bad of [{hourUnit:"day"},{baseHours:NaN},{ratePerHour:-1},{crewSize:Infinity}])
    assert.throws(()=>estimateLabor({...base,...bad} as typeof base), RangeError);
});
test("uncalibrated trade preserves cost and flags the assumed unit", () => {
  const r = estimateLabor({...base,hourUnit:"legacy-crew"});
  assert.equal(r.totalCost,896);
  assert.equal(r.days,2);
  assert.match(r.notes.join(" "), /sin calibrar/);
});
test("fractional effort uses unrounded hours and rounds money once", () => {
  const r = estimateLabor({...base,baseHours:16.001,hourUnit:"person"});
  assert.equal(r.totalCost,448.03);
  assert.equal(r.days,2);
});
