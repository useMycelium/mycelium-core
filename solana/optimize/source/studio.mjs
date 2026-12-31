import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const json = (x) => JSON.stringify(x, null, 2) + "\n";

// Assemble the single-file Studio document from a completed source run.
// The summary and pairs are the same records the local replay wrote, so
// Studio can re-check every row. Provenance is additive and never replaces
// the recorded evidence.
export function studio(out, builds, result) {
  const report = join(out, "report");
  const provenance = {
    schema: builds.schema,
    compiler: builds.compiler,
    fixtures: {
      sha256: builds.fixturesSha256,
      success: builds.success,
      errors: builds.errors,
      oracle: builds.oracle,
    },
    profiles: builds.profiles,
  };
  let summary,
    pairs = [],
    binary = null,
    baseline = null;
  if (result) {
    summary = result;
    pairs = result.builds.map((b) =>
      JSON.parse(readFileSync(join(report, "comparison-" + b.id + ".json"), "utf8")),
    );
    if (result.selected.improved) {
      const selected = join(report, "selected.so");
      if (!existsSync(selected)) throw new Error("Missing selected binary.");
      binary = readFileSync(selected).toString("base64");
    }
  } else {
    // Every profile produced identical bytes. Record the baseline replay and
    // keep the original; there is no candidate to compare.
    baseline = JSON.parse(readFileSync(join(out, "baseline.json"), "utf8"));
    const rust = builds.profiles.find((p) => p.label === "rust.so");
    summary = {
      schema: "mycelium.local-selection/1",
      scope: baseline.scope,
      runtime: baseline.runtime,
      fixturesSha256: builds.fixturesSha256,
      success: builds.success,
      errors: builds.errors,
      base: { label: rust.label, bytes: rust.bytes, sha256: rust.sha256, stats: builds.baseline },
      builds: [],
      selected: { label: rust.label, sha256: rust.sha256, improved: false },
    };
  }
  const doc = { schema: "mycelium.studio/47", summary, pairs, binary, baseline, provenance };
  writeFileSync(join(out, "studio.json"), json(doc), { mode: 0o600, flag: "wx" });
  return doc;
}
