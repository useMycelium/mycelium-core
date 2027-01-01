import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verify, evaluate, rpcError } from "./check.mjs";
// Synthetic second column for comparator unit tests only. CI runs the separate validator.
const { rows } = JSON.parse(
  readFileSync(new URL("./lite.json", import.meta.url)),
);
for (const r of rows) r.agave = structuredClone(r.lite);
test("the original model disagrees twice, both runners reproduce the guard change", () => {
  const { modelGaps, witnesses, failures } = evaluate(rows);
  assert.equal(verify(rows).after.input.amount, "1");
  assert.equal(modelGaps.length, 2);
  assert.equal(witnesses.length, 1);
  assert.equal(failures.length, 0);
});
test("typed built-ins and custom errors stay separate", () => {
  assert.equal(
    rpcError({ InstructionError: [0, "InvalidInstructionData"] }),
    "builtin:InvalidInstructionData",
  );
  assert.equal(rpcError({ InstructionError: [0, { Custom: 2 }] }), "custom:2");
  for (const e of [
    { InstructionError: [1, { Custom: 13 }] },
    "BlockhashNotFound",
    { InstructionError: [0, {}] },
  ])
    assert.throws(() => rpcError(e));
});
for (const [name, mutate] of [
  ["missing case", (r) => r.pop()],
  ["duplicate case", (r) => (r[1] = r[0])],
  ["owner", (r) => (r[0].agave.state.owner = r[6].agave.state.owner)],
  ["state", (r) => (r[0].lite.state.hex = "0000000000000000")],
  ["reviewer", (r) => r[0].agave.reviewer.lamports++],
  ["wrong code", (r) => (r[1].lite.outcome = "custom:2")],
  ["built-in replaced by custom", (r) => (r.at(-1).agave.outcome = "custom:2")],
  ["hidden overflow", (r) => (r[5].wrapping.outcome = "custom:11")],
  [
    "two runners share an error",
    (r) => (r[0].lite.outcome = r[0].agave.outcome = "custom:11"),
  ],
])
  test("reject " + name, () => {
    const copy = structuredClone(rows);
    mutate(copy);
    assert.throws(() => verify(copy));
  });
