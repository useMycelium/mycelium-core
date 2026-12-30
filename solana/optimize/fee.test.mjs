import test from "node:test";
import assert from "node:assert/strict";
import { specialize } from "./fee.mjs";
import { assess, baseline, extended, enforce } from "./study.mjs";
import { digest } from "../fixtures.mjs";
import { fixtures } from "../behavior.mjs";

const rust=baseline();
const candidate=specialize(rust);
test("exact build only, deterministic output, unchanged input",()=>{
  assert.equal(digest(candidate),"d5eb20119b0d4e422f6cda3a4414e809e93bf96ea127db52d257cba5784da120");
  assert.deepEqual(specialize(rust),candidate);
  assert.deepEqual(baseline(),rust);
  const other=Buffer.from(rust);
  other[other.length-1]^=1;
  assert.throws(()=>specialize(other),/Unsupported/);
  assert.throws(()=>specialize(rust.subarray(0,120)),/Unsupported/);
});
const [valid,guards]=fixtures("calc",10000,2);
const rows=[valid,guards,...extended()].map(s=>assess(rust,candidate,s));
test("all 14116 comparisons preserve outcomes and never increase CU",()=>{
  enforce(rows);
  assert.deepEqual(rows[1].codes,Array(8).fill(2));
  assert.equal(rows[0].success.before.mean,46);
  assert.equal(rows[0].success.after.mean,38);
  assert.equal(rows[2].counts.expectedRejections,3776);
  assert.deepEqual(rows.slice(3).flatMap(r=>r.codes),Array(12).fill(1));
});
test("missing suites, changed errors, inconclusive inputs and higher costs block acceptance",()=>{
  assert.throws(()=>enforce(rows.slice(1)));
  for(const key of ["differences","inconclusive","overBudget","matched","cases","expectedRejections"]) {
    const x=structuredClone(rows);
    x[0].counts[key]++;
    assert.throws(()=>enforce(x));
  }
  const x=structuredClone(rows);
  x[1].higherRejectionCU=1;
  assert.throws(()=>enforce(x));
  const y=structuredClone(rows);
  y[0].success.after.mean=46;
  assert.throws(()=>enforce(y));
});
test("the independent fee oracle detects a wrong divisor, even on identical programs",()=>{
  const altered=Buffer.from(candidate);
  altered.writeInt32LE(9999,120+34*8+4);
  assert.throws(()=>assess(altered,altered,{...valid,cases:[valid.cases[1]]}),/oracle failed/);
});
