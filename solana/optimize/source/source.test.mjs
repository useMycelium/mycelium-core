import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluate } from "./source.mjs";
import { demo, example, oracle } from "./demo.mjs";
import { baseline } from "../batch/rewrite.mjs";
import { digest } from "../../fixtures.mjs";

const root = mkdtempSync(join(tmpdir(), "myc-43-"));
test.after(() => rmSync(root, { recursive: true, force: true }));
const dir = (n) => join(root, n);
const input = Buffer.from(JSON.stringify(example(32)));
function mock(build) {
  return { provenance: { package: "<test>" }, unchanged() {}, build };
}
test("a single distinct build validates the baseline and creates no candidate", () => {
  const folder = dir("equal");
  const r = evaluate(
    folder,
    input,
    mock(() => baseline("sum")),
  );
  assert.equal(r.unique, 1);
  assert(!r.selected.improved);
  assert(existsSync(join(folder, "baseline.json")));
  assert(!existsSync(join(folder, "report")));
  const html = readFileSync(join(folder, "index.html"), "utf8");
  assert(!html.includes("<test>"));
  assert(html.includes("&lt;test&gt;"));
  assert.throws(
    () =>
      evaluate(
        folder,
        input,
        mock(() => baseline("sum")),
      ),
    /new output/,
  );
});
test("different programs are disqualified even if they cost less", () => {
  const r = evaluate(
    dir("mismatch"),
    input,
    mock((n) => baseline(n === "rust" ? "amm_out" : "sum")),
  );
  assert.equal(r.unique, 2);
  assert.equal(r.selection.builds[0].decision, "behavior mismatch");
  assert(!existsSync(dir("mismatch/report/selected.so")));
});
test("a changing crate, failed compile or invalid coverage stops the run", () => {
  const t = mock(() => baseline("sum"));
  t.unchanged = () => {
    throw Error("changed");
  };
  assert.throws(() => evaluate(dir("invalid"), input, t), /changed/);
  assert.throws(
    () =>
      evaluate(
        dir("invalid"),
        input,
        mock(() => {
          throw Error("build failed");
        }),
      ),
    /build failed/,
  );
  const cases = example(12);
  cases.cases = cases.cases.slice(0, 12);
  assert.throws(
    () => evaluate(dir("invalid"), Buffer.from(JSON.stringify(cases)), t),
    /expected custom errors/,
  );
  assert(!existsSync(dir("invalid")));
});
test("the independent fee oracle rejects a wrong Rust implementation", () => {
  assert.throws(
    () =>
      evaluate(
        dir("oracle"),
        input,
        mock(() => baseline("sum")),
        oracle,
      ),
    /Incorrect fee/,
  );
  assert(!existsSync(dir("oracle")));
});
test("a single-file Studio export records provenance and rejection reasons", () => {
  const folder = dir("studio");
  const r = evaluate(
    folder,
    input,
    mock((n) => baseline(n === "rust" ? "amm_out" : "sum")),
  );
  const doc = JSON.parse(readFileSync(join(folder, "studio.json"), "utf8"));
  assert.equal(doc.schema, "mycelium.studio/47");
  assert.equal(doc.summary.schema, "mycelium.local-selection/1");
  assert.equal(doc.pairs.length, r.selection.builds.length);
  assert.equal(doc.binary, null);
  assert.equal(doc.provenance.compiler.package, "<test>");
  assert.equal(doc.provenance.fixtures.sha256, r.fixturesSha256);
  assert.equal(doc.provenance.profiles.length, 6);
  const rejected = doc.summary.builds[0];
  assert.equal(rejected.decision, "behavior mismatch");
  assert.match(rejected.reason, /mismatch/);
});
test("identical builds export a baseline-only Studio document", () => {
  const folder = dir("identical");
  const r = evaluate(
    folder,
    input,
    mock(() => baseline("sum")),
  );
  const doc = JSON.parse(readFileSync(join(folder, "studio.json"), "utf8"));
  assert.equal(doc.schema, "mycelium.studio/47");
  assert.equal(doc.summary.builds.length, 0);
  assert.equal(doc.summary.selected.improved, false);
  assert.equal(doc.summary.base.sha256, r.selected.sha256);
  assert.equal(doc.pairs.length, 0);
  assert.equal(doc.binary, null);
  assert.equal(doc.baseline.status, "sampled-match");
});
// Bun 1.3.5 runs node:test callbacks even with { skip: true }.
// Select the registration function explicitly for the general Core suite.
const testWithCompiler = process.env.MYCELIUM_PLATFORM_TOOLS ? test : test.skip;
testWithCompiler(
  "real Rust build profiles preserve custom errors and reject costlier errors",
  () => {
    const result = demo(dir("real"), 40);
    assert.equal(result.selected.label, "level1.so");
    assert.equal(result.unique, 4);
    const winner = result.selection.builds.find((b) => b.label === result.selected.label);
    assert.equal(winner.increases, 0);
    assert.equal(winner.after.rejectCU, result.baseline.rejectCU);
    assert.equal(digest(readFileSync(dir("real/review/report/selected.so"))), winner.sha256);
    const small = result.selection.builds.find((b) => b.label === "size.so");
    assert(small.after.successCU < winner.after.successCU);
    assert.equal(small.decision, "cost increase");
    assert.equal(small.increases, 8);
  },
);
