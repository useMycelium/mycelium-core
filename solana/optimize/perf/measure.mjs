import { cpus, arch, platform } from "node:os";
import {
  compare,
  decodeSimulation,
  prepareTransaction,
  vmFor,
} from "../../compare.mjs";
import { parseFixture, check, digest } from "../../fixtures.mjs";
import { assess } from "../local/select.mjs";

const quantile = (sorted, q) => sorted[Math.ceil(q * sorted.length) - 1];
const median = (values) => {
  const a = [...values].sort((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
};
export function summarize(samples) {
  check(
    samples.length && samples.every((x) => Number.isFinite(x) && x > 0),
    "Invalid or missing samples",
  );
  const a = [...samples].sort((x, y) => x - y);
  return {
    n: a.length,
    p50: quantile(a, 0.5),
    p95: quantile(a, 0.95),
    max: a.at(-1),
    mean: a.reduce((x, y) => x + y, 0) / a.length,
  };
}
function timing(rounds) {
  const perRound = rounds.map(summarize);
  return {
    perRound,
    p50: median(perRound.map((x) => x.p50)),
    p95: median(perRound.map((x) => x.p95)),
  };
}
export function selectGoals(rows, successes) {
  const base = rows[0];
  check(
    base && base.valid && base.label === "rust.so",
    "Missing Rust reference",
  );
  const safe = rows.filter((r) => r.valid);
  const by = (list, score) =>
    list.reduce((a, b) => (score(b) < score(a) ? b : a), base).label;
  const speed = safe.filter((r) => {
    if (r === base) return true;
    const a = base.time.success,
      b = r.time.success;
    const n = a.perRound.length;
    check(n === b.perRound.length, "Incomplete timing rounds");
    // A practical screening rule, not a statistical significance claim.
    return (
      successes >= 200 &&
      n >= 9 &&
      b.p95 <= 0.95 * a.p95 &&
      b.p50 <= a.p50 &&
      b.perRound.filter((x, i) => x.p95 < a.perRound[i].p95).length >=
        Math.ceil(n * 0.8)
    );
  });
  const compute =
    safe
      .filter((r) => r.success.mean < base.success.mean)
      .sort(
        (a, b) =>
          a.success.mean - b.success.mean ||
          a.success.max - b.success.max ||
          a.bytes - b.bytes ||
          a.sha256.localeCompare(b.sha256),
      )[0] ?? base;
  return {
    compute: compute.label,
    speed: by(speed, (r) => r.time.success.p95),
    size: by(safe, (r) => r.bytes),
  };
}
function shuffle(arr, seed) {
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
export function measure(builds, raw, rounds = 11, oracle) {
  check(
    Number.isInteger(rounds) && rounds >= 1 && rounds <= 31,
    "Use 1 to 31 rounds",
  );
  check(
    builds.length >= 1 && builds.length <= 9 && builds[0].label === "rust.so",
    "Use Rust first",
  );
  check(
    new Set(builds.map((b) => digest(b.data))).size === builds.length,
    "Duplicate binary",
  );
  check(
    new Set(builds.map((b) => b.label)).size === builds.length,
    "Duplicate label",
  );
  const fixture = parseFixture(JSON.parse(raw.toString("utf8")));
  const cases = fixture.cases;
  const good = cases.filter((c) => c.expected === "success").length;
  check(
    good > 0 && good < cases.length,
    "Need successes and expected custom errors",
  );
  const distinctGood = new Set(
    cases
      .filter((c) => c.expected === "success")
      .map((c) => c.data.toString("hex")),
  ).size;
  const fail = cases.length - good;
  const rust = builds[0].data;
  let runtime, baseline;
  const systems = builds.map(({ label, data, options }) => {
    const { report } = compare(rust, data, raw, 0, oracle);
    const a = assess(report.rows, cases);
    const sig = JSON.stringify(report.rows.map((r) => r.before));
    baseline ??= sig;
    runtime ??= report.runtime;
    check(
      sig === baseline &&
        JSON.stringify(runtime) === JSON.stringify(report.runtime),
      "Reference changed",
    );
    const vm = vmFor(data, fixture);
    check(vm.latestBlockhash() === runtime.blockhash, "Clock mismatch");
    const row = {
      label,
      bytes: data.length,
      sha256: digest(data),
      options,
      valid: !a.changed && !a.increases,
      changed: a.changed,
      increases: a.increases,
      witness: a.witness >= 0 ? report.rows[a.witness] : null,
    };
    return { row, vm, expected: report.rows, ok: [], bad: [], warm: [] };
  });
  const metas = fixture.accounts.map(({ address, role }) => ({
    address,
    role,
  }));
  const txs = cases.map((c) =>
    prepareTransaction(fixture, metas, runtime.blockhash, c),
  );
  const order = cases.map((_, i) => i);
  const seen = order.filter((i) => cases[i].expected !== "success");
  const successes = order.filter((i) => cases[i].expected === "success");
  // Repeat rare paths for timing only. Do not inflate functional coverage.
  for (const indices of [seen, successes])
    for (let j = indices.length; j < 64; j++)
      order.push(indices[j % indices.length]);
  const samples = [];
  for (let r = -1; r < rounds; r++) {
    const indices = shuffle([...order], 0x47abcd + r);
    const buildsOrder = shuffle([...systems.keys()], 0x827f21 + r);
    for (const sys of systems)
      if (r >= 0) {
        sys.ok.push([]);
        sys.bad.push([]);
      }
    for (const [pos, i] of indices.entries()) {
      const success = cases[i].expected === "success";
      const results = [];
      for (let k = 0; k < systems.length; k++) {
        const id = buildsOrder[(k + pos) % systems.length];
        const { vm } = systems[id];
        const tx = txs[i];
        const start = process.hrtime.bigint();
        const result = vm.simulateTransaction(tx);
        const ns = Number(process.hrtime.bigint() - start);
        results.push({ id, result, ns, k });
      }
      // Decode outside all timers and compare every call with its own warm run.
      for (const { id, result, ns, k } of results) {
        const sys = systems[id],
          got = decodeSimulation(result),
          want = sys.expected[i].after;
        check(
          got.outcome === want.outcome &&
            got.code === want.code &&
            got.cu === want.cu &&
            got.outcome !== "runtime-error",
          "Unstable or failed simulation at " + cases[i].name,
        );
        // Store only fingerprints, never a copy of every account for every warmup.
        const fingerprint = digest(
          JSON.stringify(got, (_, v) =>
            typeof v === "bigint" ? String(v) : v,
          ),
        );
        if (r < 0) sys.warm[i] = fingerprint;
        else {
          check(
            sys.warm[i] === fingerprint,
            "State or return data changed on repeat",
          );
          (success ? sys.ok : sys.bad)[r].push(ns / 1000);
          samples.push([r + 1, i, id, k, ns]);
        }
      }
    }
  }
  const rows = systems.map(({ row, expected, ok, bad }) => {
    const metrics = (success) =>
      expected
        .filter((x) => (x.expected === "success") === success)
        .map((x) => x.after.cu);
    return {
      ...row,
      success: summarize(metrics(true)),
      reject: summarize(metrics(false)),
      time: { success: timing(ok), reject: timing(bad) },
    };
  });
  return {
    schema: "mycelium.performance/1",
    runtime,
    host: { os: platform(), arch: arch(), cpu: cpus()[0]?.model ?? "unknown" },
    fixturesSha256: digest(raw),
    good,
    distinctGood,
    fail,
    rounds,
    rows,
    goals: selectGoals(rows, distinctGood),
    samples,
  };
}
