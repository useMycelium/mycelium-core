import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { compiler, profiles } from "./compiler.mjs";
import { compare } from "../../compare.mjs";
import { read, readProgram, digest, check, parseFixture } from "../../fixtures.mjs";
import { run, assess } from "../local/select.mjs";
import { overview } from "./overview.mjs";
import { studio } from "./studio.mjs";

function put(path, data) {
  writeFileSync(path, data, { mode: 0o600, flag: "wx" });
}
const extendedProfiles = [
  ...profiles,
  ["thin", { OPT_LEVEL: "3", CODEGEN_UNITS: "1", LTO: "thin" }],
  ["fat2", { OPT_LEVEL: "2", CODEGEN_UNITS: "1", LTO: "fat" }],
  ["fatS", { OPT_LEVEL: "s", CODEGEN_UNITS: "1", LTO: "fat" }],
];
export function evaluate(out, raw, tool, oracle, extended = false) {
  check(!existsSync(out), "Choose a new output directory.");
  const { cases } = parseFixture(JSON.parse(raw.toString("utf8")));
  const success = cases.filter((c) => c.expected === "success").length;
  check(success > 0 && success < cases.length, "Include successful cases and expected custom errors.");
  const records = [],
    unique = new Map();
  for (const [name, options] of (extended ? extendedProfiles : profiles)) {
    const bytes = tool.build(name, options);
    const sha256 = digest(bytes);
    const label = name + ".so";
    const duplicate = unique.get(sha256)?.label;
    records.push({ label, options, bytes: bytes.length, sha256, duplicate });
    if (!duplicate) unique.set(sha256, { label, bytes });
  }
  tool.unchanged();
  const [original, ...candidates] = unique.values();
  // Validate the baseline even if every profile produced identical bytes.
  const reference = compare(original.bytes, original.bytes, raw, 0, oracle).report;
  const self = assess(reference.rows, cases);
  check(self.decision === "no saving", "Inconsistent baseline replay.");
  mkdirSync(out, { mode: 0o700 });
  const builds = join(out, "builds");
  mkdirSync(builds, { mode: 0o700 });
  const file = (b) => join(builds, b.label);
  for (const b of unique.values()) put(file(b), b.bytes);
  const fixture = join(out, "cases.json");
  put(fixture, raw);
  const report = join(out, "report");
  const result = candidates.length ? run(report, file(original), fixture, candidates.map(file)) : null;
  if (result) {
    check(
      result.fixturesSha256 === digest(raw) &&
        result.base.sha256 === digest(original.bytes) &&
        result.builds.every((b, i) => b.sha256 === digest(candidates[i].bytes)) &&
        JSON.stringify(result.base.stats) === JSON.stringify(self.before),
      "Replay inputs changed.",
    );
  } else {
    put(join(out, "baseline.json"), JSON.stringify(reference, null, 2) + "\n");
  }
  const selected = result?.selected ?? {
    label: original.label,
    sha256: digest(original.bytes),
    improved: false,
  };
  const selectedPath = selected.improved ? join(report, "selected.so") : file(original);
  check(digest(readProgram(selectedPath)) === selected.sha256, "Selected bytes changed.");
  const summary = {
    schema: "mycelium.source-profiles/1",
    compiler: tool.provenance,
    fixturesSha256: digest(raw),
    profiles: records,
    unique: unique.size,
    success,
    errors: cases.length - success,
    baseline: self.before,
    selected,
    selection: result,
    oracle: oracle ? "tiered-fee-v1" : "fixture expectations only",
  };
  put(join(out, "builds.json"), JSON.stringify(summary, null, 2) + "\n");
  put(join(out, "index.html"), overview(summary));
  studio(out, summary, result);
  return summary;
}
export function optimize(out, manifest, fixtures, oracle) {
  const temp = mkdtempSync(join(tmpdir(), "mycelium-compile-"));
  try {
    const tool = compiler(manifest, temp, process.env.MYCELIUM_PLATFORM_TOOLS);
    const s = evaluate(out, read(fixtures), tool, oracle);
    const before = s.baseline.successCU / s.success;
    console.log(
      s.profiles.length,
      "profiles ·",
      s.unique,
      "distinct binaries ·",
      s.success,
      "successes +",
      s.errors,
      "errors",
    );
    console.log("rust.so", before, "mean success CU");
    for (const b of s.selection?.builds ?? [])
      console.log(
        b.label,
        b.after ? b.after.successCU / s.success : "—",
        b.decision,
        b.changed,
        "differences",
        b.increases,
        "increases",
      );
    console.log(s.selected.improved ? "Selected" : "Retain", s.selected.label, s.selected.sha256);
    console.log("Open", resolve(out, "index.html"));
    console.log("Studio → Optimize → My builds → Open results", resolve(out, "studio.json"));
    console.log("Local replay only. Signature checks disabled. Samples cannot establish equivalence.");
    return s;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    check(process.argv.length === 5, "node source.mjs NEW_DIR Cargo.toml CASES.json");
    optimize(...process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
