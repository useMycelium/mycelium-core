import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
const require = createRequire(import.meta.url);
const litesvm = require("litesvm/package.json").version;
const kit = require(
  resolve(dirname(require.resolve("@solana/kit")), "../package.json"),
).version;
import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import {
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
  compileTransaction,
  getAddressCodec,
  lamports,
  pipe,
} from "@solana/kit";
import { check, digest, payer, parseFixture } from "./fixtures.mjs";

export function vmFor(bytes, fixture) {
  const vm = new LiteSVM()
    .withSigverify(false)
    .withTransactionHistory(0n)
    .withLogBytesLimit(16384n);
  check(
    !vm.getAccount(fixture.program).exists,
    "Cannot replace a built-in program",
  );
  check(
    !(
      vm.airdrop(payer, lamports(2000000000n)) instanceof
      FailedTransactionMetadata
    ),
    "Fee payer setup failed",
  );
  vm.addProgram(fixture.program, bytes);
  check(vm.getAccount(fixture.program).executable, "Program failed to load");
  for (const a of fixture.accounts) {
    const prior = vm.getAccount(a.address);
    if (!a.state) {
      check(prior.exists, "Missing built-in " + a.address);
      continue;
    }
    check(!prior.exists, "Cannot overwrite VM account " + a.address);
    vm.setAccount(a.state);
  }
  return vm;
}

function snapshot(a) {
  return {
    address: a.address,
    owner: a.programAddress,
    lamports: a.lamports.toString(),
    executable: a.executable,
    data: Buffer.from(a.data),
  };
}
function simulate(vm, tx) {
  return decodeSimulation(vm.simulateTransaction(tx));
}
export function decodeSimulation(s) {
  const m = s.meta(),
    cu = Number(m.computeUnitsConsumed());
  if (s instanceof FailedTransactionMetadata) {
    const error = s.err();
    const cause = error?.err?.();
    if (error?.index === 0 && Number.isInteger(cause?.code) && cu > 0)
      return { outcome: "rejected", code: cause.code, cu };
    return { outcome: "runtime-error", error: String(error).slice(0, 300), cu };
  }
  check(Number.isSafeInteger(cu) && cu > 0, "Unexpected CU reading");
  const ret = m.returnData();
  const data = Buffer.from(ret.data());
  const returnData = data.length
    ? {
        program: getAddressCodec().decode(ret.programId()),
        hex: data.toString("hex"),
      }
    : null;
  const accounts = s
    .postAccounts()
    .map(snapshot)
    .sort((a, b) =>
      a.address < b.address ? -1 : a.address > b.address ? 1 : 0,
    );
  return { outcome: "success", accounts, returnData, cu };
}

function describe(data, offset) {
  return {
    size: data.length,
    sha256: digest(data),
    hex: data.subarray(offset, offset + 24).toString("hex"),
    ...(data.length === 8 ? { u64le: data.readBigUInt64LE().toString() } : {}),
  };
}
export function changes(a, b) {
  if (a.outcome !== b.outcome)
    return [{ field: "outcome", before: a.outcome, after: b.outcome }];
  if (a.outcome === "rejected")
    return a.code === b.code
      ? []
      : [{ field: "customError", before: a.code, after: b.code }];
  if (a.outcome !== "success") return [];
  const out = [];
  if (JSON.stringify(a.returnData) !== JSON.stringify(b.returnData))
    out.push({
      field: "returnData",
      before: a.returnData,
      after: b.returnData,
    });
  const index = new Map(b.accounts.map((p) => [p.address, p]));
  for (const x of a.accounts) {
    const address = x.address,
      y = index.get(address);
    if (!y) {
      out.push({ address, field: "present", before: true, after: false });
      continue;
    }
    index.delete(address);
    for (const field of ["owner", "lamports", "executable"]) {
      if (x[field] !== y[field])
        out.push({ address, field, before: x[field], after: y[field] });
    }
    if (!x.data.equals(y.data)) {
      let offset = 0;
      while (
        offset < Math.min(x.data.length, y.data.length) &&
        x.data[offset] === y.data[offset]
      )
        offset++;
      out.push({
        address,
        field: "data",
        offset,
        before: describe(x.data, offset),
        after: describe(y.data, offset),
      });
    }
  }
  for (const address of index.keys())
    out.push({ address, field: "present", before: false, after: true });
  return out;
}
function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b),
    n = sorted.length;
  return {
    n,
    mean: values.reduce((a, b) => a + b, 0) / n,
    p50: sorted[Math.ceil(n * 0.5) - 1],
    p95: sorted[Math.ceil(n * 0.95) - 1],
    max: sorted[n - 1],
  };
}
function totals(rows) {
  const before = stats(rows.map((r) => r.before.cu)),
    after = stats(rows.map((r) => r.after.cu));
  return {
    before,
    after,
    meanChangePct: before
      ? +(100 * (after.mean / before.mean - 1)).toFixed(4)
      : null,
  };
}
function outcome({ outcome, cu, code, error }) {
  return { outcome, cu, code, error };
}
const matches = (v, expected) =>
  expected === "success"
    ? v.outcome === "success"
    : v.outcome === "rejected" && v.code === expected;
