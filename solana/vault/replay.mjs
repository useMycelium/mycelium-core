// Local transactions only. The fee payer and both user keys are ephemeral.
import { strict as assert } from "node:assert";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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

const cap = 4294967295n;
const user = await generateKeyPairSigner();
const other = await generateKeyPairSigner();
const payer = await generateKeyPairSigner();
const program = address("7DYCAhqwQSKqqL1h8V1XmY1BTcMWxrASQYKNMy87jeg3");
const state = address("3qbR1eZRqXUWroWKKYhbDmR3FfqTHfqSU8zZSxtANzYh");
const publicKey = Buffer.from(getAddressCodec().encode(user.address));
const system = address("11111111111111111111111111111111");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const words = (xs) => {
  const out = Buffer.alloc(8 * xs.length);
  xs.forEach((x, i) => out.writeBigUInt64LE(x, i * 8));
  return out;
};
const serialize = (xs) => Buffer.concat([publicKey, words(xs)]);
const fund = (vm, id) =>
  assert(
    !(
      vm.airdrop(id, lamports(1_000_000_000n)) instanceof
      FailedTransactionMetadata
    ),
  );
if (process.versions.node.split(".")[0] !== "24") throw Error("Use Node 24");
const pairs = ["ceil", "floor"].map((name) => {
  const bytes = Buffer.from(
    readFileSync(
      new URL("./fixtures/" + name + ".so.b64", import.meta.url),
      "ascii",
    ),
    "base64",
  );
  const vm = new LiteSVM().withSigverify(true).withTransactionHistory(0n);
  for (const account of [payer, user, other]) fund(vm, account.address);
  vm.addProgram(program, bytes);
  return { name, vm, bytes: bytes.length, sha256: sha(bytes) };
});

// Exact integer reference, independent of the fixture's add-before-divide expression.
function oracle([a, s, b, p], mode, x, guard, rounded) {
  if (
    guard ||
    a === 0n ||
    s === 0n ||
    s > cap ||
    a + p > cap ||
    b > s ||
    !x ||
    (mode !== 0 && mode !== 1)
  )
    return null;
  if ((mode === 0 && x > a) || (mode === 1 && x > b)) return null;
  const out = mode === 0 ? x : (x * a) / s;
  const burn =
    mode === 1 ? x : (x * s) / a + (rounded && (x * s) % a !== 0n ? 1n : 0n);
  if (!out || !burn || burn > b || (burn === s && out !== a)) return null;
  return [a - out, s - burn, b - burn, p + out];
}

async function transact(vm, ledger, mode, x, guard, reset = true) {
  const actor = guard === "wrong-key" ? other : user;
  const signed = guard !== "unsigned";
  const owner = guard === "foreign-owner" ? system : program;
  const init = serialize(ledger);
  if (reset)
    vm.setAccount({
      address: state,
      programAddress: owner,
      lamports: lamports(10000000n),
      data: new Uint8Array(init),
      space: 64n,
      executable: false,
    });
  const before = vm.getAccount(state);
  assert.deepEqual(Buffer.from(before.data), init);
  const msg = pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayer(payer.address, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: vm.latestBlockhash(), lastValidBlockHeight: 100n },
        m,
      ),
    (m) =>
      appendTransactionMessageInstructions(
        [
          {
            programAddress: program,
            accounts: [
              {
                address: state,
                role:
                  guard === "readonly"
                    ? AccountRole.READONLY
                    : AccountRole.WRITABLE,
              },
              {
                address: actor.address,
                role: signed
                  ? AccountRole.READONLY_SIGNER
                  : AccountRole.READONLY,
              },
            ],
            data: Buffer.concat([Buffer.from([mode]), words([x])]),
          },
        ],
        m,
      ),
    compileTransaction,
  );
  const tx = await signTransaction(
    signed ? [payer.keyPair, actor.keyPair] : [payer.keyPair],
    msg,
  );
  const res = vm.sendTransaction(tx);
  const failed = res instanceof FailedTransactionMetadata;
  const meta = failed ? res.meta() : res;
  const cu = Number(meta.computeUnitsConsumed());
  assert(Number.isSafeInteger(cu) && cu > 0);
  const after = vm.getAccount(state);
  const data = Buffer.from(after.data);
  assert.equal(after.programAddress, owner);
  assert.equal(after.lamports, before.lamports);
  assert.equal(after.executable, false);
  assert.equal(data.length, 64);
  assert.deepEqual(data.subarray(0, 32), publicKey);
  if (failed) {
    const error = res.err();
    const code = error?.err?.()?.code;
    assert.equal(error?.index, 0, String(error));
    assert(Number.isInteger(code), String(error));
    assert.deepEqual(data, init, "A rejection changed the ledger");
    return { next: null, cu, code };
  }
  return { next: [32, 40, 48, 56].map((i) => data.readBigUInt64LE(i)), cu };
}

