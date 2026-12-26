import { diff, fixtures, html } from "./behavior.mjs";
import { readProgram } from "./fixtures.mjs";
import { compare } from "./compare.mjs";
import { fileURLToPath } from "node:url";
import { render } from "./behavior-report.mjs";
import { existsSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const load = (name) =>
  readProgram(
    fileURLToPath(
      new URL("../examples/behavior/" + name + ".so", import.meta.url),
    ),
  );
const runs = [
  ["identical", "counter", "counter", "sampled-match"],
  ["rewrite", "counter", "equivalent", "sampled-match"],
  ["threshold", "counter", "threshold", "different", "outcome"],
  ["increment", "counter", "increment", "different", "data"],
  ["version", "counter", "version", "different", "outcome"],
  ["fee port", "floor-rt", "floor-rs", "sampled-match"],
  ["rounding", "floor-rt", "ceil-rs", "different", "data"],
  ["guard code", "floor-root", "floor-rs", "different", "customError"],
  ["CU cap", "floor-rs", "floor-rt", "over-budget"],
];
const samples = Number(process.argv[2] ?? 128);
assert.ok(samples >= 10);
const results = [];
for (const [name, left, right, want, field] of runs) {
  const a = load(left),
    b = load(right),
    profile = left === "counter" ? "counter-v2" : "calc";
  const r = diff(a, b, {
    profile,
    samples,
    code: left === "floor-root" ? 13 : 2,
    budget: want === "over-budget" ? 5 : null,
  });
  console.log(
    name,
    r.status,
    r.counts.differences,
    r.counts.overBudget,
    r.reduced?.inputs ?? "",
  );
  assert.equal(r.status, want);
  assert.equal(r.runtimeErrors + r.counts.inconclusive, 0);
  if (field) assert.equal(r.first.changes[0].field, field);
  if (name === "threshold") {
    assert.equal(r.counts.differences, 1);
    assert.deepEqual(r.reduced.inputs, ["1"]);
    assert.equal(r.first.after.code, 13);
  }
  if (name === "increment") assert.deepEqual(r.reduced.inputs, ["2"]);
  if (name === "guard code") assert.equal(r.counts.matched, samples);
  if (r.replay)
    assert.equal(
      compare(a, b, Buffer.from(JSON.stringify(r.replay)), r.budget).report
        .status,
      want,
    );
  results.push({ name, left, right, want, report: r });
}
assert.throws(() => fixtures("counter-v2", 0));
assert.throws(() => fixtures("other", 100));
assert.ok(!html({ x: "</pre><script>" }).includes("<script>"));
if (process.argv[3]) {
  const file = process.argv[3],
    page = file.replace(/\.json$/i, "") + ".html";
  assert.ok(
    !existsSync(page),
    "Dashboard already exists. Choose a new output path.",
  );
  const bytes = Buffer.from(
    JSON.stringify({ samples, results }, null, 2) + "\n",
  );
  const markup = render(bytes);
  writeFileSync(file, bytes, { flag: "wx" });
  writeFileSync(page, markup, { flag: "wx" });
  console.log("Dashboard saved to", page);
}
