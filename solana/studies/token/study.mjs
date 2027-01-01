import assert from "node:assert/strict";
import { LiteSVM, FeatureSet, FailedTransactionMetadata } from "litesvm";
import {
  AccountRole as Role,
  createKeyPairFromPrivateKeyBytes,
  getAddressFromPublicKey,
  getAddressCodec,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  appendTransactionMessageInstructions,
  compileTransaction,
  signTransaction,
  pipe,
} from "@solana/kit";
import { digest } from "../../fixtures.mjs";
import { pathToFileURL } from "node:url";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const token = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const loader = "BPFLoaderUpgradeab1e11111111111111111111111";
const system = "11111111111111111111111111111111";
const codec = getAddressCodec(),
  enc = (x) => Buffer.from(codec.encode(x));
const hashes = {
  classic: "7b44674b9704fa7640fbebfac68389f338b500b8c2bc29175c27ed66838b5a3c",
  pinocchio: "53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc",
};
function image(vm) {
  const a = vm.getAccount(token);
  assert(a.exists && a.executable);
  return a.programAddress === loader
    ? vm.getAccount(codec.decode(a.data.slice(4))).data.slice(45)
    : a.data;
}
// Feature selection is confined to extracting the two bundled binaries.
const programs = {};
for (const [name, hash] of Object.entries(hashes)) {
  const features =
    name === "classic" ? new FeatureSet() : FeatureSet.allEnabled();
  const bin = image(
    LiteSVM.default()
      .withFeatureSet(features)
      .withBuiltins()
      .withSysvars()
      .withDefaultPrograms(),
  );
  assert.equal(digest(bin), hash);
  programs[name] = bin;
}
function runtime(name, state) {
  const vm = LiteSVM.default()
    .withFeatureSet(FeatureSet.allEnabled())
    .withBuiltins()
    .withSysvars()
    .withLamports(1000000000000n)
    .withSigverify(true)
    .withBlockhashCheck(true)
    .withTransactionHistory(64n);
  assert(!vm.getAccount(token).exists);
  vm.addProgram(token, programs[name]);
  assert.equal(vm.getAccount(token).programAddress, loader);
  assert.equal(digest(image(vm)), hashes[name]);
  for (const a of accounts(state)) vm.setAccount(a);
  return vm;
}
// Public local test keys only. Never fund them.
const key = (n) => createKeyPairFromPrivateKeyBytes(Buffer.alloc(32, n));
const [owner, delegate] = await Promise.all([key(21), key(22)]);
const O = await getAddressFromPublicKey(owner.publicKey),
  D = await getAddressFromPublicKey(delegate.publicKey);
