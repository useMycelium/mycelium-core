import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import * as t from "@solana-program/token-2022";
import * as k from "@solana/kit";
assert.equal(process.versions.node.split(".")[0], "24");
const program = t.TOKEN_2022_PROGRAM_ADDRESS;
const codec = k.getAddressCodec();
const hash = (data) => createHash("sha256").update(data).digest("hex");
const programSha256 =
  "495e9d7680dd555cb126a6a8e5464af5be9b01f02f2cd70634352722d22e3cad";

import { mkdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { payer, snapshot, system } from "../studies/cases.mjs";
import { withValidator } from "../studies/validator.mjs";

// Two synthetic sBPF v3 callbacks. A single executable ELF segment holds
// mov64 r0, status and exit. No account access, metadata or external calls.
function callback(status) {
  const elf = Buffer.alloc(136);
  elf.set([127, 69, 76, 70, 2, 1, 1]);
  for (const [off, n] of [
    [16, 3],
    [18, 247],
    [52, 64],
    [54, 56],
    [56, 1],
  ])
    elf.writeUInt16LE(n, off);
  for (const [off, n] of [
    [20, 1],
    [48, 3],
    [64, 1],
    [68, 1],
  ])
    elf.writeUInt32LE(n, off);
  for (const [off, n] of [
    [24, 2 ** 32],
    [32, 64],
    [72, 120],
    [80, 2 ** 32],
    [88, 2 ** 32],
    [96, 16],
    [104, 16],
    [112, 8],
  ])
    elf.writeBigUInt64LE(BigInt(n), off);
  elf.set([0xb7, 0, 0, 0, status, 0, 0, 0, 0x95], 120);
  return elf;
}
const reject = codec.decode(Buffer.alloc(32, 231)),
  accept = codec.decode(Buffer.alloc(32, 232));
const profiles = ["plain", "delegate", "immutable", "both", "fees", "hooks"];
const digest = (x) => hash(JSON.stringify(x));
export async function prepare() {
  const rows = [],
    jobs = [],
    initial = [];
  const vm = new LiteSVM().withSigverify(true).withBlockhashCheck(true);
  const read = (id) => Buffer.from(vm.getAccount(id).data);
  const code = read(codec.decode(read(program).subarray(4))).subarray(45);
  assert.equal(hash(code), programSha256, "Bundled Token-2022 program differs");
  const images = [
    [program, code],
    [reject, callback(42)],
    [accept, callback(0)],
  ];
  for (const [id, image] of images.slice(1)) vm.addProgram(id, image);
  function fund(address, n, programAddress = program) {
    const a = {
      address,
      data: Buffer.alloc(n),
      programAddress,
      space: BigInt(n),
      lamports: 100000000n,
      executable: false,
    };
    vm.setAccount(a);
    if (address !== payer.address) initial.push(a);
  }
  fund(payer.address, 0, system);
  for (const [i, profile] of profiles.entries()) {
    const immutable = i === 2 || i === 3,
      permanent = i === 1 || i === 3,
      fees = i === 4,
      hooks = i === 5;
    const [A, B, C, D, E, X] = await Promise.all(
      [2, 3, 4, 5, 6, 7].map((j) =>
        k.createKeyPairSignerFromPrivateKeyBytes(Buffer.alloc(32, j + i * 8)),
      ),
    );
    const [mint, old, next, source, destination] = [
      111, 112, 113, 114, 115,
    ].map((j) => codec.decode(Buffer.alloc(32, j + i * 6)));
    for (const user of [A, B, C, D, E, X]) fund(user.address, 0, system);
    fund(old, t.getMultisigSize());
    fund(next, t.getMultisigSize());
    // Extended accounts start their first TLV value at byte 170.
    fund(
      mint,
      fees
        ? 278
        : hooks
          ? 234
          : permanent
            ? t.getMintSize([
                { __kind: "PermanentDelegate", delegate: X.address },
              ])
            : t.getMintSize(),
    );
    const tokenSize = fees ? 178 : hooks ? 171 : t.getTokenSize();
    fund(
      source,
      immutable ? t.getTokenSize([{ __kind: "ImmutableOwner" }]) : tokenSize,
    );
    fund(destination, tokenSize);
    const tracked = [mint, old, next, source, destination];
    const accounts = () => tracked.map((id) => snapshot(vm.getAccount(id)));
    const amount = (id) => Number(read(id).readBigUInt64LE(64));
    const supply = fees ? 1000 : 100;
    const state = () => ({
      owner: codec.decode(read(source).subarray(32, 64)),
      source: amount(source),
      destination: amount(destination),
      withheld: fees ? Number(read(destination).readBigUInt64LE(170)) : 0,
    });
    async function send(
      name,
      ix,
      signers,
      expected,
      owner,
      paid = 0,
      index = 0,
      withheld = 0,
      hook = null,
    ) {
      const before = accounts();
      async function sign(blockhash) {
        let msg = k.setTransactionMessageFeePayer(
          payer.address,
          k.createTransactionMessage({ version: "legacy" }),
        );
        msg = k.setTransactionMessageLifetimeUsingBlockhash(
          { blockhash, lastValidBlockHeight: 999999n },
          msg,
        );
        return k.signTransaction(
          [payer, ...new Set(signers)].map((s) => s.keyPair),
          k.compileTransaction(k.appendTransactionMessageInstructions(ix, msg)),
        );
      }
      const tx = await sign(vm.latestBlockhash());
      const result = vm.sendTransaction(tx);
      let outcome = "ok",
        failedAt = null;
      if (result instanceof FailedTransactionMetadata) {
        const e = result.err(),
          kind = e.err();
        failedAt = e.index;
        if (kind === 7) outcome = "builtin:MissingRequiredSignature";
        else if (Number.isInteger(kind.code)) outcome = "custom:" + kind.code;
        else throw Error(result.toString());
      }
      const after = accounts();
      if (hook)
        assert(
          (outcome === "ok" ? result : result.meta())
            .logs()
            .some((x) => x.includes("Program " + hook + " invoke [2]")),
          "Expected hook CPI",
        );
      assert.equal(
        outcome,
        expected,
        profile + " " + name + " observed " + outcome,
      );
      assert.equal(failedAt, expected === "ok" ? null : index);
      if (outcome !== "ok")
        assert.deepEqual(
          after,
          before,
          "Rejected transaction changed tracked state",
        );
      assert.deepEqual(state(), {
        owner: owner ?? old,
        source: supply - paid,
        destination: paid - withheld,
        withheld,
      });
      assert.equal(read(mint).readBigUInt64LE(36), BigInt(supply));
      if (owner) {
        assert.deepEqual(after.slice(1, 3), before.slice(1, 3));
        if (!hooks || hook) assert.deepEqual(after[0], before[0]);
      }
      if (hooks)
        assert(read(source)[170] === 0 && read(destination)[170] === 0);
      const row = {
        profile,
        name,
        owner: state().owner === old ? "original" : "replacement",
        balances: state(),
        beforeSha256: digest(before),
        lite: { outcome, index: failedAt, postSha256: digest(after) },
      };
      rows.push(row);
      jobs.push({
        tracked,
        sign,
        before,
        after,
        liteSignature: k.getSignatureFromTransaction(tx),
      });
      vm.expireBlockhash();
    }
    const multisig = (address, m, keys) =>
      t.getInitializeMultisig2Instruction({
        multisig: address,
        m,
        signers: keys.map((s) => s.address),
      });
    await send(
      "initialize",
      [
        multisig(old, 2, [A, B, C]),
        multisig(next, 3, [C, D, E]),
        ...(permanent
          ? [
              t.getInitializePermanentDelegateInstruction({
                mint,
                delegate: X.address,
              }),
            ]
          : []),
        ...(fees
          ? [
              t.getInitializeTransferFeeConfigInstruction({
                mint,
                transferFeeConfigAuthority: payer.address,
                withdrawWithheldAuthority: payer.address,
                transferFeeBasisPoints: 250,
                maximumFee: 3n,
              }),
            ]
          : []),
        ...(hooks
          ? [
              t.getInitializeTransferHookInstruction({
                mint,
                authority: payer.address,
                programId: reject,
              }),
            ]
          : []),
        t.getInitializeMint2Instruction({
          mint,
          mintAuthority: payer.address,
          decimals: 0,
        }),
        ...(immutable
          ? [t.getInitializeImmutableOwnerInstruction({ account: source })]
          : []),
        t.getInitializeAccount3Instruction({
          account: source,
          mint,
          owner: old,
        }),
        t.getInitializeAccount3Instruction({
          account: destination,
          mint,
          owner: D.address,
        }),
        t.getMintToInstruction({
          mint,
          token: source,
          mintAuthority: payer,
          amount: BigInt(supply),
        }),
      ],
      [],
      "ok",
    );
    assert.deepEqual([...read(old).slice(0, 3)], [2, 3, 1]);
    assert.deepEqual([...read(next).slice(0, 3)], [3, 3, 1]);
    const rotate = (keys) =>
      t.getSetAuthorityInstruction({
        owned: source,
        owner: old,
        multiSigners: keys,
        authorityType: t.AuthorityType.AccountOwner,
        newAuthority: next,
      });
    const transfer = (authority, multiSigners, amount) =>
      t.getTransferCheckedInstruction({
        source,
        mint,
        destination,
        authority,
        multiSigners,
        amount,
        decimals: 0,
      });

    if (fees) {
      const pay = (amount, fee) =>
        t.getTransferCheckedWithFeeInstruction({
          source,
          mint,
          destination,
          authority: old,
          multiSigners: [A, B],
          amount,
          decimals: 0,
          fee,
        });
      await send("wrong fee", [pay(41n, 1n)], [A, B], "custom:32", old);
      await send("exact fee", [pay(40n, 1n)], [A, B], "ok", old, 40, 0, 1);
      await send("round up", [pay(41n, 2n)], [A, B], "ok", old, 81, 0, 3);
      await send("fee cap", [pay(200n, 3n)], [A, B], "ok", old, 281, 0, 6);
      continue;
    }
    if (hooks) {
      const change = (programId) =>
        t.getUpdateTransferHookInstruction({
          mint,
          authority: payer,
          programId,
        });
      function hooked(id) {
        const ix = transfer(old, [A, B], 7n);
        return {
          ...ix,
          accounts: [
            ...ix.accounts,
            { address: id, role: k.AccountRole.READONLY },
          ],
        };
      }
      await send(
        "hook rejects",
        [hooked(reject)],
        [A, B],
        "custom:42",
        old,
        0,
        0,
        0,
        reject,
      );
      await send("switch hook", [change(accept)], [], "ok", old);
      await send(
        "hook accepts",
        [hooked(accept)],
        [A, B],
        "ok",
        old,
        7,
        0,
        0,
        accept,
      );
      await send("disable hook", [change(null)], [], "ok", old, 7);
      await send(
        "hook disabled",
        [transfer(old, [A, B], 7n)],
        [A, B],
        "ok",
        old,
        14,
      );
      continue;
    }
    await send(
      "duplicate signer",
      [transfer(old, [A, A], 1n)],
      [A],
      "builtin:MissingRequiredSignature",
      old,
      0,
    );
    await send(
      "original quorum",
      [transfer(old, [A, B], 5n)],
      [A, B],
      "ok",
      old,
      5,
    );
    await send(
      "rotate then use old authority",
      [rotate([A, B]), transfer(old, [A, B], 3n)],
      [A, B],
      immutable ? "custom:34" : "custom:4",
      old,
      5,
      immutable ? 0 : 1,
    );
    const current = immutable ? old : next;
    await send(
      "rotate with quorum",
      [rotate([A, B])],
      [A, B],
      immutable ? "custom:34" : "ok",
      current,
      5,
    );
    let paid = 5 + (immutable ? 2 : 0);
    await send(
      "original group after rotation attempt",
      [transfer(old, [A, C], 2n)],
      [A, C],
      immutable ? "ok" : "custom:4",
      current,
      paid,
    );
    await send(
      "two replacement signers",
      [transfer(next, [C, D], 4n)],
      [C, D],
      immutable ? "custom:4" : "builtin:MissingRequiredSignature",
      current,
      paid,
    );
    if (!immutable) paid += 9;
    await send(
      "all replacement signers",
      [transfer(next, [C, D, E], 9n)],
      [C, D, E],
      immutable ? "custom:4" : "ok",
      current,
      paid,
    );
    if (permanent) paid += 7;
    await send(
      "separate key X",
      [transfer(X, [], 7n)],
      [X],
      permanent ? "ok" : "custom:4",
      current,
      paid,
    );
  }
  assert.equal(rows.length, 47);
  assert.equal(new Set(jobs.map((j) => j.liteSignature)).size, rows.length);
  const report = {
    schema: "mycelium.token2022/1",
    program,
    programSha256,
    callbacks: images
      .slice(1)
      .map(([address, image]) => ({ address, sha256: hash(image) })),
    lite: "1.6.4",
    agave: null,
    rows,
  };
  return { report, jobs, initial, images };
}
const golden = () =>
  JSON.parse(readFileSync(new URL("./lite.json", import.meta.url)));
export async function replay(bin) {
  const { report, jobs, initial, images } = await prepare();
  assert.deepEqual(report, golden(), "LiteSVM reference changed");
  const receipts = [];
  if (bin)
    await withValidator(resolve(bin), images, initial, async (node) => {
      let slot = 0;
      for (const [i, j] of jobs.entries()) {
        const row = report.rows[i];
        assert.deepEqual(
          await node.read(j.tracked, slot),
          j.before,
          row.name + " pre-state",
        );
        let blockhash;
        const r = await node.send((b) => {
          blockhash = b;
          return j.sign(b);
        });
        slot = r.slot;
        const observed = await node.read(j.tracked, slot);
        assert.deepEqual(observed, j.after, row.name + " post-state");
        row.agave = {
          outcome: r.result[0],
          index: r.result[1],
          postSha256: digest(observed),
        };
        assert.deepEqual(row.agave, row.lite, row.name + " result");
        receipts.push({
          ...r,
          blockhash,
          profile: row.profile,
          name: row.name,
          liteSignature: j.liteSignature,
        });
        console.log(row.profile, row.name, row.agave.outcome);
      }
      report.agave = "4.2.0";
    });
  return { report, receipts };
}

// Offline consistency check. Re-signing binds the receipt to the fixture
// message and blockhash. Public test keys cannot attest to execution.
export async function verify({ report, receipts }, prepared) {
  const expected = golden();
  const { report: local, jobs } = prepared ?? (await prepare());
  assert.deepEqual(local, expected);
  assert.equal(receipts.length, expected.rows.length);
  expected.agave = "4.2.0";
  let slot = 0;
  const seen = new Set();
  for (const [i, row] of expected.rows.entries()) {
    row.agave = { ...row.lite };
    const r = receipts[i];
    assert(Number.isSafeInteger(r.slot) && r.slot > 0 && r.slot >= slot);
    slot = r.slot;
    const tx = await jobs[i].sign(k.blockhash(r.blockhash));
    const sig = k.getSignatureFromTransaction(tx);
    assert(!seen.has(sig));
    seen.add(sig);
    assert.deepEqual(r, {
      slot,
      sig,
      blockhash: r.blockhash,
      profile: row.profile,
      name: row.name,
      liteSignature: jobs[i].liteSignature,
      result: [row.lite.outcome, row.lite.index],
    });
  }
  assert.deepEqual(report, expected);
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [folder, mode] = process.argv.slice(2);
  assert(
    folder && mode && process.argv.length === 4,
    "NEW_DIR --lite|VALIDATOR or REPORT_DIR --verify",
  );
  const read = (n) => JSON.parse(readFileSync(join(folder, n)));
  if (mode === "--verify")
    await verify({
      report: read("results.json"),
      receipts: read("receipts.json"),
    });
  else {
    const full = mode !== "--lite";
    mkdirSync(folder);
    const data = await replay(full ? mode : null);
    if (full) await verify(data);
    const put = (n, x) =>
      writeFileSync(join(folder, n), JSON.stringify(x, null, 2) + "\n", {
        flag: "wx",
      });
    if (full) put("receipts.json", data.receipts);
    put(full ? "results.json" : "lite.json", data.report);
  }
  console.log(
    "PASS · 47 signed Token-2022 transactions · " +
      (mode === "--lite" ? "LiteSVM only" : "LiteSVM and Agave report checked"),
  );
}
