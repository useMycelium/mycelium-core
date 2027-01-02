import {
  AccountRole as R,
  getAddressCodec,
  createKeyPairSignerFromPrivateKeyBytes,
} from "@solana/kit";
import { snapshot, system } from "../studies/cases.mjs";
import { token, parseMultisig } from "./policy.mjs";
const codec = getAddressCodec();
const addr = (n) => codec.decode(Buffer.alloc(32, n));
const enc = (a) => Buffer.from(codec.encode(a));
export const ids = {
  old: addr(61),
  next: addr(62),
  source: addr(63),
  destination: addr(64),
};
const member = {};
for (const [i, key] of [..."ABCDEX"].entries())
  member[key] = await createKeyPairSignerFromPrivateKeyBytes(
    Buffer.alloc(32, 70 + i),
  );
export const signers = Object.fromEntries(
  Object.entries(member).map(([k, s]) => [k, s.address]),
);
const groups = { old: [2, "ABC"], next: [3, "CDE"] };
const account = (address, data, programAddress = token) => ({
  address,
  programAddress,
  data,
  lamports: 6000000n,
  space: BigInt(data.length),
  executable: false,
});
function wallet(owner, amount) {
  const b = Buffer.alloc(165);
  enc(addr(65)).copy(b);
  enc(owner).copy(b, 32);
  b.writeBigUInt64LE(BigInt(amount), 64);
  b[108] = 1;
  return b;
}
function config(group) {
  const [m, members] = groups[group],
    data = Buffer.alloc(355);
  data.set([m, members.length, 1]);
  [...members].forEach((k, i) => enc(signers[k]).copy(data, 3 + 32 * i));
  return data;
}
export function accounts(state) {
  return [
    ...["old", "next"].map((k) =>
      account(ids[k], state[k] ? config(k) : Buffer.alloc(355)),
    ),
    account(ids.source, wallet(ids[state.owner], 100 - state.paid)),
    account(ids.destination, wallet(signers.X, state.paid)),
  ];
}
const initial = { old: false, next: false, owner: "old", paid: 0 };
export const seed = () => [
  ...accounts(initial),
  ...Object.values(signers).map((s) => account(s, Buffer.alloc(0), system)),
];
const meta = (address, role = R.READONLY) => ({ address, role });
const init = (k) => ({
  programAddress: token,
  data: Buffer.from([19, groups[k][0]]),
  accounts: [
    meta(ids[k], R.WRITABLE),
    ...[...groups[k][1]].map((s) => meta(signers[s])),
  ],
});
function operation(group, keys, amount) {
  // Lowercase means a member account is present without signer privileges.
  const data = amount
    ? Buffer.alloc(9)
    : Buffer.concat([Buffer.from([6, 2, 1]), enc(ids.next)]);
  if (amount) {
    data[0] = 3;
    data.writeBigUInt64LE(BigInt(amount), 1);
  }
  return {
    programAddress: token,
    data,
    accounts: [
      meta(ids.source, R.WRITABLE),
      ...(amount ? [meta(ids.destination, R.WRITABLE)] : []),
      meta(ids[group]),
      ...[...keys].map((k) =>
        meta(
          signers[k.toUpperCase()],
          k === k.toUpperCase() ? R.READONLY_SIGNER : R.READONLY,
        ),
      ),
    ],
  };
}
const missing = "builtin:MissingRequiredSignature",
  wrong = "custom:4";
const send = (keys, amount, group = "old") => operation(group, keys, amount);
const rotate = (keys) => operation("old", keys, null);
const sequence = [
  [
    "initialize",
    "Initialize both multisigs",
    [init("old"), init("next")],
    "ok",
    { old: true, next: true },
  ],
  ["one-signer", "One signature", [send("A", 1)], missing],
  ["duplicate", "Same signer twice", [send("AA", 2)], missing],
  ["outsider", "One member and an outsider", [send("AX", 3)], missing],
  ["unsigned", "Member present without a signature", [send("Ab", 4)], missing],
  ["threshold", "Two distinct members", [send("AB", 5)], "ok", { paid: 5 }],
  ["denied-rotation", "One member tries to rotate", [rotate("B")], missing],
  [
    "rollback",
    "Rotation rolls back after a stale transfer",
    [rotate("AC"), send("AB", 6)],
    wrong,
    {},
    1,
  ],
  [
    "rotation",
    "Replace the account owner",
    [rotate("BC")],
    "ok",
    { owner: "next" },
  ],
  ["stale", "Old authority after rotation", [send("AC", 7)], wrong],
  [
    "new-threshold",
    "Two of three after rotation",
    [send("CD", 8, "next")],
    missing,
  ],
  [
    "new-quorum",
    "All three new members",
    [send("CDE", 9, "next")],
    "ok",
    { paid: 14 },
  ],
];
let state = initial;
export const cases = sequence.map(
  ([id, title, instructions, outcome, delta = {}, index = 0]) => {
    const before = state;
    state = { ...state, ...delta };
    const signerAddresses = new Set(
      instructions.flatMap((ix) =>
        ix.accounts
          .filter((a) => a.role === R.READONLY_SIGNER)
          .map((a) => a.address),
      ),
    );
    const keys = Object.entries(member).filter(([, s]) =>
      signerAddresses.has(s.address),
    );
    const row = {
      id,
      title,
      signedBy: keys.map(([k]) => k),
      before,
      after: state,
      instructions: instructions.map((ix) => ({
        accounts: ix.accounts,
        hex: ix.data.toString("hex"),
        programAddress: token,
      })),
      expected: { outcome, index: outcome === "ok" ? null : index },
    };
    return { row, instructions, keys: keys.map(([, s]) => s.keyPair) };
  },
);
export const tracked = (s) => accounts(s).map(snapshot);
export const policies = tracked(cases[0].row.after).slice(0, 2);
export const parsed = policies.map(parseMultisig);
