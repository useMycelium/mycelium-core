import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { policies, signers } from "./cases.mjs";
import { parseMultisig, comparePolicies } from "./policy.mjs";
import { replay, verify } from "./run.mjs";
test("checked-in snapshots match the two initialized accounts", () => {
  assert.deepEqual(
    ["before", "after"].map((n) =>
      JSON.parse(readFileSync(new URL(n + ".json", import.meta.url))),
    ),
    policies,
  );
  const d = comparePolicies(...policies);
  assert.deepEqual(d.retained, [signers.C]);
  assert.deepEqual(d.removed, [signers.A, signers.B]);
  assert.deepEqual(d.added, [signers.D, signers.E]);
  assert(!d.retainedCanAuthorize && !d.thresholdReduced);
  assert(comparePolicies(...[...policies].reverse()).thresholdReduced);
  assert(comparePolicies(policies[0], policies[0]).retainedCanAuthorize);
});
test("wrong owner, executable and truncated data fail closed", () => {
  for (const bad of [
    { owner: "other" },
    { executable: true },
    { hex: "01" },
    { hex: "z".repeat(710) },
  ])
    assert.throws(() => parseMultisig({ ...policies[0], ...bad }));
});
test("reject invalid thresholds, uninitialized accounts and duplicate configured keys", () => {
  for (const header of [
    [0, 3, 1],
    [4, 3, 1],
    [1, 12, 1],
    [1, 3, 0],
    [1, 3, 2],
    [1, 0, 1],
    null,
  ]) {
    const b = Buffer.from(policies[0].hex, "hex");
    if (header) b.set(header);
    else b.copy(b, 35, 3, 35);
    assert.throws(() =>
      parseMultisig({ ...policies[0], hex: b.toString("hex") }),
    );
  }
});
const data = await replay(null);
test("signed LiteSVM replay and atomic rollback on both pinned images", () => {
  verify(data, false);
  assert.equal(data.report.rows.length, 24);
  for (const build of ["classic", "pinocchio"]) {
    const rows = data.report.rows.filter((x) => x.build === build);
    assert.equal(rows.filter((x) => x.lite.outcome === "ok").length, 4);
    assert.equal(rows.find((x) => x.id === "duplicate").signedBy.length, 1);
    const rollback = rows.find((x) => x.id === "rollback");
    assert.equal(rollback.lite.index, 1);
    assert.deepEqual(rollback.before, rollback.after);
    assert.equal(rows.at(-1).after.paid, 14);
  }
});
test("simulation alone never counts as dual runtime evidence", () =>
  assert.throws(() => verify(data)));
for (const [name, edit] of Object.entries({
  missing: (x) => x.report.rows.pop(),
  duplicate: (x) => (x.report.rows[1] = x.report.rows[0]),
  owner: (x) => (x.report.rows[7].after.owner = "next"),
  hash: (x) => (x.report.rows[7].lite.postSha256 = "0".repeat(64)),
  index: (x) => (x.report.rows[7].lite.index = 0),
  error: (x) => (x.report.rows[1].lite.outcome = "custom:7"),
  signer: (x) => x.report.rows[2].signedBy.push("B"),
  receipt: (x) => x.receipts.pop(),
})) {
  test("reject altered " + name, () => {
    const copy = structuredClone(data);
    edit(copy);
    assert.throws(() => verify(copy, false));
  });
}
