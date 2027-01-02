import { LiteSVM, FeatureSet, FailedTransactionMetadata } from "litesvm";
import {
  compileTransaction,
  createTransactionMessage,
  appendTransactionMessageInstructions,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransaction,
  getSignatureFromTransaction,
} from "@solana/kit";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { programs, hashes } from "../../studies/token/study.mjs";
import { withValidator } from "../studies/validator.mjs";
import { payer, sha, snapshot, system } from "../studies/cases.mjs";
import { comparePolicies, token, parseMultisig } from "./policy.mjs";
import {
  ids,
  cases,
  seed,
  tracked,
  policies,
  signers,
  parsed,
} from "./cases.mjs";

async function sign(c, blockhash) {
  let m = setTransactionMessageFeePayer(
    payer.address,
    createTransactionMessage({ version: "legacy" }),
  );
  m = setTransactionMessageLifetimeUsingBlockhash(
    { blockhash, lastValidBlockHeight: 999999n },
    m,
  );
  return signTransaction(
    [payer.keyPair, ...c.keys],
    compileTransaction(appendTransactionMessageInstructions(c.instructions, m)),
  );
}
function local(r) {
  if (!(r instanceof FailedTransactionMetadata)) return ["ok", null];
  const e = r.err(),
    k = e.err();
  if (k === 7) return ["builtin:MissingRequiredSignature", e.index];
  if (Number.isInteger(k.code)) return ["custom:" + k.code, e.index];
  throw Error("Unexpected transaction error " + r.toString());
}
function observe(row, [outcome, index], after) {
  assert.deepEqual({ outcome, index }, row.expected, row.id);
  assert.deepEqual(after, tracked(row.after), row.id + " account mismatch");
  assert.deepEqual(after.slice(0, 2).map(parseMultisig), parsed);
  return { outcome, index, postSha256: sha(JSON.stringify(after)) };
}
function model(full) {
  return {
    schema: "mycelium.multisig/1",
    lite: "1.6.4",
    agave: full ? "4.2.0" : null,
    token,
    hashes,
    ids,
    signers,
    policies,
    rotation: comparePolicies(...policies),
    rows: [],
  };
}
export async function replay(bin) {
  const report = model(!!bin),
    receipts = [];
  for (const build of ["classic", "pinocchio"]) {
    const bytes = Buffer.from(programs[build]),
      initial = seed();
    assert.equal(sha(bytes), hashes[build]);
    const vm = LiteSVM.default()
      .withFeatureSet(FeatureSet.allEnabled())
      .withBuiltins()
      .withSysvars()
      .withLamports(1000000000000n)
      .withSigverify(true)
      .withBlockhashCheck(true)
      .withTransactionHistory(64n);
    vm.addProgram(token, bytes);
    vm.setAccount({
      address: payer.address,
      programAddress: system,
      data: Buffer.alloc(0),
      lamports: 1000000000n,
      space: 0n,
      executable: false,
    });
    initial.forEach((a) => vm.setAccount(a));
    const read = () =>
      Object.values(ids).map((a) => snapshot(vm.getAccount(a)));
    async function run(node) {
      for (const c of cases) {
        const row = { ...c.row, build };
        assert.deepEqual(read(), tracked(row.before));
        const tx = await sign(c, vm.latestBlockhash());
        row.lite = observe(row, local(vm.sendTransaction(tx)), read());
        const receipt = {
          build,
          id: row.id,
          liteSignature: getSignatureFromTransaction(tx),
        };
        if (node) {
          assert.deepEqual(
            await node.read(Object.values(ids)),
            tracked(row.before),
          );
          const r = await node.send((b) => sign(c, b));
          row.agave = observe(
            row,
            r.result,
            await node.read(Object.values(ids), r.slot),
          );
          Object.assign(receipt, r);
        }
        report.rows.push(row);
        receipts.push(receipt);
        vm.expireBlockhash();
      }
    }
    if (bin) await withValidator(resolve(bin), [[token, bytes]], initial, run);
    else await run();
  }
  return { report, receipts };
}
export function verify({ report, receipts }, full = true) {
  const expected = model(full);
  for (const build of ["classic", "pinocchio"]) {
    let slot = 0;
    const signatures = new Set();
    for (const { row: r } of cases) {
      const i = expected.rows.length;
      const result = [r.expected.outcome, r.expected.index];
      const lite = observe(r, result, tracked(r.after));
      expected.rows.push({
        ...r,
        build,
        lite,
        ...(full ? { agave: lite } : {}),
      });
      const receipt = receipts[i];
      assert.equal(receipt.id, r.id);
      assert.equal(receipt.build, build);
      if (full) {
        assert.deepEqual(receipt.result, result);
        assert(
          Number.isSafeInteger(receipt.slot) &&
            receipt.slot > 0 &&
            receipt.slot >= slot,
        );
        slot = receipt.slot;
        assert.match(receipt.sig, /^[1-9A-HJ-NP-Za-km-z]{80,88}$/);
        assert(!signatures.has(receipt.sig));
        signatures.add(receipt.sig);
      }
      assert.match(receipt.liteSignature, /^[1-9A-HJ-NP-Za-km-z]{80,88}$/);
    }
  }
  assert.equal(receipts.length, expected.rows.length);
  assert.deepEqual(report, expected);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  assert.equal(process.versions.node.split(".")[0], "24");
  const [folder, mode] = process.argv.slice(2);
  assert(
    folder && mode && process.argv.length === 4,
    "NEW_DIR --lite|VALIDATOR or REPORT_DIR --verify",
  );
  const full = mode !== "--lite";
  const read = (n) => JSON.parse(readFileSync(join(folder, n)));
  if (mode === "--verify")
    verify({ report: read("results.json"), receipts: read("receipts.json") });
  else {
    mkdirSync(folder);
    const data = await replay(full ? mode : null);
    verify(data, full);
    const put = (n, d) =>
      writeFileSync(join(folder, n), JSON.stringify(d, null, 2) + "\n", {
        flag: "wx",
      });
    put("receipts.json", data.receipts);
    put(full ? "results.json" : "lite.json", data.report);
  }
  console.log(
    "PASS · 12 signed cases × 2 token builds · " +
      (full ? "LiteSVM and Agave" : "LiteSVM only"),
  );
}
