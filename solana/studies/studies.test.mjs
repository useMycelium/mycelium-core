import assert from "node:assert/strict";
import test from "node:test";
import { parseFixture } from "../fixtures.mjs";
import { fixture, oracle, expected } from "./timelock/fixture.mjs";
import { judge } from "./timelock/study.mjs";
import {
  sequence,
  signatures,
  summarize,
  validate,
  plan,
} from "./token/study.mjs";

test("signatures enforced on both token builds", signatures);
test("signed payout, delegate, full-width and rollback checks", async () => {
  const rows = await sequence(100);
  assert(rows.history[0].before.a > BigInt(Number.MAX_SAFE_INTEGER));
  assert.equal(rows.history[5].after.allowance, 0n);
  assert.equal(rows.history[6].error, 4);
  assert.equal(rows.history[9].index, 1);
  assert.deepEqual(rows.history[9].before, rows.history[9].after);
  assert.equal(rows.history[10].after.c, 101n);
  assert.throws(() => plan(0));
});
test("missing, inconsistent and invalid cost rows stop the study", async () => {
  const rows = [await sequence(1)];
  const summary = summarize(rows);
  assert.equal(summary.moved, 1);
  assert.equal(summary.higher, 2);
  assert.deepEqual(
    summary.costs.map((c) => [c.plain, c.batch]),
    [
      [152, 359],
      [257, 453],
    ],
  );
  for (const edit of [
    (r) => r.history.pop(),
    (r) => r.modern.pop(),
    (r) => (r.history[1] = r.history[0]),
    (r) => (r.history[9].error = 0),
    (r) => (r.modern[0].batchIndex = 1),
    (r) => r.modern[1].plain++,
    (r) => (r.modern[0].batch = 0),
    (r) => r.history[0].after.a++,
  ]) {
    const copy = structuredClone(rows);
    edit(copy[0]);
    assert.throws(() => summarize(copy));
  }
  assert.throws(() => summarize([]));
});
test("token state detects byte drift and fee changes", () => {
  const a = {
    exists: true,
    address: "A",
    programAddress: "B",
    lamports: 1n,
    executable: false,
    space: 1n,
    data: Buffer.of(0),
  };
  validate(a, a);
  for (const patch of [
    { data: Buffer.of(1) },
    { lamports: 2n },
    { exists: false },
    { programAddress: "C" },
    { executable: true },
  ])
    assert.throws(() => validate({ ...a, ...patch }, a));
});
test("timelock PDA layout, full-width input and expected rejection", () => {
  const f = fixture();
  const p = parseFixture(f);
  assert.equal(p.accounts[1].state.data.length, 50);
  assert.equal(p.accounts[2].state.data.length, 0);
  assert.equal(
    p.accounts[2].address,
    "A9bQ26UHAXJzJcroebr9Gw4DUxif8Uj7DCcwoEWSffAV",
  );
  assert.equal(p.cases[2].data.readBigUInt64LE(1), (1n << 64n) - 1n);
  assert.equal(p.cases.length, 1001);
  assert.equal(p.cases.at(-1).expected, 4);
  f.accounts[3].address = f.accounts[1].address;
  assert.throws(() => parseFixture(f), /Duplicate/);
});
test("proposal, counter, owner, ETA, destination and account creation are mandatory", () => {
  const out = () => ({
    outcome: "success",
    returnData: null,
    accounts: expected(1n),
  });
  oracle(out(), 1n);
  for (const edit of [
    (a) => a.pop(),
    (a) => a.splice(1, 1),
    (a) => a[0].data[42]--,
    (a) => a[1].data[34]++,
    (a) => a[1].data[43]++,
    (a) => a[1].data[51]++,
    (a) => (a[1].owner = "wrong"),
    (a) => (a[2].lamports = "1"),
  ]) {
    const r = out();
    edit(r.accounts);
    assert.throws(() => oracle(r, 1n));
  }
});
test("one higher invalid-destination cost disqualifies cheaper successes", () => {
  const base = Array(1003).fill(200),
    cand = Array(1003).fill(100);
  assert(judge(base, cand).eligible);
  assert(!judge(base, base).eligible);
  cand[1002] = 201;
  assert(!judge(base, cand).eligible);
  assert.throws(() => judge(base, cand.slice(1)));
});