const totals = {};
const verdicts = [
  "sameSuccess",
  "sameRejection",
  "differentState",
  "ceilOnly",
  "floorOnly",
];
const blank = () =>
  Object.fromEntries(["cases", ...verdicts].map((k) => [k, 0]));
const spending = [[], []];
const samples = [];
const describe = (data) =>
  JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
async function test(
  group,
  ledger,
  mode,
  x,
  guard = "",
  name = "",
  mustReject = false,
) {
  const out = [];
  for (const [i, { vm }] of pairs.entries()) {
    const got = await transact(vm, ledger, mode, x, guard);
    const expected = oracle(ledger, mode, x, guard, i === 0);
    assert.deepEqual(
      got.next,
      expected,
      describe({ group, ledger, mode, x, guard, name, i, got, expected }),
    );
    if (mustReject) assert.equal(got.next, null);
    if (guard)
      assert.equal(
        got.code,
        { unsigned: 3, "wrong-key": 13, "foreign-owner": 9, readonly: 4 }[
          guard
        ],
      );
    if (got.next) {
      const [a, s, b, p] = got.next;
      assert.equal(a + p, ledger[0] + ledger[3]);
      assert.equal(s - b, ledger[1] - ledger[2]);
      assert(s > 0n || a === 0n);
      if (i === 0)
        assert(a * ledger[1] >= ledger[0] * s, "Backing per share fell");
    }
    out.push(got);
  }
  const [l, r] = out;
  let verdict;
  if (l.next && r.next) {
    verdict =
      describe(l.next) === describe(r.next) ? "sameSuccess" : "differentState";
    if (verdict === "sameSuccess")
      out.forEach((v, i) => spending[i].push(v.cu));
    else {
      assert.equal(mode, 0);
      assert.equal(r.next[2] - l.next[2], 1n);
      assert(r.next[0] * ledger[1] < ledger[0] * r.next[1]);
    }
  } else if (!l.next && !r.next) {
    assert.equal(l.code, r.code);
    verdict = "sameRejection";
  } else verdict = l.next ? "ceilOnly" : "floorOnly";
  if (mode === 1) assert(["sameSuccess", "sameRejection"].includes(verdict));
  const t = (totals[group] ??= blank());
  t.cases++;
  t[verdict]++;
  if (name)
    samples.push({ name, ledger, mode, x, guard, verdict, ceil: l, floor: r });
}
for (let a = 1n; a <= 20n; a++)
  for (let s = 1n; s <= 20n; s++) {
    for (let x = 1n; x <= a; x++) await test("withdraw", [a, s, s, 0n], 0, x);
    for (let x = 1n; x <= s; x++) await test("redeem", [a, s, s, 0n], 1, x);
  }
