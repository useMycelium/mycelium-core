import assert from "node:assert/strict";
import test from "node:test";
import {
  cases,
  rounds,
  report,
  verify,
  describe,
  observation,
  normalize,
} from "./cases.mjs";
import { parseError } from "./validator.mjs";
// Synthetic columns exercise the verifier only. No validator evidence is written.
function fixture() {
  return report(
    rounds.flatMap(({ pair, inputs }) =>
      inputs.map((c) => {
        const row = describe(c, pair[Number(c.kind === "timelock")]);
        return {
          ...row,
          lite: { ...row.expected },
          agave: { ...row.expected },
        };
      }),
    ),
    true,
  );
}
test("four builds, 42 rows, wide integer inputs", () => {
  const data = fixture();
  verify(data);
  assert.equal(data.rows.length, 42);
  assert.equal(data.rows[39].instructions[0].hex, "01ffffffffffffffff");
  assert.equal(data.rows.filter((r) => r.expected.index === 1).length, 2);
  assert.equal(data.rows.filter((r) => r.expected.outcome === "ok").length, 23);
});
test("distinguish instruction position and error type", () => {
  assert.deepEqual(parseError({ InstructionError: [1, { Custom: 1 }] }), [
    "custom:1",
    1,
  ]);
  assert.deepEqual(
    parseError({ InstructionError: [0, "InvalidInstructionData"] }),
    ["builtin:InvalidInstructionData", 0],
  );
  assert.throws(() => parseError({ InstructionError: [0, {}] }));
});
for (const [name, mutate] of Object.entries({
  "missing row": (r) => r.rows.pop(),
  "duplicate case": (r) => (r.rows[1] = r.rows[0]),
  "changed binary": (r) => (r.binaries.rust = "bad"),
  "wrong index": (r) => (r.rows[9].agave.index = 0),
  "wrong code": (r) => (r.rows[7].lite.outcome = "custom:1"),
  "missing validator": (r) => delete r.rows[1].agave,
  "tampered instruction": (r) => (r.rows[0].instructions[0].hex = "ff"),
  "shared mistake": (r) => {
    for (const k of ["agave", "lite", "expected"])
      r.rows[9][k].postSha256 = "0";
  },
  "wrong owner": (r) => (r.rows[39].accounts[2].after.owner = "wrong"),
}))
  test("reject " + name, () => {
    const r = structuredClone(fixture());
    mutate(r);
    assert.throws(() => verify(r));
  });
test("reject partial payout and state changes on error", () => {
  const c = cases[9];
  assert.equal(c.name, "Atomic rollback");
  assert.deepEqual(c.before, c.after);
  for (const field of ["lamports", "hex", "owner", "executable"]) {
    const x = structuredClone(c.after);
    x[1][field] = "bad";
    assert.throws(() => observation(c, c.outcome, c.index, x, 0));
  }
  assert.throws(() => observation(c, c.outcome, 0, c.after, 0));
});
test("check raw ETA before comparing relative time", () => {
  const c = cases.at(-1),
    state = structuredClone(c.after);
  const buf = Buffer.from(state[2].hex, "hex");
  buf.writeBigInt64LE(4600n, 34);
  state[2].hex = buf.toString("hex");
  assert.deepEqual(normalize(c, state, 1000), c.after);
  assert.throws(() => normalize(c, state, 999));
  buf[82] ^= 1;
  state[2].hex = buf.toString("hex");
  assert.throws(() => observation(c, "ok", null, state, 1000));
});
