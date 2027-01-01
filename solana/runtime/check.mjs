import assert from "node:assert/strict";
import { isDeepStrictEqual as same } from "node:util";

export const cases = [0, 1].flatMap((threshold) =>
  [
    ["one", "7", "1", 2],
    ["zero", "7", "0", 2],
    ["two", "7", "2", 2],
    ["version", "7", "2", 3],
    ["wide", "0", "18446744073709551615", 2],
    ["wrap", "18446744073709551615", "2", 2],
  ].map(([name, state, amount, version]) => ({
    id: (threshold ? "threshold" : "counter") + "-" + name,
    threshold,
    state,
    amount,
    version,
  })),
);
cases.push({ id: "system-malformed", state: "7" });
export function numberBytes(v) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(v));
  return bytes;
}
export function rpcError(err) {
  if (err === null) return "ok";
  const pair = err?.InstructionError;
  assert(
    Array.isArray(pair) && pair.length === 2 && pair[0] === 0,
    JSON.stringify(err),
  );
  const code = pair[1];
  if (typeof code === "string" && code.length) return "builtin:" + code;
  assert(
    Number.isInteger(code?.Custom) &&
      code.Custom >= 0 &&
      code.Custom <= 4294967295,
    "Unknown runtime error",
  );
  return "custom:" + code.Custom;
}
export function diff(a, b) {
  return ["outcome", "state", "reviewer"].filter((k) => !same(a[k], b[k]));
}
export function evaluate(rows) {
  assert.deepEqual(
    rows.map((r) => r.input),
    cases,
  );
  const failures = [],
    witnesses = [],
    modelGaps = [];
  for (const r of rows) {
    for (const key of ["expected", "lite", "agave"]) {
      const o = r[key];
      assert.match(o.outcome, /^(ok|custom:[0-9]+|builtin:[A-Za-z]+)$/);
      for (const a of [o.state, o.reviewer]) {
        assert.match(a.owner, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
        assert(Number.isSafeInteger(a.lamports) && a.lamports > 0);
        assert.equal(typeof a.executable, "boolean");
        assert.match(a.hex, a === o.state ? /^[a-f0-9]{16}$/ : /^$/);
      }
    }
    if (r.input.threshold !== undefined) {
      assert(r.wrapping && typeof r.wrapping.outcome === "string");
      if (
        r.wrapping.outcome !== r.agave.outcome ||
        r.wrapping.stateHex !== r.agave.state.hex
      )
        modelGaps.push(r);
    } else assert.equal(r.wrapping, null);
    for (const [left, right] of [
      ["expected", "lite"],
      ["expected", "agave"],
      ["lite", "agave"],
    ]) {
      const changed = diff(r[left], r[right]);
      if (changed.length) failures.push({ left, right, changed, row: r });
    }
    if (r.input.threshold === 1) {
      const before = rows.find(
        (x) => x.input.id === r.input.id.replace("threshold-", "counter-"),
      );
      const changed = ["outcome", "state"].filter((k) =>
        k === "state"
          ? before.agave.state.hex !== r.agave.state.hex
          : before.agave.outcome !== r.agave.outcome,
      );
      if (changed.length) witnesses.push({ changed, before, after: r });
    }
  }
  return { failures, witnesses, modelGaps };
}
export function verify(rows) {
  const { failures, witnesses, modelGaps } = evaluate(rows);
  assert.deepEqual(
    modelGaps.map((r) => r.input.id),
    ["counter-wrap", "threshold-wrap"],
  );
  for (const r of modelGaps) {
    assert.deepEqual(r.wrapping, {
      outcome: "ok",
      stateHex: "0100000000000000",
    });
    assert.equal(r.agave.outcome, "custom:11");
    assert.deepEqual(r.agave.state, r.start.state);
  }
  assert.equal(failures.length, 0, "unexpected model or runtime disagreement");
  assert.deepEqual(
    witnesses.map((w) => [w.after.input.id, w.changed]),
    [["threshold-one", ["outcome", "state"]]],
  );
  assert.equal(witnesses[0].before.agave.outcome, "ok");
  assert.equal(witnesses[0].after.agave.outcome, "custom:13");
  assert.equal(rows.at(-1).agave.outcome, "builtin:InvalidInstructionData");
  return witnesses[0];
}
