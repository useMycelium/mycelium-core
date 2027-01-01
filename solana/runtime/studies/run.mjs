import { LiteSVM, FeatureSet, FailedTransactionMetadata } from "litesvm";
import {
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
  compileTransaction,
  signTransaction,
  getSignatureFromTransaction,
} from "@solana/kit";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import assert from "node:assert/strict";
import { programs, token } from "../../studies/token/study.mjs";
import {
  describe,
  lock,
  observation,
  payer,
  pins,
  rounds,
  report,
  sha,
  snapshot,
  system,
  verify,
} from "./cases.mjs";
import { withValidator } from "./validator.mjs";
assert.equal(process.versions.node.split(".")[0], "24");
assert.equal(
  process.argv.length,
  5,
  "node run.mjs BUILD_DIR NEW_REPORT VALIDATOR|--lite",
);
const [folder, output, mode] = process.argv.slice(2),
  full = mode !== "--lite";
mkdirSync(dirname(resolve(output)), { recursive: true });
mkdirSync(output);
function save(name, x) {
  writeFileSync(join(output, name), JSON.stringify(x, null, 2) + "\n", {
    flag: "wx",
  });
}
function localError(r) {
  if (!(r instanceof FailedTransactionMetadata)) return ["ok", null];
  const e = r.err(),
    kind = e.err();
  if (Number.isInteger(kind.code)) return ["custom:" + kind.code, e.index];
  if (kind === 2 || String(kind) === "InvalidInstructionData")
    return ["builtin:InvalidInstructionData", e.index];
  throw Error("Unexpected rejection " + r.toString());
}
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
const rows = [],
  receipts = [];
let current;
async function run({ pair, inputs, seed }, images, node) {
  const vm = LiteSVM.default()
    .withFeatureSet(FeatureSet.allEnabled())
    .withBuiltins()
    .withSysvars()
    .withLamports(1000000000000n)
    .withSigverify(true)
    .withBlockhashCheck(true)
    .withTransactionHistory(64n);
  for (const [id, bytes] of images) vm.addProgram(id, bytes);
  vm.setAccount({
    address: payer.address,
    programAddress: system,
    data: Buffer.alloc(0),
    lamports: 1000000000n,
    executable: false,
    space: 0n,
  });
  for (const a of seed) vm.setAccount(a);
  for (const c of inputs) {
    const row = describe(c, pair[c.kind === "token" ? 0 : 1]);
    const read = () => c.ids.map((id) => snapshot(vm.getAccount(id)));
    current = { name: c.name, build: row.build };
    assert.deepEqual(read(), c.before);
    const clock = Number(vm.getClock().unixTimestamp);
    const tx = await sign(c, vm.latestBlockhash());
    const result = localError(vm.sendTransaction(tx));
    const post = read();
    current.local = { result, post, clock };
    row.lite = observation(c, ...result, post, clock);
    const receipt = {
      name: c.name,
      build: row.build,
      liteSignature: getSignatureFromTransaction(tx),
    };
    if (node) {
      assert.deepEqual(await node.read(c.ids), c.before);
      const observed = await node.send((b) => sign(c, b));
      const after = await node.read(c.ids, observed.slot);
      const eta = c.kind === "timelock" && c.outcome === "ok";
      const time = eta ? await node.timestamp(observed.slot) : null;
      current.validator = { observed, after, time };
      row.agave = observation(c, ...observed.result, after, time);
      Object.assign(receipt, observed);
      if (eta)
        Object.assign(receipt, { blockTime: time, rawProposal: after[2].hex });
    }
    console.log(
      row.build,
      row.name,
      row.lite.outcome,
      row.agave?.outcome ?? "LiteSVM only",
    );
    rows.push(row);
    receipts.push(receipt);
    vm.expireBlockhash();
  }
}
try {
  for (const round of rounds) {
    const { pair, seed } = round;
    const [name, profile] = pair;
    const images = [[token, Buffer.from(programs[name])]];
    if (profile)
      images.push([lock, readFileSync(join(folder, profile + ".so"))]);
    images.forEach(([, bytes], i) =>
      assert.equal(sha(bytes), pins[pair[i]], pair[i] + " binary changed"),
    );
    if (full)
      await withValidator(resolve(mode), images, seed, (node) =>
        run(round, images, node),
      );
    else await run(round, images);
  }
  const data = report(rows, full);
  verify(data, full);
  save("receipts.json", receipts);
  save(full ? "results.json" : "lite.json", data);
  console.log(
    "PASS · 32 payout and 10 timelock transactions per runner ·",
    full ? "LiteSVM and Agave" : "LiteSVM only",
  );
} catch (error) {
  save("failure.json", {
    current,
    completed: rows.length,
    message: error.message,
  });
  throw error;
}
