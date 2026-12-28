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
const stranger = await generateKeyPairSigner();
const actors = [user, other];
const keyB = Buffer.from(getAddressCodec().encode(other.address));
const init = [10n, 6n, 4n, 2n, 0n, 0n]; // assets, supply, A shares, B shares, A paid, B paid
const pack = (xs, duplicate) =>
  Buffer.concat([publicKey, duplicate ? publicKey : keyB, words(xs)]);
const encode = (value) =>
  JSON.stringify(value, (_, x) => (typeof x === "bigint" ? String(x) : x), 2);
const programs = ["ceil", "floor"].map((name) => {
  const vm = new LiteSVM().withSigverify(true).withTransactionHistory(0n);
  for (const signer of [payer, ...actors, stranger]) {
    assert(
      !(
        vm.airdrop(signer.address, lamports(1000000000n)) instanceof
        FailedTransactionMetadata
      ),
    );
  }
  const bytes = readFileSync(new URL(name + ".so", import.meta.url));
  vm.addProgram(program, bytes);
  return { name, vm, bytes: bytes.length, sha256: sha(bytes) };
});
function oracle(xs, who, mode, x, ceil, guard) {
  const [a, s, l, r, u, v] = xs;
  if (
    guard ||
    who > 1 ||
    mode > 1 ||
    !a ||
    !s ||
    !x ||
    a + u + v > cap ||
    s > cap ||
    l + r !== s
  )
    return null;
  const burn =
    mode === 1 ? x : (x * s) / a + (ceil && (x * s) % a !== 0n ? 1n : 0n);
  const payout = mode === 1 ? (x * a) / s : x;
  if (
    burn === 0n ||
    burn > xs[2 + who] ||
    !payout ||
    payout > a ||
    (burn === s && payout !== a)
  )
    return null;
  const next = xs.slice();
  next[0] -= payout;
  next[1] -= burn;
  next[2 + who] -= burn;
  next[4 + who] += payout;
  return next;
}
const stats = { calls: 0, accepted: 0, rejected: 0 };
function start({ vm }, xs, guard = "") {
  vm.setAccount({
    address: state,
    programAddress: guard === "foreign" ? system : program,
    lamports: lamports(10000000n),
    data: new Uint8Array(pack(xs, guard === "duplicate")),
    space: 112n,
    executable: false,
  });
}
async function apply({ vm, name }, xs, who, mode, x, guard = "") {
  const signer =
    guard === "cross"
      ? actors[1 - who]
      : guard === "stranger"
        ? stranger
        : (actors[who] ?? user);
  const signed = guard !== "missing";
  const before = vm.getAccount(state);
  assert.deepEqual(Buffer.from(before.data), pack(xs, guard === "duplicate"));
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
                address: signer.address,
                role: signed
                  ? AccountRole.READONLY_SIGNER
                  : AccountRole.READONLY,
              },
            ],
            data: Buffer.concat([Buffer.from([who, mode]), words([x])]),
          },
        ],
        m,
      ),
    compileTransaction,
  );
  const tx = await signTransaction(
    signed ? [payer.keyPair, signer.keyPair] : [payer.keyPair],
    msg,
  );
  const res = vm.sendTransaction(tx);
  const after = vm.getAccount(state);
  const data = Buffer.from(after.data);
  assert.equal(after.programAddress, before.programAddress);
  assert.equal(after.lamports, before.lamports);
  assert.equal(after.executable, false);
  const failed = res instanceof FailedTransactionMetadata;
  const cu = Number((failed ? res.meta() : res).computeUnitsConsumed());
  assert(Number.isSafeInteger(cu) && cu > 0);
  const expected = oracle(xs, who, mode, x, name === "ceil", guard);
  stats.calls++;
  assert.equal(
    failed,
    expected === null,
    encode({
      name,
      xs,
      who,
      mode,
      x,
      guard,
      expected,
      logs: res instanceof FailedTransactionMetadata ? res.meta().logs() : [],
    }),
  );
  if (failed) {
    const error = res.err();
    const code = error?.err?.()?.code;
    assert.equal(error.index, 0);
    assert.equal(
      code,
      { missing: 3, foreign: 9, readonly: 4 }[guard] ?? 13,
      encode({ guard, who, mode, x, xs, code }),
    );
    assert.deepEqual(data, Buffer.from(before.data));
    stats.rejected++;
    return { next: null, cu, code };
  }
  assert.deepEqual(data, pack(expected, false));
  const next = Array.from({ length: 6 }, (_, j) =>
    data.readBigUInt64LE(64 + 8 * j),
  );
  assert.equal(next[0] + next[4] + next[5], xs[0] + xs[4] + xs[5]);
  assert.equal(next[1], next[2] + next[3]);
  assert.equal(next[3 - who], xs[3 - who]);
  assert.equal(next[5 - who], xs[5 - who]);
  if (name === "ceil") assert(next[0] * xs[1] >= xs[0] * next[1]);
  stats.accepted++;
  return { next, cu };
}
async function exit(p, xs, who, n, reverse = false) {
  start(p, xs);
  const legs = [];
  const first = await apply(p, xs, who, 0, n);
  legs.push(first);
  if (!first.next) return { stop: "withdraw", legs };
  let stateNow = first.next;
  for (const index of reverse ? [1 - who, who] : [who, 1 - who]) {
    if (!stateNow[2 + index]) continue;
    const step = await apply(p, stateNow, index, 1, stateNow[2 + index]);
    legs.push(step);
    if (!step.next) return { stop: "redeem", legs };
    stateNow = step.next;
  }
  assert.deepEqual(stateNow.slice(0, 4), [0n, 0n, 0n, 0n]);
  return { stop: "closed", paid: stateNow.slice(4), legs };
}
const example = {};
const guards = [];
for (const p of programs) {
  const normal = await exit(p, init, 0, 3n);
  const reverse = await exit(p, init, 0, 3n, true);
  assert.deepEqual(normal.paid, p.name === "ceil" ? [6n, 4n] : [7n, 3n]);
  assert.deepEqual(reverse.paid, p.name === "ceil" ? [7n, 3n] : [8n, 2n]);
  example[p.name] = { normal, reverse };
  console.log(p.name, encode(example[p.name]));
  for (const who of [0, 1]) {
    for (const guard of [
      "cross",
      "missing",
      "stranger",
      "readonly",
      "foreign",
      "duplicate",
    ]) {
      for (const mode of [0, 1]) {
        start(p, init, guard);
        const r = await apply(p, init, who, mode, 2n, guard);
        assert.equal(r.next, null);
        guards.push({ program: p.name, who, mode, guard, code: r.code });
      }
    }
  }
  for (const [xs, w, m, x] of [
    [init, 2, 0, 3n],
    [init, 0, 2, 3n],
    [init, 1, 1, 3n],
    [init, 0, 0, 0n],
    [init, 0, 0, 11n],
    [[10n, 6n, 4n, 1n, 0n, 0n], 0, 0, 3n],
    [[1n, 10n, 9n, 1n, 0n, 0n], 1, 1, 1n],
    [[10n, 6n, 4n, 2n, 0n, cap], 1, 1, 1n],
    [init, 1, 1, 2n ** 64n - 1n],
  ]) {
    start(p, xs);
    assert.equal((await apply(p, xs, w, m, x)).next, null);
  }
  const limit = await exit(p, [cap, cap, cap - 1n, 1n, 0n, 0n], 0, cap - 2n);
  assert.deepEqual(limit.paid, [cap - 1n, 1n]);
}
const blank = () => ({
  pairs: 0,
  sameFinal: 0,
  redistributed: 0,
  ceilOnlyClosed: 0,
  floorOnlyClosed: 0,
  neitherClosed: 0,
});
const orders = [blank(), blank()];
const traces = readFileSync(process.argv[3], "utf8")
  .split(/\r?\n/)
  .filter((s) => s.startsWith("PAIR "));
