import assert from "node:assert/strict";
import test from "node:test";
import * as k from "@solana/kit";
import { prepare, replay, verify } from "./run.mjs";
const p = await prepare();
const { report, jobs } = p;
const rows = report.rows;
test("signed local replay matches the entire pinned reference", async () =>
  assert.deepEqual((await replay()).report, report));
test("all rejections roll back, including the second instruction", () => {
  const rejects = rows.filter((r) => r.lite.outcome !== "ok");
  assert.equal(rejects.filter((r) => r.lite.index === 1).length, 2);
  for (const r of rejects) assert.equal(r.beforeSha256, r.lite.postSha256);
});
test("immutable owner blocks rotation but does not revoke a permanent delegate", () => {
  const pick = (n) =>
    rows.filter((r) => r.name === n).map((r) => r.lite.outcome);
  assert.deepEqual(pick("rotate with quorum"), [
    "ok",
    "ok",
    "custom:34",
    "custom:34",
  ]);
  assert.deepEqual(pick("separate key X"), [
    "custom:4",
    "ok",
    "custom:4",
    "ok",
  ]);
});
test("fee rounding and cap conserve the supply including withheld units", () => {
  const a = rows.filter((r) => r.profile === "fees");
  assert.deepEqual(
    a.map((r) => r.balances.withheld),
    [0, 0, 1, 3, 6],
  );
  for (const { balances: b } of a)
    assert.equal(b.source + b.destination + b.withheld, 1000);
});
test("reject, accept and disable callbacks", () => {
  assert.deepEqual(
    rows
      .filter((r) => r.profile === "hooks")
      .map((r) => r.balances.destination),
    [0, 0, 0, 7, 7, 14],
  );
});
test("a local replay cannot pass as a full report", async () => {
  await assert.rejects(verify({ report, receipts: [] }, p));
});
// Synthetic records exercise offline validation only. Never export these.
const mock = structuredClone(report);
mock.agave = "4.2.0";
const receipts = await Promise.all(
  mock.rows.map(async (r, i) => {
    r.agave = { ...r.lite };
    const blockhash = k.getBase58Decoder().decode(Buffer.alloc(32, i + 1));
    const sig = k.getSignatureFromTransaction(await jobs[i].sign(blockhash));
    return {
      sig,
      blockhash,
      slot: i + 1,
      name: r.name,
      profile: r.profile,
      liteSignature: jobs[i].liteSignature,
      result: [r.lite.outcome, r.lite.index],
    };
  }),
);
const data = { report: mock, receipts };
test("synthetic receipts match fixture messages", () => verify(data, p));
for (const [label, mutate] of Object.entries({
  missing: (x) => x.report.rows.pop(),
  duplicate: (x) => (x.report.rows[1] = x.report.rows[0]),
  amount: (x) => x.report.rows[40].balances.withheld++,
  code: (x) => (x.report.rows[42].agave.outcome = "ok"),
  digest: (x) => (x.report.rows[3].agave.postSha256 = "bad"),
  slot: (x) => (x.receipts[2].slot = 1),
  signature: (x) => (x.receipts[1].sig = x.receipts[0].sig),
  blockhash: (x) => (x.receipts[1].blockhash = x.receipts[0].blockhash),
})) {
  test("reject altered " + label, async () => {
    const altered = structuredClone(data);
    mutate(altered);
    await assert.rejects(verify(altered, p));
  });
}