// A deterministic 32-bit LCG exercises larger amounts and partial balances.
let seed = 1901n;
function draw(n) {
  seed = (1664525n * seed + 1013904223n) % (1n << 32n);
  return 1n + (seed % n);
}
for (let i = 0; i < 800; i++) {
  const a = draw(cap - 20n) + 20n,
    s = draw(cap),
    b = draw(s),
    ledger = [a, s, b, 0n];
  await test("withdraw", ledger, 0, draw(a));
  await test("redeem", ledger, 1, draw(b));
}
const base = [10n, 6n, 4n, 0n];
for (const guard of ["wrong-key", "unsigned", "foreign-owner", "readonly"]) {
  for (const mode of [0, 1])
    await test("access", base, mode, 3n, guard, guard + "-" + mode, true);
}
for (const [name, l, m, x] of [
  ["zero assets", [0n, 6n, 4n, 0n], 0, 1n],
  ["zero supply", [10n, 0n, 0n, 0n], 1, 1n],
  ["bad balance", [10n, 6n, 7n, 0n], 0, 1n],
  ["zero withdraw", base, 0, 0n],
  ["zero redeem", base, 1, 0n],
  ["insufficient liquidity", base, 0, 11n],
  ["insufficient shares", base, 1, 5n],
  ["dust redemption", [1n, 10n, 9n, 0n], 1, 1n],
  ["bad mode", base, 2, 3n],
  ["assets over cap", [cap + 1n, 1n, 1n, 0n], 0, 1n],
  ["supply over cap", [1n, cap + 1n, 1n, 0n], 1, 1n],
  ["paid over cap", [10n, 6n, 4n, cap], 0, 3n],
  ["max instruction", base, 0, (1n << 64n) - 1n],
])
  await test("guards", l, m, x, "", name, true);
for (const [name, l, m, x] of [
  ["rounding", base, 0, 3n],
  ["insufficient burn", [10n, 6n, 1n, 0n], 0, 3n],
  ["floor rounds to zero", base, 0, 1n],
  ["last share dust", [10n, 6n, 6n, 0n], 0, 9n],
  ["largest withdraw", [cap, cap, cap, 0n], 0, cap],
  ["largest redeem", [cap, cap, cap, 0n], 1, cap],
  ["exact redeem", base, 1, 3n],
  ["exact withdraw", base, 0, 5n],
])
  await test("boundaries", l, m, x, "", name);

const sequence = {};
for (const [i, { vm, name }] of pairs.entries()) {
  const first = await transact(vm, base, 0, 3n, "");
  assert.deepEqual(first.next, i ? [7n, 5n, 3n, 3n] : [7n, 4n, 2n, 3n]);
  const second = await transact(vm, first.next, 1, first.next[2], "", false);
  assert.deepEqual(second.next, i ? [3n, 2n, 0n, 7n] : [4n, 2n, 0n, 6n]);
  sequence[name] = { withdraw: first, redeemAllOwned: second };
}
const counts = blank();
for (const t of Object.values(totals))
  for (const k of Object.keys(t)) counts[k] += t[k];
assert.equal(counts.cases, 10029);
assert.equal(totals.withdraw.cases, 5000);
assert.equal(totals.redeem.cases, 5000);
assert(totals.withdraw.differentState > 0 && totals.withdraw.floorOnly > 0);
const matchedCU = spending.map((xs) => {
  xs.sort((a, b) => a - b);
  return {
    n: xs.length,
    mean: xs.reduce((s, x) => s + x, 0) / xs.length,
    p95: xs[Math.ceil(xs.length * 0.95) - 1],
  };
});
const report = {
  schema: "mycelium.vault/1",
  scope:
    "Signed local LiteSVM ledger transactions. No token transfers or ELF proof.",
  order: ["assets", "supply", "balance", "paid"],
  programs: pairs.map(({ vm, ...v }) => v),
  counts,
  totals,
  matchedCU,
  sequence,
  samples,
};
console.log(describe({ ...report, samples: undefined }));
if (process.argv[2])
  writeFileSync(process.argv[2], describe(report) + "\n", { flag: "wx" });
