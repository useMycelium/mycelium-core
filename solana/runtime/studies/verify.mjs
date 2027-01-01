import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cases, verify } from "./cases.mjs";
assert.equal(
  process.argv.length,
  3,
  "Pass a complete dual-runtime report directory",
);
const read = (name) => JSON.parse(readFileSync(join(process.argv[2], name)));
const data = read("results.json"),
  receipts = read("receipts.json");
verify(data);
assert.equal(receipts.length, data.rows.length);
const sigs = new Set();
for (const [i, row] of data.rows.entries()) {
  const r = receipts[i];
  assert.equal(r.name, row.name);
  assert.equal(r.build, row.build);
  assert.deepEqual(r.result, [row.expected.outcome, row.expected.index]);
  assert(Number.isSafeInteger(r.slot) && r.slot > 0);
  for (const sig of [r.sig, r.liteSignature])
    assert.match(sig, /^[1-9A-HJ-NP-Za-km-z]{80,88}$/);
  assert(!sigs.has(r.sig));
  sigs.add(r.sig);
  if (i % cases.length !== 0) assert(r.slot >= receipts[i - 1].slot);
  if (row.kind === "timelock" && row.expected.outcome === "ok") {
    assert(Number.isSafeInteger(r.blockTime) && r.blockTime > 0);
    const raw = Buffer.from(row.accounts[2].after.hex, "hex");
    raw.writeBigInt64LE(BigInt(r.blockTime) + 3600n, 34);
    assert.equal(raw.toString("hex"), r.rawProposal);
  }
}
console.log(
  "PASS · Verified report structure, pinned cases, errors, post-state and receipt consistency.",
);
