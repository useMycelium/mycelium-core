import assert from "node:assert/strict";
import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import {
  getAddressCodec,
  getProgramDerivedAddress,
  createKeyPairFromPrivateKeyBytes,
  getAddressFromPublicKey,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  appendTransactionMessageInstructions,
  compileTransaction,
  signTransaction,
  pipe,
} from "@solana/kit";
import { parseFixture } from "../../fixtures.mjs";
import { compare } from "../../compare.mjs";

const codec = getAddressCodec(),
  enc = (x) => Buffer.from(codec.encode(x)),
  id = (n) => codec.decode(Buffer.alloc(32, n));
const system = "11111111111111111111111111111111",
  programId = id(75),
  destination = id(76);
// Public isolated test identities. Never fund them.
const key = await createKeyPairFromPrivateKeyBytes(Buffer.alloc(32, 77)),
  admin = await getAddressFromPublicKey(key.publicKey);
const pda = async (label, x) =>
  (
    await getProgramDerivedAddress({
      programAddress: programId,
      seeds: [label, enc(x), Buffer.alloc(8)],
    })
  )[0];
const vault = await pda("vault", admin),
  proposal = await pda("proposal", vault);
const vm = new LiteSVM();
const fee = vm.minimumBalanceForRentExemption(83n),
  prefund = vm.minimumBalanceForRentExemption(0n),
  delay = 3600n,
  eta = vm.getClock().unixTimestamp + delay;
const u64 = (x) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(x);
  return b;
};
const bytes = (...a) => Buffer.concat(a);
const header = bytes(Buffer.of(1, 1), enc(admin), u64(delay));
const account = (
  address,
  writable,
  lamports,
  owner = system,
  data = Buffer.alloc(0),
) => ({
  address,
  writable,
  signer: address === admin,
  lamports: String(lamports),
  owner,
  dataHex: data.toString("hex"),
});
export function fixture(n = 1000) {
  assert(Number.isSafeInteger(n) && n >= 6 && n <= 9999);
  const amounts = [
    1n,
    1000000000n,
    (1n << 64n) - 1n,
    1n << 53n,
    (1n << 53n) + 1n,
    1n << 63n,
  ];
  while (amounts.length < n) amounts.push(BigInt(amounts.length) * 1000003n);
  return {
    programId,
    accounts: [
      account(admin, true, 20000000000n),
      account(vault, true, 5000000000n, "program", bytes(header, u64(0n))),
      account(proposal, true, prefund),
      account(destination, false, 10000000n),
      { address: system, builtin: true },
    ],
    cases: [...amounts, 0n].map((x) => ({
      name: "withdraw-" + x,
      dataHex: "01" + u64(x).toString("hex"),
      expect: x === 0n ? 4 : "success",
    })),
  };
}
export function expected(amount) {
  return [
    [vault, 5000000000n, bytes(header, u64(1n)), programId],
    [
      proposal,
      fee,
      bytes(
        Buffer.of(2, 1),
        enc(vault),
        u64(eta),
        Buffer.of(0),
        u64(amount),
        enc(destination),
      ),
      programId,
    ],
    [admin, 20000000000n - (fee - prefund), Buffer.alloc(0), system],
  ].map(([address, lamports, data, owner]) => ({
    address,
    lamports: String(lamports),
    data,
    owner,
    executable: false,
  }));
}
export function oracle(out, amount) {
  assert.equal(out.outcome, "success");
  assert.equal(out.returnData, null);
  for (const e of expected(amount)) {
    const found = out.accounts.filter((a) => a.address === e.address);
    assert.equal(found.length, 1, "Missing post-state " + e.address);
    assert.deepEqual(found[0], e);
  }
}
// Send real signed transactions for the aliased metas. Core's regular parser only accepts unique accounts.
export async function aliases(binary) {
  const parsed = parseFixture(fixture(6));
  const rows = [];
  for (const destination of [vault, proposal]) {
    const v = new LiteSVM().withSigverify(true);
    v.addProgram(programId, binary);
    for (const a of parsed.accounts) if (a.state) v.setAccount(a.state);
    const accounts = parsed.accounts.map(({ address, role }, i) => ({
      address: i === 3 ? destination : address,
      role,
    }));
    const msg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(admin, m),
      (m) => v.setTransactionMessageLifetimeUsingLatestBlockhash(m),
      (m) =>
        appendTransactionMessageInstructions(
          [{ programAddress: programId, accounts, data: parsed.cases[0].data }],
          m,
        ),
    );
    const tx = await signTransaction([key], compileTransaction(msg));
    const out = v.sendTransaction(tx);
    assert(
      out instanceof FailedTransactionMetadata,
      "Expected invalid destination",
    );
    assert.equal(out.err().index, 0);
    assert.equal(out.err().err().code, 5);
    const cu = Number(out.meta().computeUnitsConsumed());
    assert(Number.isSafeInteger(cu) && cu > 0);
    for (const a of parsed.accounts.filter((x) => x.state)) {
      const state = v.getAccount(a.address);
      assert.equal(state.programAddress, a.state.programAddress);
      assert.equal(
        state.lamports,
        a.state.lamports - (a.address === admin ? 5000n : 0n),
      );
      assert.deepEqual(Buffer.from(state.data), Buffer.from(a.state.data));
      assert.equal(state.executable, false);
    }
    rows.push({
      destination: destination === vault ? "vault" : "proposal",
      code: 5,
      cu,
    });
  }
  return rows;
}
export async function checkBuild(base, arm, input) {
  const raw = Buffer.from(JSON.stringify(input));
  const { report } = compare(base, arm, raw, 0, (i, c, a, b, row) => {
    assert.equal(
      row.result,
      c.expected === "success" ? "matched" : "expected-rejection",
      JSON.stringify(row),
    );
    if (c.expected === "success") {
      const amount = c.data.readBigUInt64LE(1);
      oracle(a, amount);
      oracle(b, amount);
    }
  });
  const alias = await aliases(arm);
  return { report, alias };
}
