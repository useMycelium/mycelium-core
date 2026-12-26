import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { diff } from "./behavior.mjs";
import { compare } from "./compare.mjs";
import { digest, readProgram } from "./fixtures.mjs";

const folder = fileURLToPath(new URL("../examples/behavior/", import.meta.url));
const load = (name) => readProgram(join(folder, name + ".so"));
const before = load("counter"),
  after = load("threshold");
const source = (name) => readFileSync(join(folder, name + ".root"), "utf8");
assert.equal(
  source("counter").replace("amount > 0", "amount > 1"),
  source("threshold"),
);
assert.equal(
  digest(before),
  "78da3bcb12dcb83dcafe5cd9ffbbfbfb6f802cc3a87779a65049911c447aef8f",
);
assert.equal(
  digest(after),
  "440995aa6503b1bbdb8245f2ceb252c094858c719b38ede842cb1acc1d1e3066",
);
const fixture = readFileSync(join(folder, "amount-1.json"));
const { report: single } = compare(before, after, fixture, 5);
const w = single.firstFailure;
assert.equal(single.status, "different");
assert.deepEqual(
  [
    w.name,
    w.before.outcome,
    w.before.cu,
    w.after.outcome,
    w.after.code,
    w.after.cu,
  ],
  ["amount-1", "success", 50, "rejected", 13, 45],
);
assert.equal(single.counts.cases, 1);
const lines = [
  "### Mycelium · Rootbit counter example",
  "",
  "This controlled change raises the minimum accepted amount from 1 to 2. Both sBPF binaries are 664 bytes.",
  "",
  "Input | Before | After",
  "---|---|---",
  "Amount 1, version 2 | Accepted · 50 CU | Rejected · code 13 · 45 CU",
  "",
  "The second call stops early. Its lower cost cannot be counted as a saving.",
];
const [mode, dest] = process.argv.slice(2);
assert.ok(
  !mode || mode === "--full",
  "Use --full [new-output-folder] to run the complete example.",
);
if (mode) {
  const report = diff(before, after, {
    profile: "counter-v2",
    samples: 10000,
    budget: 5,
  });
  assert.deepEqual(report.counts, {
    cases: 10003,
    matched: 9999,
    expectedRejections: 3,
    differences: 1,
    inconclusive: 0,
    overBudget: 0,
  });
  assert.deepEqual(report.replay, JSON.parse(fixture));
  assert.deepEqual(report.first, w);
  lines.push(
    "",
    "10,003 cases · 9,999 matched successes · 3 expected rejections · 1 difference.",
    "",
    "Both versions averaged 50 CU on matched successes.",
  );
  if (dest) {
    mkdirSync(dest);
    writeFileSync(
      join(dest, "report.json"),
      JSON.stringify(report, null, 2) + "\n",
      { flag: "wx" },
    );
    writeFileSync(join(dest, "amount-1.json"), fixture, { flag: "wx" });
  }
}
lines.push(
  "",
  "LiteSVM simulations with signature checks disabled. This example is independent of the PR comparison.",
);
if (/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? ""))
  lines.push(
    "",
    "[Source and replay fixture](https://github.com/useMycelium/mycelium-core/tree/" +
      process.env.GITHUB_SHA +
      "/examples/behavior)",
  );
const summary = lines.join("\n") + "\n";
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