assert.equal(traces.length, 6480);
const legText = (out) =>
  out.legs.map((r) => (r.next ? r.next.join(",") : "X")).join(";");
const observed = [];
const beforeGrid = stats.calls;
const firstHolderDelta = { higher: 0, lower: 0 };
for (let a = 2n; a <= 10n; a++) {
  for (let s = 2n; s <= 9n; s++)
    for (let l = 1n; l < s; l++)
      for (let x = 1n; x < a; x++)
        for (const who of [0, 1])
          for (const reverse of [false, true]) {
            const totals = orders[Number(reverse)];
            const xs = [a, s, l, s - l, 0n, 0n];
            const left = await exit(programs[0], xs, who, x, reverse);
            const right = await exit(programs[1], xs, who, x, reverse);
            const row =
              "PAIR " +
              [a, s, l, x, Boolean(who), reverse].join(",") +
              " " +
              legText(left) +
              " " +
              legText(right);
            assert.equal(
              row,
              traces[observed.length],
              "Trace mismatch at " + row + " vs " + traces[observed.length],
            );
            observed.push(row);
            totals.pairs++;
            if (left.paid && right.paid) {
              const delta = right.paid[who] - left.paid[who];
              assert.equal(delta, left.paid[1 - who] - right.paid[1 - who]);
              if (delta === 0n) totals.sameFinal++;
              else {
                totals.redistributed++;
                firstHolderDelta[delta > 0n ? "higher" : "lower"]++;
              }
            } else if (left.paid) totals.ceilOnlyClosed++;
            else if (right.paid) totals.floorOnlyClosed++;
            else totals.neitherClosed++;
          }
}
for (const totals of orders) {
  assert.equal(totals.pairs, 3240);
  assert.equal(
    totals.pairs,
    Object.values(totals)
      .slice(1)
      .reduce((a, b) => a + b, 0),
  );
  assert(totals.redistributed > 0 && totals.sameFinal > 0);
}
assert.equal(observed.length, 6480);
const bytes = observed.join("\n") + "\n";
writeFileSync(process.argv[4], bytes, { flag: "wx" });
const summary = {
  withdrawerFirst: orders[0],
  otherFirst: orders[1],
  matchedModelPairs: observed.length,
  traceSha256: sha(bytes),
  gridCalls: stats.calls - beforeGrid,
  firstHolderDelta,
  stats,
  accessRejections: guards.length,
};
console.log(encode(summary));
if (process.argv[2])
  writeFileSync(
    process.argv[2],
    encode({
      schema: "mycelium.two-signer/1",
      programs: programs.map(({ vm, ...x }) => x),
      summary,
      example,
      guards,
    }) + "\n",
    { flag: "wx" },
  );
