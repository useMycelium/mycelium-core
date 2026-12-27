import { parseArgs } from "node:util";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { compare } from "./compare.mjs";
import { digest, readProgram, check } from "./fixtures.mjs";

const max = 2n ** 64n - 1n;
const state = {
  address: "3qbR1eZRqXUWroWKKYhbDmR3FfqTHfqSU8zZSxtANzYh",
  owner: "program",
  signer: true,
  writable: true,
  lamports: "2000000",
  dataHex: "0000000000000000",
};
const enc = (o) => Buffer.from(JSON.stringify(o));
const word = (n) => {
  let b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b.toString("hex");
};
const amount = (n, v = 2) => ({
  name: "amount-" + n + (v === 2 ? "" : "-v" + v),
  dataHex: word(n) + v.toString(16).padStart(2, "0"),
  ...(n === 0n || v !== 2 ? { expect: 13 } : {}),
});
// The standalone Crust fixture assigns errors in require-declaration order.
// Guards below test the lower bounds first, then the upper bounds and u64::MAX.
const crustCodes = [6000, 6002, 6004, 6001, 6003, 6005, 6006, 6001];
export function fixtures(profile, n, code) {
  check(
    profile !== "crust-calc" || code === undefined,
    "crust-calc uses a fixed code per guard, omit --code",
  );
  if (code === undefined) code = 2;
  check(
    ["counter-v2", "calc", "crust-calc"].includes(profile) &&
      Number.isInteger(n) &&
      n >= 1 &&
      n <= 10000,
    "Choose counter-v2, calc or crust-calc and 1..10000 samples",
  );
  check(
    Number.isInteger(code) && code >= 0 && code <= 4294967295,
    "Invalid rejection code",
  );
  const counter = profile === "counter-v2";
  const accounts = counter
    ? [
        state,
        {
          ...state,
          address: "11111111111111111111111111111112",
          dataHex: "",
          writable: false,
        },
      ]
    : [{ ...state, dataHex: "ffffffffffffffff" }];
  const common = {
    programId: "7DYCAhqwQSKqqL1h8V1XmY1BTcMWxrASQYKNMy87jeg3",
    accounts,
  };
  const cases = [],
    guards = [];
  if (counter) {
    // A high-value prefix makes reduction independent of the order of small inputs.
    const prefix = [
      max,
      1n,
      2n,
      255n,
      256n,
      65535n,
      65536n,
      2n ** 32n - 1n,
      2n ** 32n,
      2n ** 63n,
    ];
    for (let i = 0; i < n; i++)
      cases.push(amount(prefix[i] ?? (BigInt(i) * 0x9e3779b97f4a7c15n) & max));
    guards.push(amount(0n), amount(1n, 3), {
      name: "short",
      dataHex: word(1),
      expect: 8,
    });
  } else {
    const edge = [
      [1, 1, 1, 0],
      [10000, 10000, 10000, 10000],
      [333, 30, 1, 1],
      [334, 30, 1, 0],
      [1000, 30, 1, 0],
      [1, 10000, 10000, 1],
      [10000, 1, 1, 9999],
      [4095, 4096, 4097, 0],
      [9999, 9999, 1, 10000],
      [1, 2, 3, 4],
    ];
    for (let i = 0; i < n; i++) {
      const r = Buffer.from(digest("20261221/" + i), "hex");
      const v = edge[i] ?? [
        1 + (r.readUInt32LE(0) % 10000),
        1 + (r.readUInt32LE(4) % 10000),
        1 + (r.readUInt32LE(8) % 10000),
        r.readUInt32LE(12) % 10001,
      ];
      cases.push({ name: "calc-" + i, u64le: v.map(String) });
    }
    for (const v of [
      [0, 1, 1, 0],
      [1, 0, 1, 0],
      [1, 1, 0, 0],
      [10001, 1, 1, 0],
      [1, 10001, 1, 0],
      [1, 1, 10001, 0],
      [1, 1, 1, 10001],
      [max, 1, 1, 0],
    ])
      guards.push({
        name: "guard-" + guards.length,
        u64le: v.map(String),
        expect: profile === "crust-calc" ? crustCodes[guards.length] : code,
      });
  }
  return [
    { ...common, cases },
    { ...common, cases: guards },
  ];
}
function signature(f) {
  return JSON.stringify([
    f.before.outcome,
    f.before.code,
    f.after.outcome,
    f.after.code,
    f.changes.map((c) => [c.address, c.field]),
  ]);
}
function shrink(before, after, replay, first) {
  const c = replay.cases[0],
    counter = !!c.dataHex;
  if (c.expect !== undefined) return null;
  let nums = counter
    ? [Buffer.from(c.dataHex, "hex").readBigUInt64LE()]
    : c.u64le.map(BigInt);
  let attempts = 0,
    best = replay,
    detail = first;
  for (let k = 0; k < nums.length; k++) {
    const min = k === 3 ? 0n : 1n;
    for (const test of [
      min,
      min + 1n,
      ...Array.from({ length: 64 }, (_, i) => nums[k] >> (63n - BigInt(i))),
    ]) {
      if (test < min || test >= nums[k] || attempts >= 80) continue;
      const v = nums.slice();
      v[k] = test;
      const next = {
        ...replay,
        cases: [
          counter ? amount(test) : { name: "reduced", u64le: v.map(String) },
        ],
      };
      attempts++;
      const f = compare(before, after, enc(next)).report.firstFailure;
      if (f?.result === "different" && signature(f) === signature(first)) {
        best = next;
        detail = f;
        nums = v;
        break;
      }
    }
  }
  return { attempts, inputs: nums.map(String), detail, fixture: best };
}
export function diff(
  before,
  after,
  { profile = "counter-v2", samples = 10000, budget = null, code } = {},
) {
  check(
    budget === null ||
      (Number.isFinite(budget) && budget >= 0 && budget <= 1000),
    "CU budget must be 0..1000 percent",
  );
  const suites = fixtures(profile, samples, code);
  const [a, g] = suites.map((body) =>
    compare(before, after, enc(body), budget),
  );
  const counts = Object.fromEntries(
    Object.keys(a.report.counts).map((k) => [
      k,
      a.report.counts[k] + g.report.counts[k],
    ]),
  );
  const errors = [a, g]
    .flatMap((x) => x.report.rows)
    .filter((x) =>
      [x.before, x.after].some((y) => y.outcome === "runtime-error"),
    );
  const status = errors.length
    ? "runtime-error"
    : counts.differences
      ? "different"
      : counts.inconclusive || !counts.matched
        ? "inconclusive"
        : counts.overBudget
          ? "over-budget"
          : "sampled-match";
  const issue = errors[0]?.name;
  const best = issue
    ? [a, g].find((x) => x.report.rows.some((y) => y.name === issue))
    : ([a, g].find((x) => x.report.status === "different") ??
      [a, g].find((x) => x.report.firstFailure));
  const first = issue ? errors[0] : (best?.report.firstFailure ?? null);
  const reduced =
    !issue && first?.result === "different"
      ? shrink(before, after, best.replay, first)
      : null;
  const suite = best === a ? suites[0] : suites[1];
  const replay = issue
    ? { ...suite, cases: suite.cases.filter((c) => c.name === issue) }
    : (reduced?.fixture ?? best?.replay ?? null);
  const { runtime, scope, before: left, after: right, matchedCU } = a.report;
  return {
    schema: "mycelium.behavior/1",
    status,
    profile,
    samples,
    budget,
    code: profile === "calc" ? (code ?? 2) : null,
    ...(profile === "crust-calc" ? { guardCodes: [...crustCodes] } : {}),
    scope,
    runtime,
    before: left,
    after: right,
    counts,
    runtimeErrors: errors.length,
    matchedCU,
    first,
    reduced,
    replay,
    suites: [a, g].map(({ report: r }) => ({
      sha256: r.fixturesSha256,
      counts: r.counts,
      examples: r.examples,
      rejectedCU: r.rejectedCU,
    })),
  };
}
export function html(report) {
  const safe = JSON.stringify(report, null, 2)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return (
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mycelium · Behavior</title><style>body{background:#101010;color:#eee;font:16px/1.55 system-ui;margin:6vw;max-width:980px}h1{color:#ff7836}pre{background:#181818;padding:18px;white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Mycelium / Behavior diff</h1><p>Independent LiteSVM simulations with signature checks off. Matching samples do not prove equivalence. CU budget applies to each matched success.</p><pre>' +
    safe +
    "</pre>"
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { values: v } = parseArgs({
    options: Object.fromEntries(
      ["before", "after", "out", "samples", "budget", "profile", "code"].map(
        (k) => [k, { type: "string" }],
      ),
    ),
  });
  check(
    v.before && v.after && v.out,
    "Supply --before FILE --after FILE --out NEW_DIRECTORY",
  );
  const r = diff(readProgram(v.before), readProgram(v.after), {
    profile: v.profile,
    samples: Number(v.samples ?? 10000),
    budget: v.budget === undefined ? null : Number(v.budget),
    code: v.code === undefined ? undefined : Number(v.code),
  });
  mkdirSync(v.out);
  const save = (name, data) =>
    writeFileSync(join(v.out, name), data, { flag: "wx" });
  save("report.json", JSON.stringify(r, null, 2) + "\n");
  save("report.html", html(r));
  if (r.replay) save("replay.json", JSON.stringify(r.replay, null, 2) + "\n");
  console.log(r.status, r.counts, r.reduced?.inputs ?? r.first?.name ?? "");
  if (r.status !== "sampled-match") process.exitCode = 1;
}
