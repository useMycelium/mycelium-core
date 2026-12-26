import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { diff } from "./behavior.mjs";
import { compare } from "./compare.mjs";
const git = (...args) => execFileSync("git", args, { maxBuffer: 4194304 });
const valid = (p) =>
  typeof p === "string" &&
  /^[\w.-]+(?:\/[\w.-]+)*$/.test(p) &&
  !p.split("/").some((part) => part === "." || part === "..");
function blob(rev, path, limit) {
  assert.ok(valid(path), "Invalid policy path");
  const info = git("ls-tree", rev, "--", path)
    .toString()
    .trimEnd()
    .split(/\s+/);
  assert.ok(
    ["100644", "100755"].includes(info[0]) &&
      info[1] === "blob" &&
      info[3] === path,
    "Missing file or unsupported mode: " + path,
  );
  const size = Number(git("cat-file", "-s", info[2]).toString());
  assert.ok(size > 0 && size <= limit, "File outside size limit: " + path);
  return git("cat-file", "blob", info[2]);
}
function compiled(rev, path) {
  const b = blob(rev, path, 524288);
  assert.ok(
    b.length >= 64 &&
      b.subarray(0, 6).toString("hex") === "7f454c460201" &&
      [247, 263].includes(b.readUInt16LE(18)),
    "Invalid sBPF ELF",
  );
  return b;
}
export function checkRevisions(base, head, out) {
  for (const sha of [base, head]) assert.match(sha, /^[0-9a-f]{40}$/);
  const policy = JSON.parse(blob(base, "solana/behavior-policy.json", 65536));
  assert.ok(
    Number.isInteger(policy.samples) &&
      policy.samples >= 10 &&
      policy.samples <= 10000,
  );
  assert.ok(
    Array.isArray(policy.programs) &&
      policy.programs.length > 0 &&
      policy.programs.length <= 20,
  );
  mkdirSync(out);
  const save = (name, data) =>
    writeFileSync(join(out, name), JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
    });
  const ids = new Set(),
    managed = new Set(),
    results = [];
  for (const p of policy.programs) {
    assert.ok(
      /^[a-z][a-z0-9_-]{0,40}$/.test(p.id) &&
        !ids.has(p.id) &&
        valid(p.binary) &&
        !managed.has(p.binary),
    );
    ids.add(p.id);
    managed.add(p.binary);
    assert.ok(Number.isFinite(p.budget) && p.budget >= 0 && p.budget <= 1000);
    try {
      const left = compiled(base, p.binary),
        right = compiled(head, p.binary);
      const stale =
        (p.sources ?? []).some(
          (path) =>
            !blob(base, path, 1048576).equals(blob(head, path, 1048576)),
        ) && left.equals(right);
      let report;
      if (p.profile === "custom") {
        const result = compare(
          left,
          right,
          blob(base, p.fixture, 1048576),
          p.budget,
        );
        report = { ...result.report, replay: result.replay };
      } else {
        assert.ok(p.profile === "counter-v2" || p.profile === "calc");
        report = diff(left, right, {
          profile: p.profile,
          budget: p.budget,
          code: p.code,
          samples: policy.samples,
        });
      }
      const first =
        report.reduced?.detail ?? report.first ?? report.firstFailure;
      const row = {
        id: p.id,
        status: stale ? "source-only" : report.status,
        changed: !left.equals(right),
        ...report.counts,
        meanBefore: report.matchedCU.before?.mean,
        meanAfter: report.matchedCU.after?.mean,
        witness: first?.name,
        inputs: report.reduced?.inputs,
      };
      results.push(row);
      save(p.id + ".report.json", report);
      if (report.replay) save(p.id + ".case.json", report.replay);
    } catch (error) {
      console.error(p.id, String(error).slice(0, 240));
      results.push({ id: p.id, status: "error" });
    }
  }
  const untracked = git(
    "diff",
    "--name-only",
    "-z",
    "--no-renames",
    base,
    head,
    "--",
  )
    .toString()
    .split("\0")
    .filter((path) => /\.(so|elf)$/i.test(path) && !managed.has(path));
  const ok =
    results.every((r) => r.status === "sampled-match") && !untracked.length;
  const summary =
    [
      "### Solana behavior · " + (ok ? "sampled matches" : "review required"),
      base + " → " + head,
      "",
      "Program | Bytes | Status | Cases | Differences | Over cap | Matched mean CU | Witness",
      "---|---|---|---:|---:|---:|---:|---",
      ...results.map((r) =>
        [
          r.id,
          r.changed == null ? "—" : r.changed ? "changed" : "same",
          r.status,
          r.cases ?? "—",
          r.differences ?? "—",
          r.overBudget ?? "—",
          r.meanBefore == null
            ? "—"
            : r.meanBefore.toFixed(2) + " → " + r.meanAfter.toFixed(2),
          r.inputs?.join(", ") ?? r.witness ?? "—",
        ].join(" | "),
      ),
      "",
      untracked.length
        ? untracked.length +
          " changed ELF path(s) lack base policy. See the JSON summary."
        : "",
      "Independent LiteSVM simulations. Signature checks disabled. Matches only cover sampled inputs.",
    ].join("\n") + "\n";
  save("summary.json", { base, head, ok, results, untracked });
  writeFileSync(join(out, "summary.md"), summary);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  return { ok, results, untracked };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const [base, head, out] = process.argv.slice(2);
  if (!checkRevisions(base, head, out).ok) process.exitCode = 1;
}
