import { execFileSync } from "node:child_process";
import { fixtures } from "./behavior.mjs";
import { validatePolicy, policyPath } from "./behavior-policy.mjs";
import { blob, compiled } from "./behavior-ci.mjs";
import { shadow } from "./shadow-engine.mjs";
import { readProgram, read, check } from "./fixtures.mjs";
import { referenceProgram } from "./reference.mjs";
import { crustProgram } from "./crust.mjs";
import { appendFileSync, writeFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
const enc = (x) => Buffer.from(JSON.stringify(x));
const pos = (s) => {
  const n = Number(s);
  check(
    Number.isInteger(n) && n > 0 && n <= 10000,
    "Use 1..10000 samples per program",
  );
  return n;
};
const hexId = /^[a-f0-9]{40}$/;
const crustFile = "examples/crust/fee_floor.so.b64";
function crustAt(ref) {
  const data = blob(ref, crustFile, 750000).toString().trim();
  const decoded = Buffer.from(data, "base64");
  check(
    decoded.toString("base64") === data &&
      decoded.length >= 64 &&
      decoded.length <= 524288 &&
      decoded.subarray(0, 6).toString("hex") === "7f454c460201" &&
      [247, 263].includes(decoded.readUInt16LE(18)),
    "Invalid Crust fixture",
  );
  return decoded;
}
function revisionTasks(base, head) {
  check(hexId.test(base) && hexId.test(head), "Pass full lowercase commit IDs");
  const policy = validatePolicy(JSON.parse(blob(base, policyPath, 65536)));
  const tasks = policy.programs.map((p) => ({
    ...p,
    load: () => [compiled(base, p.binary), compiled(head, p.binary)],
    suites: () =>
      p.profile === "custom"
        ? [blob(base, p.fixture, 1048576)]
        : fixtures(p.profile, policy.samples, p.code).map(enc),
  }));
  // Only supplement this release's original policy. Never replace an existing selector.
  if (
    !policy.programs.some((p) => p.id === "crust" || p.binary === crustFile) &&
    execFileSync("git", ["ls-tree", base, "--", crustFile]).length > 0
  ) {
    tasks.push({
      id: "crust",
      profile: "crust-calc",
      budget: 5,
      shadowOnly: true,
      load: () => [crustAt(base), crustAt(head)],
      suites: () => fixtures("crust-calc", policy.samples).map(enc),
    });
  }
  return tasks;
}
function demoTasks(n) {
  const ref = referenceProgram,
    cr = crustProgram;
  return [
    ["counter", "counter-v2", ref("counter"), ref("threshold")],
    ["rootbit", "calc", ref("floor-root"), ref("floor-root"), 13],
    ["rattlec", "calc", ref("floor-rt"), ref("floor-rt"), 2],
    ["rust", "calc", ref("floor-rs"), ref("floor-rs"), 2],
    ["crust", "crust-calc", cr("fee_floor"), cr("fee_floor")],
    ["crust-rounding", "crust-calc", cr("fee_floor"), cr("fee_ceil")],
  ].map(([id, profile, a, b, code]) => ({
    id,
    profile,
    budget: 5,
    load: () => [a, b],
    suites: () => fixtures(profile, n, code).map(enc),
  }));
}
const sum = (rows, key) => rows.reduce((a, b) => a + b[key], 0);
export async function runTasks(tasks, info, run = shadow) {
  const programs = [];
  check(tasks.length > 0, "No shadow tasks");
  for (const task of tasks) {
    const { id, profile, budget } = task;
    try {
      const [a, b] = task.load();
      const suites = [];
      for (const raw of task.suites())
        suites.push(await run(a, b, raw, budget));
      check(suites.length > 0, "No cases");
      const counts = Object.fromEntries(
        Object.keys(suites[0].counts).map((k) => [
          k,
          sum(
            suites.map((s) => s.counts),
            k,
          ),
        ]),
      );
      const behavior = counts.differences
        ? "different"
        : counts.inconclusive || !counts.matched
          ? "inconclusive"
          : counts.overBudget
            ? "over-budget"
            : "sampled-match";
      const parity = suites.every((r) => r.parity);
      programs.push({
        id,
        profile,
        budget,
        shadowOnly: !!task.shadowOnly,
        parity,
        behavior,
        counts,
        suites,
      });
      console.log(
        id,
        parity ? "engines agree" : "DISAGREEMENT",
        behavior,
        counts.cases,
        "pairs",
        counts.differences,
        "differences",
        counts.overBudget,
        "over cap",
      );
    } catch (e) {
      programs.push({
        id,
        profile,
        parity: false,
        behavior: "unavailable",
        error: String(e).slice(0, 350),
      });
      console.error(id, "shadow unavailable", String(e).slice(0, 350));
    }
  }
  const all = programs.flatMap((p) => p.suites ?? []);
  return {
    schema: "mycelium.shadow/1",
    ...info,
    scope:
      "Shared fixture parsing and LiteSVM. Independent JS and Rust execution paths. Signatures disabled. Diagnostic only.",
    parity: programs.every((p) => p.parity),
    cases: sum(
      all.map((s) => s.counts),
      "cases",
    ),
    jsMs: sum(all, "jsMs"),
    nativeMs: sum(all, "nativeMs"),
    wallMs: sum(all, "wallMs"),
    programs,
  };
}
function summary(result) {
  const lines = [
    "### Rust shadow · " +
      (result.parity ? "engines agree" : "investigate parity"),
    "",
    "This checks engine agreement. A behavior change still requires review.",
    "",
    "Program | Agreement | JS behavior | Pairs | Differences | Over cap",
    "---|---|---|---:|---:|---:",
  ];
  for (const p of result.programs)
    lines.push(
      [
        p.id,
        p.parity ? "yes" : "no",
        p.behavior,
        p.counts?.cases ?? "—",
        p.counts?.differences ?? "—",
        p.counts?.overBudget ?? "—",
      ].join(" | "),
    );
  return lines.join("\n") + "\n";
}
async function main() {
  const {
    positionals: [mode, ...args],
    values: v,
  } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      samples: { type: "string" },
      budget: { type: "string" },
    },
  });
  let tasks,
    info = { mode };
  if (mode === "demo" && args.length === 0 && !v.budget) {
    info.samples = pos(v.samples ?? 10000);
    tasks = demoTasks(info.samples);
  } else if (
    mode === "revisions" &&
    args.length === 2 &&
    !v.samples &&
    !v.budget
  ) {
    [info.base, info.head] = args;
    tasks = revisionTasks(...args);
  } else if (mode === "pair" && args.length === 3 && !v.samples) {
    tasks = [
      {
        id: "pair",
        profile: "custom",
        budget: v.budget === undefined ? null : Number(v.budget),
        load: () => args.slice(0, 2).map((p) => readProgram(p)),
        suites: () => [read(args[2])],
      },
    ];
  } else
    throw new Error(
      "Use demo [--samples N], pair A.so B.so fixture.json [--budget PCT], or revisions BASE HEAD. Optional --out FILE",
    );
  const result = await runTasks(tasks, info);
  if (v.out)
    writeFileSync(v.out, JSON.stringify(result, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(result));
  console.log(
    result.parity ? "PARITY" : "INCOMPLETE OR DIFFERENT",
    result.cases,
    "pairs · JS",
    Math.round(result.jsMs),
    "ms · native",
    Math.round(result.nativeMs),
    "ms · parallel wall",
    Math.round(result.wallMs),
    "ms",
  );
  if (!result.parity) process.exitCode = 2;
  else if (mode === "demo" && info.samples >= 4) {
    check(result.cases === 6 * info.samples + 43, "Incomplete demo suite");
    if (info.samples === 10000)
      check(
        result.programs[5].counts.differences === 9981 &&
          result.programs.every(
            (p) => !p.counts.inconclusive && !p.counts.overBudget,
          ),
        "Full demo counts changed",
      );
    const first = result.programs[0].suites[0].first;
    check(
      first?.name === "amount-1" &&
        first.before.outcome === "success" &&
        first.after.code === 13 &&
        result.programs[0].counts.differences === 1,
      "Counter regression missing",
    );
    check(
      result.programs[5].counts.differences > 0 &&
        result.programs
          .slice(1, 5)
          .every((p) => p.behavior === "sampled-match"),
      "Demo behavior unexpected",
    );
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 2;
  });
