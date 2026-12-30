import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtures } from "../../behavior.mjs";
import { baseline, workloads } from "../batch/rewrite.mjs";
import { run } from "./select.mjs";

export function inputs(n) {
  const [sample, guard] = fixtures("calc", n);
  sample.cases.push(...guard.cases);
  for (const length of [0, 1, 8, 24, 31, 33]) {
    sample.cases.push({ name: "length-" + length, dataHex: "00".repeat(length), expect: 1 });
  }
  return sample;
}
export function demo(dir, n = 1000) {
  mkdirSync(dir, { mode: 0o700 });
  const input = join(dir, "cases.json");
  writeFileSync(input, JSON.stringify(inputs(n), null, 2), { mode: 0o600, flag: "wx" });
  for (const name of ["floor", "ceil"]) {
    const path = fileURLToPath(
      new URL("../../../examples/behavior/" + name + "-rs.so", import.meta.url),
    );
    const bytes = readFileSync(path);
    assert(!workloads.some((w) => baseline(w).equals(bytes)));
    const folder = join(dir, name);
    const r = run(folder, path, input, [], true);
    assert.equal(r.success, n);
    assert.equal(r.errors, 14);
    assert.equal(r.selected.label, "combined.so");
    assert.equal(r.builds.length, 3);
    assert(r.builds.every((b) => b.changed === 0 && b.increases === 0));
    const winner = r.builds.find((b) => b.sha256 === r.selected.sha256);
    const before = r.base.stats.successCU / n,
      after = winner.after.successCU / n;
    assert.equal(before, name === "floor" ? 46 : 47);
    assert.equal(after, before - 3);
    console.log(
      name +
        " · " +
        before +
        " → " +
        after +
        " mean CU · " +
        (100 * (1 - after / before)).toFixed(2) +
        "% lower · " +
        n +
        " successes + 14 expected errors per candidate",
    );
    console.log("Report", join(folder, "index.html"));
  }
  console.log("Local LiteSVM only. Signature checks disabled. Samples do not establish equivalence.");
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  demo(process.argv[2]);
