// Test-only fixture. All signers are generated in memory. No wallet or RPC.
import { strict as assert } from "node:assert";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import {
  address,
  AccountRole,
  getAddressCodec,
  generateKeyPairSigner,
  signTransaction,
  lamports,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
  compileTransaction,
  pipe,
} from "@solana/kit";

const dir = process.argv[2],
  rounds = Number(process.argv[3]);
assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 100);
const predictions = JSON.parse(readFileSync(join(dir, "predictions.json")));
const program = address("7DYCAhqwQSKqqL1h8V1XmY1BTcMWxrASQYKNMy87jeg3");
const policy = address("3qbR1eZRqXUWroWKKYhbDmR3FfqTHfqSU8zZSxtANzYh");
const system = address("11111111111111111111111111111111");
const all = await Promise.all(
  Array.from({ length: 6 }, () => generateKeyPairSigner()),
);
const [payer, outsider, ...members] = all;
const keys = Buffer.concat(
  members.map((s) => getAddressCodec().encode(s.address)),
);
const hash = (raw) => createHash("sha256").update(raw).digest("hex");
function encode(flags, approvals = 0, claims = 0) {
  const tail = Buffer.alloc(24);
  [approvals, claims, 12345].forEach((n, i) =>
    tail.writeBigUInt64LE(BigInt(n), 8 * i),
  );
  return Buffer.concat([keys, Buffer.from(flags), tail]);
}
const initial = [0, 0, 2],
  after = { rotated: [1, 1, 2], stale: [1, 0, 2], lowered: [1, 1, 1] };
const names = [
  "beforeVote",
  "beforeSpend",
  "rotate",
  "afterVote",
  "afterSpend",
];
const rows = [],
  summaries = [];