const [A, B, M, C] = [31, 32, 33, 34].map((n) =>
  codec.decode(Buffer.alloc(32, n)),
);
function accounts(s, fees = 0n) {
  function account(address, data, programAddress = token, lamports = 5000000n) {
    return {
      address,
      data,
      programAddress,
      lamports,
      executable: false,
      space: BigInt(data.length),
    };
  }
  function wallet(address, amount) {
    const b = Buffer.alloc(165);
    enc(M).copy(b);
    enc(address === C ? D : O).copy(b, 32);
    b.writeBigUInt64LE(amount, 64);
    b[108] = 1;
    // Revoke clears the option flag and allowance but leaves prior key bytes.
    if (address === A && s.delegateBytesStored) enc(D).copy(b, 76);
    if (address === A && s.allowance) {
      b.writeUInt32LE(1, 72);
      b.writeBigUInt64LE(s.allowance, 121);
    }
    return account(address, b);
  }
  const mint = Buffer.alloc(82);
  mint.writeUInt32LE(1);
  enc(O).copy(mint, 4);
  mint.writeBigUInt64LE(s.a + s.b + s.c, 36);
  mint[44] = 6;
  mint[45] = 1;
  return [
    wallet(A, s.a),
    wallet(B, s.b),
    wallet(C, s.c),
    account(M, mint),
    account(O, Buffer.alloc(0), system, 100000000n - fees),
    account(D, Buffer.alloc(0), system, 100000000n),
  ];
}
function ix(tag, keys, amount, decimals) {
  const data = Buffer.alloc(
    amount === undefined ? 1 : decimals === undefined ? 9 : 10,
  );
  data[0] = tag;
  if (amount !== undefined) data.writeBigUInt64LE(amount, 1);
  if (decimals !== undefined) data[9] = decimals;
  return {
    programAddress: token,
    data,
    accounts: keys.map((address) => ({
      address,
      role:
        address === O || address === D
          ? Role.READONLY_SIGNER
          : address === M && tag === 12
            ? Role.READONLY
            : Role.WRITABLE,
    })),
  };
}
function batch(instructions) {
  return {
    programAddress: token,
    accounts: instructions.flatMap((x) => x.accounts),
    data: Buffer.concat([
      Buffer.of(255),
      ...instructions.flatMap((x) => [
        Buffer.of(x.accounts.length, x.data.length),
        x.data,
      ]),
    ]),
  };
}
const move = (v, who = O, to = B) => ix(3, [A, to, who], v);
const checked = (v, d = 6) => ix(12, [A, M, B, O], v, d);
export function plan(n) {
  assert(Number.isInteger(n) && n >= 1 && n <= 100);
  const x = BigInt(n * 17 + 3),
    y = BigInt(n + 1);
  const rows = [];
  let s = {
    a:
      n % 10 === 0
        ? (1n << 53n) + BigInt(n) * 1000n
        : 100000n + BigInt(n) * 997n,
    b: 20000n + BigInt(n),
    c: 0n,
    allowance: 0n,
    delegateBytesStored: false,
  };
  function step(name, instructions, update = {}, error = null, index = null) {
    const before = s;
    s = { ...s, ...update };
    rows.push({ name, instructions, before, after: s, error, index });
  }
  const send = (v) => ({ a: s.a - v, b: s.b + v });
  step("Transfer", [move(x)], send(x));
  step("TransferChecked", [checked(y)], send(y));
  step("Approve", [ix(4, [A, D, O], 2n * x)], {
    allowance: 2n * x,
    delegateBytesStored: true,
  });
  step("Delegate transfer", [move(x, D)], { ...send(x), allowance: x });
  step("Above allowance", [move(x + 1n, D)], {}, 1, 0);
  step("Revoke", [ix(5, [A, O])], { allowance: 0n });
  step("Revoked delegate", [move(y, D)], {}, 4, 0);
  step("Wrong decimals", [checked(y, 5)], {}, 18, 0);
  step("Over balance", [move(s.a + 1n)], {}, 1, 0);
  step("Atomic rollback", [move(x), move(s.a - x + 1n, O, C)], {}, 1, 1);
  step("Two payouts", [move(x), move(y, O, C)], {
    a: s.a - x - y,
    b: s.b + x,
    c: s.c + y,
  });
  step("BurnChecked", [ix(15, [B, M, O], y, 6)], { b: s.b - y });
  step("MintToChecked", [ix(14, [M, A, O], y, 6)], { a: s.a + y });
  step("Self transfer", [move(y, O, A)]);
  step("Zero transfer", [checked(0n)]);
  return rows;
}
async function signed(vm, instructions) {
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(O, m),
    (m) => vm.setTransactionMessageLifetimeUsingLatestBlockhash(m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const tx = compileTransaction(msg);
  return signTransaction(D in tx.signatures ? [owner, delegate] : [owner], tx);
}
export function validate(actual, expected) {
  assert.equal(actual.exists, true);
  for (const k of [
    "address",
    "programAddress",
    "lamports",
    "executable",
    "space",
  ])
    assert.equal(actual[k], expected[k], k);
  assert.deepEqual(Buffer.from(actual.data), expected.data);
}
function submit(vm, tx, step, fees) {
  const out = vm.sendTransaction(tx);
  const failed = out instanceof FailedTransactionMetadata;
  const meta = failed ? out.meta() : out,
    cu = Number(meta.computeUnitsConsumed());
  assert(Number.isSafeInteger(cu) && cu > 0);
  assert.deepEqual(
    Buffer.from(meta.signature()),
    Buffer.from(tx.signatures[O]),
  );
  assert.equal(failed, step.error !== null, step.name);
  if (failed) {
    assert.equal(out.err().index, step.index);
    assert.equal(out.err().err().code, step.error);
  }
  assert.equal(meta.returnData().data().length, 0);
  for (const a of accounts(step.after, fees))
    validate(vm.getAccount(a.address), a);
  return cu;
}
export async function signatures() {
  const first = plan(1)[0];
  for (const name of Object.keys(programs)) {
    const vm = runtime(name, first.before);
    const tx = await signed(vm, first.instructions);
    const bad = vm.sendTransaction({
      ...tx,
      signatures: { ...tx.signatures, [O]: new Uint8Array(64) },
    });
    assert(bad instanceof FailedTransactionMetadata);
    assert.equal(bad.meta().computeUnitsConsumed(), 0n);
    for (const a of accounts(first.before))
      validate(vm.getAccount(a.address), a);
    submit(vm, tx, first, 5000n);
  }
}
export async function sequence(n) {
  const steps = plan(n),
    vms = Object.keys(programs).map((name) => runtime(name, steps[0].before));
  let fees = 0n;
  const history = [],
    modern = [];
  for (const [i, s] of steps.entries()) {
    const { name, instructions, before, after, error, index } = s;
    assert.equal(vms[0].latestBlockhash(), vms[1].latestBlockhash());
    const tx = await signed(vms[0], instructions);
    fees += 5000n * BigInt(Object.keys(tx.signatures).length);
    const [classic, pinocchio] = vms.map((vm) => submit(vm, tx, s, fees));
    const amounts = instructions.map((x) =>
      x.data.length === 1 ? null : x.data.readBigUInt64LE(1).toString(),
    );
    history.push({
      step: i + 1,
      name,
      amounts,
      before,
      after,
      error,
      index,
      classic,
      pinocchio,
    });
    for (const vm of vms) vm.expireBlockhash();
    if (instructions.length === 2) {
      const a = runtime("pinocchio", before),
        b = runtime("pinocchio", before);
      const batchIndex = error === null ? null : 0;
      const plain = submit(a, await signed(a, instructions), s, 5000n);
      const packed = submit(
        b,
        await signed(b, [batch(instructions)]),
        { ...s, index: batchIndex },
        5000n,
      );
      assert.equal(pinocchio, plain);
      modern.push({
        step: i + 1,
        name,
        plain,
        batch: packed,
        error,
        index,
        batchIndex,
      });
    }
  }
  return { sequence: n, history, modern };
}
const json = (v) =>
  JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
export function summarize(rows) {
  assert(rows.length > 0 && rows.length <= 100);
  for (const [i, r] of rows.entries()) {
    assert.equal(r.sequence, i + 1);
    assert.equal(r.history.length, 15);
    assert.equal(r.modern.length, 2);
    const expected = plan(i + 1);
    for (const [j, t] of r.history.entries()) {
      const s = expected[j];
      assert.equal(t.step, j + 1);
      for (const k of ["name", "error", "index", "before", "after"])
        assert.equal(json(t[k]), json(s[k]));
    }
    for (const [j, t] of r.modern.entries()) {
      const ref = r.history[9 + j];
      assert.deepEqual(
        [t.step, t.name, t.plain, t.error, t.index, t.batchIndex],
        [ref.step, ref.name, ref.pinocchio, ref.error, ref.index, j ? null : 0],
      );
    }
  }
  const mean = (key, i, field) =>
    rows.reduce((a, r) => {
      const v = r[key][i][field];
      assert(Number.isSafeInteger(v) && v > 0);
      return a + v;
    }, 0) / rows.length;
  const control = rows[0].history.map(({ name, error }, i) => ({
    name,
    error,
    classic: mean("history", i, "classic"),
    pinocchio: mean("history", i, "pinocchio"),
  }));
  const costs = [1, 0].map((i) => ({
    name: rows[0].modern[i].name,
    n: rows.length,
    plain: mean("modern", i, "plain"),
    batch: mean("modern", i, "batch"),
  }));
  const pairs = rows.flatMap((x) => x.modern);
  const higher = pairs.filter((x) => x.batch > x.plain).length,
    moved = pairs.filter((x) => x.index !== x.batchIndex).length;
  return {
    hashes,
    control,
    costs,
    higher,
    moved,
    decision:
      higher || moved || costs[0].batch >= costs[0].plain
        ? "Keep separate instructions"
        : "Review batching",
    rowsSHA256: digest(json(rows)),
  };
}
export async function study(out) {
  mkdirSync(out);
  await signatures();
  const rows = [];
  for (let i = 1; i <= 100; i++) rows.push(await sequence(i));
  const summary = summarize(rows);
  console.table(summary.costs);
  console.log(
    summary.decision,
    summary.higher,
    "costlier batches,",
    summary.moved,
    "changed error indices",
  );
  writeFileSync(
    join(out, "summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  writeFileSync(join(out, "rows.json"), json(rows));
  writeFileSync(
    join(out, "top-level.csv"),
    [
      "sequence,step,plain_cu,batch_cu,code,plain_index,batch_index",
      ...rows.flatMap((s) =>
        s.modern.map((t) =>
          [
            s.sequence,
            t.step,
            t.plain,
            t.batch,
            t.error,
            t.index,
            t.batchIndex,
          ].join(","),
        ),
      ),
    ].join("\n") + "\n",
  );
  return summary;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  assert.equal(process.versions.node.split(".")[0], "24");
  assert.deepEqual(
    await study(process.argv[2]),
    JSON.parse(readFileSync(new URL("./reference.json", import.meta.url))),
  );
  console.log(
    "PASS · 200 current comparisons and 1,500 historical pairs match the reference.",
  );
}

// Reuse the pinned images, public test identities and layouts in the validator study.
export {batch,programs,hashes,accounts,owner,delegate,token,O,D,loader};