export function prepareTransaction(fixture, metas, blockhash, c) {
  const tx = pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayer(payer, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash, lastValidBlockHeight: 100n },
        m,
      ),
    (m) =>
      appendTransactionMessageInstructions(
        [{ programAddress: fixture.program, accounts: metas, data: c.data }],
        m,
      ),
    compileTransaction,
  );
  check(
    tx.messageBytes.length + 1 + Object.keys(tx.signatures).length * 64 <=
      1232,
    "Transaction too large for " + c.name,
  );
  return tx;
}

export function compare(before, after, raw, maxIncrease = null, observe = null) {
  check(
    litesvm === "1.6.4" && kit === "8.7.0",
    "Install the pinned simulator dependencies",
  );
  const body = JSON.parse(raw.toString("utf8"));
  const fixture = parseFixture(body);
  const base = vmFor(before, fixture),
    candidate = vmFor(after, fixture);
  const metas = fixture.accounts.map(({ address, role }) => ({
    address,
    role,
  }));
  const blockhash = base.latestBlockhash();
  check(blockhash === candidate.latestBlockhash(), "Inconsistent VM state");
  const rows = [],
    examples = [];
  let first = null;
  for (const [i, c] of fixture.cases.entries()) {
    const tx = prepareTransaction(fixture, metas, blockhash, c);
    const a = simulate(base, tx),
      b = simulate(candidate, tx);
    const delta = changes(a, b);
    const result = delta.length
      ? "different"
      : !matches(a, c.expected) || !matches(b, c.expected)
        ? "inconclusive"
        : a.outcome === "success"
          ? "matched"
          : "expected-rejection";
    const overBudget =
      result === "matched" &&
      maxIncrease !== null &&
      100 * (b.cu - a.cu) > maxIncrease * a.cu;
    const row = {
      name: c.name,
      expected: c.expected,
      result,
      before: outcome(a),
      after: outcome(b),
      overBudget,
    };
    if (observe) observe(i, c, a, b, row);
    rows.push(row);
    if (result === "different" || result === "inconclusive" || overBudget) {
      if (examples.length < 20)
        examples.push({
          ...row,
          changes: delta,
          instructionHex: c.data.toString("hex"),
        });
      const priority =
        result === "different" ? 3 : result === "inconclusive" ? 2 : 1;
      if (!first || priority > first.priority)
        first = { i, priority, changes: delta };
    }
  }
  const matching = rows.filter((r) => r.result === "matched");
  const rejected = rows.filter((r) => r.result === "expected-rejection");
  const differences = rows.filter((r) => r.result === "different").length;
  const inconclusive = rows.filter((r) => r.result === "inconclusive").length;
  const overBudget = rows.filter((r) => r.overBudget).length;
  const status = differences
    ? "different"
    : inconclusive || !matching.length
      ? "inconclusive"
      : overBudget
        ? "over-budget"
        : "sampled-match";
  const artifact = (b) => ({ bytes: b.length, sha256: digest(b) });
  const report = {
    schema: "mycelium.solana.compare/1",
    status,
    scope:
      "Independent LiteSVM simulations. Signature checks disabled. No proof of equivalence.",
    runtime: {
      node: process.version,
      litesvm,
      kit,
      slot: base.getClock().slot.toString(),
      programId: fixture.program,
      blockhash,
    },
    before: artifact(before),
    after: artifact(after),
    fixturesSha256: digest(raw),
    counts: {
      cases: rows.length,
      matched: matching.length,
      expectedRejections: rejected.length,
      differences,
      inconclusive,
      overBudget,
    },
    maxIncreasePct: maxIncrease,
    matchedCU: totals(matching),
    rejectedCU: totals(rejected),
    firstFailure: first ? { ...rows[first.i], changes: first.changes } : null,
    examples,
    rows,
  };
  return {
    report,
    replay: first ? { ...body, cases: [body.cases[first.i]] } : null,
  };
}
