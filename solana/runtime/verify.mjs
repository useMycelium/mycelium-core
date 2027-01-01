import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluate, verify } from "./check.mjs";
const read = (file) => JSON.parse(readFileSync(file));
const dir = process.argv[2];
const reference = read(new URL("./lite.json", import.meta.url));
const report = read(join(dir, "results.json"));
const rows = report.rows;
verify(rows);
assert.deepEqual(
  rows.map(({ agave, ...row }) => row),
  reference.rows,
);
const counterexamples = evaluate(rows);
assert.deepEqual(report, {
  schema: "mycelium-counter-v1",
  agave: "4.2.0",
  ...reference,
  rows,
  ...counterexamples,
});
assert.deepEqual(read(join(dir, "counterexamples.json")), counterexamples);
console.log(
  "PASS · Matched the recorded Lean and LiteSVM baseline and checked every Agave field.",
);
