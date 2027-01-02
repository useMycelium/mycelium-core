import test from "node:test";
import assert from "node:assert/strict";
import { summarize, selectGoals, measure } from "./measure.mjs";
import { languages } from "./run.mjs";
import { page, advisory } from "./view.mjs";
function row(label, p50, p95, mean, bytes, valid = true) {
  const perRound = Array.from({ length: 11 }, () => ({ p50, p95 }));
  return {
    label,
    valid,
    success: { mean },
    bytes,
    time: { success: { p50, p95, perRound } },
  };
}
const rust = row("rust.so", 10, 20, 80, 100);
test("an invalid build cannot win any goal, ties keep Rust", () => {
  const rows = [
    rust,
    row("changed", 1, 1, 1, 1, false),
    row("tie", 10, 20, 80, 100),
  ];
  assert.deepEqual(selectGoals(rows, 1000), {
    compute: "rust.so",
    speed: "rust.so",
    size: "rust.so",
  });
});
test("each goal can pick a different build", () => {
  const rows = [
    rust,
    row("fast", 9, 17, 78, 90),
    row("small", 10, 19.4, 80, 50),
    row("compute", 11, 17, 60, 99),
  ];
  assert.deepEqual(selectGoals(rows, 1000), {
    compute: "compute",
    speed: "fast",
    size: "small",
  });
});
test("speed needs enough unique successes, rounds, consistent gains and no p50 regression", () => {
  const b = row("fast", 9, 19, 78, 90);
  assert.equal(selectGoals([rust, b], 200).speed, "fast");
  assert.equal(selectGoals([rust, b], 199).speed, "rust.so");
  assert.equal(
    selectGoals([rust, row("x", 11, 15, 78, 90)], 200).speed,
    "rust.so",
  );
  assert.equal(
    selectGoals([rust, row("x", 10, 19.01, 78, 90)], 200).speed,
    "rust.so",
  );
  b.time.success.perRound.fill({ p95: 21 }, 0, 3);
  assert.equal(selectGoals([rust, b], 200).speed, "rust.so");
  b.time.success.perRound.pop();
  assert.throws(() => selectGoals([rust, b], 200), /Incomplete/);
  const a = row("rust.so", 10, 20, 80, 100),
    c = row("fast", 9, 17, 78, 90);
  a.time.success.perRound.length = c.time.success.perRound.length = 8;
  assert.equal(selectGoals([a, c], 200).speed, "rust.so");
});
test("nearest rank percentile and input guards", () => {
  assert.deepEqual(summarize(Array.from({ length: 20 }, (_, i) => 20 - i)), {
    n: 20,
    p50: 10,
    p95: 19,
    max: 20,
    mean: 10.5,
  });
  for (const v of [[], [NaN], [0], [-1]]) assert.throws(() => summarize(v));
  const { builds, raw } = languages(40);
  assert.throws(() => measure([builds[0], builds[0]], raw, 1), /Duplicate/);
  assert.throws(() => measure(builds, raw, 0), /rounds/);
});
test("real four-language timing checks all errors and keeps repeated timings out of coverage", () => {
  const { builds, raw } = languages(40);
  const d = measure(builds, raw, 2);
  assert.equal(d.good, 40);
  assert.equal(d.fail, 8);
  assert.equal(d.goals.compute, "Mycelium sBPF");
  assert.equal(d.goals.speed, "rust.so");
  assert.deepEqual(
    d.rows.map((r) => r.changed),
    [0, 8, 0, 8, 0],
  );
  assert.deepEqual(
    d.rows.map((r) => r.valid),
    [true, false, false, false, true],
  );
  assert.equal(d.samples.length, 2 * 128 * 5);
  assert.equal(d.rows[0].time.reject.perRound[1].n, 64);
  assert.equal(d.rows[0].reject.n, 8);
  assert.match(advisory(d), /Excluded Crust/);
  assert.ok(page(d).includes("recorded with Core v0.48.0"));
  assert.ok(page({ ...d, coreVersion: "1.2.3" }).includes("recorded with Core v1.2.3"));
  assert.ok(!page(d, { ...d, coreVersion: "1.2.3" }).includes("recorded with Core"));
  assert.ok(!page({ ...d, coreVersion: "<img>" }).includes("<img>"));
  assert.ok(!page({ ...d, tag: "</script><img>" }).includes("</script><img>"));
});
