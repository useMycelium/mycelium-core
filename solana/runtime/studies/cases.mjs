import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  AccountRole,
  createKeyPairFromPrivateKeyBytes,
  createKeyPairSignerFromPrivateKeyBytes,
} from "@solana/kit";
import {
  batch,
  plan,
  accounts,
  owner,
  delegate,
  D,
  O,
  hashes,
} from "../../studies/token/study.mjs";
import { fixture, expected } from "../../studies/timelock/fixture.mjs";
export const sha = (b) => createHash("sha256").update(b).digest("hex");
export const system = "11111111111111111111111111111111";
export const payer = await createKeyPairSignerFromPrivateKeyBytes(
  Buffer.alloc(32, 51),
);
const adminKey = await createKeyPairFromPrivateKeyBytes(Buffer.alloc(32, 77));
const source = JSON.parse(
  readFileSync(
    new URL("../../studies/timelock/reference.json", import.meta.url),
  ),
);
const f = fixture(6);
export const lock = f.programId;
const pairs = [
  ["classic", "rust"],
  ["pinocchio", "fat2"],
];
export const pins = {
  ...hashes,
  ...Object.fromEntries(
    pairs.map(([, id]) => [
      id,
      source.builds.find((b) => b.label === id).sha256,
    ]),
  ),
};
const prefund = 3000000n;
export function snapshot(a) {
  assert(
    a && a.exists !== false && typeof a.executable === "boolean",
    "Missing account",
  );
  const data = Array.isArray(a.data)
    ? Buffer.from(a.data[0], "base64")
    : Buffer.from(a.data);
  if (typeof a.lamports === "number") assert(Number.isSafeInteger(a.lamports));
  return {
    owner: a.programAddress ?? a.owner,
    lamports: String(a.lamports),
    executable: a.executable,
    hex: data.toString("hex"),
  };
}
const snapshots = (xs) => xs.map(snapshot);
const steps = plan(10);
const start = accounts(steps[0].before);
const vault = f.accounts.slice(0, 4).map((a, i) => {
  const data = Buffer.from(a.dataHex, "hex");
  return {
    address: a.address,
    programAddress: a.owner === "program" ? lock : a.owner,
    lamports: i === 2 ? prefund : BigInt(a.lamports),
    executable: false,
    data,
    space: BigInt(data.length),
  };
});
const initial = [...start, ...vault];
const payouts = steps.map((s) => ({
  name: s.name,
  kind: "token",
  names: [
    "source",
    "recipient",
    "second recipient",
    "mint",
    "owner",
    "delegate",
  ],
  ids: start.map((a) => a.address),
  instructions: s.instructions,
  keys: [
    [O, owner],
    [D, delegate],
  ]
    .filter(([id]) =>
      s.instructions.some((ix) =>
        ix.accounts.some(
          (a) => a.address === id && a.role === AccountRole.READONLY_SIGNER,
        ),
      ),
    )
    .map(([, key]) => key),
  outcome: s.error === null ? "ok" : "custom:" + s.error,
  index: s.index,
  before: snapshots(accounts(s.before)),
  after: snapshots(accounts(s.after)),
}));
const proposals = [
  ["Zero amount", "custom:4", 0n, 3],
  ["Vault as destination", "custom:5", 1n, 1],
  ["Proposal as destination", "custom:5", 1n, 2],
  ["Truncated data", "builtin:InvalidInstructionData", null, 3],
  ["Propose withdrawal", "ok", (1n << 64n) - 1n, 3],
].map(([name, outcome, amount, dest]) => {
  const data = Buffer.alloc(amount === null ? 1 : 9);
  data[0] = 1;
  if (amount !== null) data.writeBigUInt64LE(amount, 1);
  const metas = f.accounts.map((a, i) => ({
    address: f.accounts[i === 3 ? dest : i].address,
    role:
      i === 0
        ? AccountRole.WRITABLE_SIGNER
        : i < 3
          ? AccountRole.WRITABLE
          : AccountRole.READONLY,
  }));
  const before = snapshots(vault),
    after = structuredClone(before);
  if (outcome === "ok") {
    const [v, p] = expected(amount);
    after[1] = snapshot(v);
    const normalized = Buffer.from(p.data);
    normalized.writeBigInt64LE(3600n, 34);
    after[2] = snapshot({ ...p, data: normalized, lamports: prefund });
  }
  return {
    name,
    kind: "timelock",
    names: ["admin", "vault", "proposal", "destination"],
    ids: vault.map((a) => a.address),
    keys: [adminKey],
    instructions: [{ programAddress: lock, accounts: metas, data }],
    outcome,
    index: outcome === "ok" ? null : 0,
    before,
    after,
  };
});
export const cases = [...payouts, ...proposals];
const packed = payouts
  .slice(9, 11)
  .map((c) => ({
    ...c,
    instructions: [batch(c.instructions)],
    index: c.index === null ? null : 0,
  }));
export const rounds = [
  ...pairs.map((pair) => ({ pair, inputs: cases, seed: initial })),
  { pair: ["pinocchio"], inputs: packed, seed: accounts(steps[9].before) },
];
export function normalize(c, actual, clock) {
  const state = structuredClone(actual);
  if (c.kind === "timelock" && c.outcome === "ok") {
    const proposal = Buffer.from(state[2].hex, "hex");
    assert.equal(proposal.length, 83);
    assert(Number.isSafeInteger(clock) && clock >= 0);
    assert.equal(
      proposal.readBigInt64LE(34),
      BigInt(clock) + 3600n,
      "Incorrect execution time",
    );
    proposal.writeBigInt64LE(3600n, 34);
    state[2].hex = proposal.toString("hex");
  }
  return state;
}
export function observation(c, outcome, index, state, clock) {
  const post = normalize(c, state, clock);
  assert.equal(outcome, c.outcome, c.name + " outcome");
  assert.equal(index, c.index, c.name + " failed instruction");
  assert.deepEqual(post, c.after);
  return { outcome, index, postSha256: sha(JSON.stringify(post)) };
}
export function describe(c, build) {
  return {
    build,
    name: c.name,
    kind: c.kind,
    accounts: c.names.map((name, i) => ({
      name,
      address: c.ids[i],
      before: c.before[i],
      after: c.after[i],
    })),
    instructions: c.instructions.map(({ programAddress, accounts, data }) => ({
      programAddress,
      accounts,
      hex: Buffer.from(data).toString("hex"),
    })),
    expected: {
      outcome: c.outcome,
      index: c.index,
      postSha256: sha(JSON.stringify(c.after)),
    },
  };
}
export function report(rows, full) {
  return {
    schema: "mycelium-stateful-v1",
    lite: "1.6.4",
    agave: full ? "4.2.0" : null,
    upstream: source.upstream,
    binaries: pins,
    proposalTime: "seconds after transaction clock",
    rows,
  };
}
export function verify(data, full = true) {
  const rows = rounds.flatMap(({ pair, inputs }) =>
    inputs.map((c) => {
      const row = describe(c, pair[c.kind === "token" ? 0 : 1]);
      return {
        ...row,
        lite: row.expected,
        ...(full ? { agave: row.expected } : {}),
      };
    }),
  );
  assert.deepEqual(data, report(rows, full));
}