let seq = 0;
const start = performance.now();
for (const name of Object.keys(after)) {
  const elf = readFileSync(join(dir, name + ".so"));
  const vm = new LiteSVM().withSigverify(true);
  for (const key of all)
    assert(
      !(
        vm.airdrop(key.address, lamports(5000000000n)) instanceof
        FailedTransactionMetadata
      ),
    );
  vm.addProgram(program, elf);
  const flags = after[name],
    matrix = predictions[name];
  function reset(bytes, foreign = false) {
    vm.setAccount({
      address: policy,
      programAddress: foreign ? system : program,
      lamports: lamports(10000000n),
      data: new Uint8Array(bytes),
      space: BigInt(bytes.length),
      executable: false,
    });
  }
  for (let round = 0; round < rounds; round++) {
    async function execute(label, mask, ops, want, error = null, guard = "") {
      const before = vm.getAccount(policy),
        balance = vm.getBalance(payer.address);
      const signers = [payer],
        slots = members.slice();
      if (guard === "duplicate") slots[1] = slots[0];
      if (guard === "outsider") slots[0] = outsider;
      const accounts = [
        {
          address: policy,
          role:
            guard === "readonly" ? AccountRole.READONLY : AccountRole.WRITABLE,
        },
      ];
      for (const [i, key] of slots.entries()) {
        const signed = Boolean(mask & (1 << i));
        if (signed && !signers.includes(key)) signers.push(key);
        accounts.push({
          address: key.address,
          role: signed ? AccountRole.READONLY_SIGNER : AccountRole.READONLY,
        });
      }
      const nonce = ++seq;
      const ix = ops.map((op) => {
        const data = Buffer.alloc(9);
        data[0] = op;
        data.writeBigUInt64LE(BigInt(nonce), 1);
        return { programAddress: program, accounts, data };
      });
      const msg = pipe(
        createTransactionMessage({ version: "legacy" }),
        (m) => setTransactionMessageFeePayer(payer.address, m),
        (m) =>
          setTransactionMessageLifetimeUsingBlockhash(
            { blockhash: vm.latestBlockhash(), lastValidBlockHeight: 100n },
            m,
          ),
        (m) => appendTransactionMessageInstructions(ix, m),
        compileTransaction,
      );
      const tx = await signTransaction(
        signers.map((s) => s.keyPair),
        msg,
      );
      const t = performance.now();
      const res = vm.sendTransaction(tx);
      const sendUs = (performance.now() - t) * 1000;
      const failed = res instanceof FailedTransactionMetadata;
      const meta = failed ? res.meta() : res;
      const cu = Number(meta.computeUnitsConsumed());
      const final = vm.getAccount(policy);
      const fee = Number(balance - vm.getBalance(payer.address));
      const observed = failed
        ? [res.err().index, res.err().err?.()?.code]
        : null;
      const context = JSON.stringify({
        name,
        label,
        mask,
        ops,
        observed,
        error,
        logs: meta.logs(),
      });
      assert.deepEqual(observed, error, context);
      assert(
        Number.isSafeInteger(cu) &&
          cu > 0 &&
          Number.isSafeInteger(fee) &&
          fee > 0,
        context,
      );
      assert.equal(final.programAddress, before.programAddress);
      assert.equal(final.lamports, before.lamports);
      assert.equal(final.executable, false);
      assert.deepEqual(
        Buffer.from(final.data),
        failed ? Buffer.from(before.data) : want,
        context,
      );
      if (error?.[0] === 1)
        assert(
          meta.logs().includes("Program " + program + " success"),
          context,
        );
      rows.push({
        round,
        name,
        label,
        mask,
        ops,
        error: observed,
        cu,
        fee,
        sendUs,
        beforeHex: Buffer.from(before.data).subarray(128).toString("hex"),
        afterHex: Buffer.from(final.data).subarray(128).toString("hex"),
      });
      return Buffer.from(final.data);
    }
    let snapshot;
    for (let k = 0; k < 5; k++) {
      for (let mask = 0; mask < 16; mask++) {
        const post = k >= 3,
          op = [1, 2, 0, 1, 2][k];
        const voters = post ? "DBC" : "ABC";
        const signed = (key) => Boolean(mask & (1 << "ABCD".indexOf(key)));
        const expected =
          op === 2
            ? [...(post && name !== "stale" ? "DC" : "AC")].some(signed)
            : [...voters].filter(signed).length >=
              (post && name === "lowered" ? 1 : 2);
        assert.equal(
          matrix[mask][k],
          Number(expected),
          "Lean table and membership oracle disagree",
        );
        reset(post ? snapshot : encode(initial));
        const want =
          op === 0
            ? encode(flags)
            : encode(
                post ? flags : initial,
                op === 1 ? 1 : 0,
                op === 2 ? 1 : 0,
              );
        const result = await execute(
          names[k],
          mask,
          [op],
          want,
          expected ? null : [0, op === 2 ? 53 : 51],
        );
        if (op === 0 && expected) snapshot = result;
      }
    }
    for (const [guard, code] of [
      ["duplicate", 2],
      ["outsider", 40],
      ["readonly", 4],
      ["foreign", 9],
      ["unknown", 44],
      ["repeat", 52],
    ]) {
      reset(
        guard === "repeat" ? snapshot : encode(initial),
        guard === "foreign",
      );
      await execute(
        guard,
        guard === "repeat" ? 6 : 3,
        [guard === "unknown" ? 9 : 0],
        null,
        [0, code],
        guard,
      );
    }
    // The signer set is shared by both instructions within each transaction.
    reset(encode(initial));
    await execute("rotateAndApproveBC", 6, [0, 1], encode(flags, 1, 0));
    reset(encode(initial));
    await execute("rotateTwiceBC", 6, [0, 0], null, [1, 52]);
    reset(encode(initial));
    await execute(
      "rotateAndApproveAB",
      3,
      [0, 1],
      encode(flags, 1, 0),
      name === "lowered" ? null : [1, 51],
    );
    reset(encode(initial));
    await execute(
      "rotateAndClaimAB",
      3,
      [0, 2],
      encode(flags, 0, 1),
      name === "stale" ? null : [1, 53],
    );
  }
  const block = rows.filter((r) => r.name === name);
  assert.equal(block.length, 90 * rounds);
  const ok = block.filter((r) => r.error === null);
  const rollback = block.filter((r) => r.error?.[0] === 1);
  const gap = (label) =>
    block
      .filter(
        (r) =>
          r.label === label &&
          r.round === 0 &&
          Number(!r.error) !==
            predictions.rotated[r.mask][names.indexOf(label)],
      )
      .map((r) => r.mask);
  const meanCu = (xs) =>
    Number((xs.reduce((s, r) => s + r.cu, 0) / xs.length).toFixed(2));
  const summary = {
    name,
    sha256: hash(elf),
    bytes: elf.length,
    transactions: block.length,
    success: ok.length,
    rejected: block.length - ok.length,
    rollbacks: rollback.length,
    changedVoteMasks: gap("afterVote"),
    changedSpendMasks: gap("afterSpend"),
    meanSuccessCU: meanCu(ok),
    meanRejectionCU: meanCu(block.filter((r) => r.error)),
  };
  assert.deepEqual(
    summary.changedVoteMasks,
    name === "lowered" ? [2, 3, 4, 5, 8, 9] : [],
  );
  assert.deepEqual(
    summary.changedSpendMasks,
    name === "stale" ? [1, 3, 8, 10] : [],
  );
  summaries.push(summary);
}
const elapsedMs = performance.now() - start;
const timings = rows.map((r) => r.sendUs).sort((a, b) => a - b);
const q = (p) => Number(timings[Math.ceil(p * timings.length) - 1].toFixed(2));
assert.equal(rows.length, 270 * rounds);
const report = {
  schema: "mycelium.authority.replay/1",
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  rounds,
  transactions: rows.length,
  elapsedMs,
  transactionsPerSecond: (rows.length * 1000) / elapsedMs,
  sendUs: { p50: q(0.5), p95: q(0.95) },
  totalFeeLamports: rows.reduce((s, r) => s + r.fee, 0),
  summaries,
  rows,
};
writeFileSync(
  join(dir, "report.json"),
  JSON.stringify(report, null, 2) + "\n",
  { flag: "wx" },
);
for (const s of summaries) {
  console.log(
    s.name,
    s.transactions,
    "tx ·",
    s.success,
    "accepted ·",
    s.rejected,
    "rejected ·",
    s.rollbacks,
    "rolled back",
  );
  console.log(
    "  Changed voting masks",
    s.changedVoteMasks,
    "· spending masks",
    s.changedSpendMasks,
  );
  console.log(
    "  Mean CU · success",
    s.meanSuccessCU,
    "· rejection",
    s.meanRejectionCU,
  );
}
console.log(
  rows.length,
  "signed transactions · send p50",
  q(0.5),
  "µs · p95",
  q(0.95),
  "µs",
);
