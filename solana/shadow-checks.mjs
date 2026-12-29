import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shadow, compareRows } from "./shadow-engine.mjs";
import { fixtures } from "./behavior.mjs";
import { referenceProgram as ref, reference } from "./reference.mjs";
import { crustProgram as crust } from "./crust.mjs";
const raw = (o) => Buffer.from(JSON.stringify(o));
const pair = (a, b, data, cap) => shadow(ref(a), ref(b), raw(data), cap);
const path = fileURLToPath(new URL("shadow.mjs", import.meta.url));
test("PR 5 amount-one witness is a behavior change even when the engines agree", async () => {
  const r = await shadow(
    ref("counter"),
    ref("threshold"),
    reference("amount-1.json"),
    5,
  );
  assert.equal(r.parity, true);
  assert.equal(r.behavior, "different");
  assert.equal(r.first.before.outcome, "success");
  assert.equal(r.first.after.code, 13);
  assert.equal(r.jsDigest, r.nativeDigest);
});
test("Crust rounding, guard codes, and exact 334-cent input", async () => {
  const [f, g] = fixtures("crust-calc", 10);
  f.cases = [f.cases[3]];
  const a = crust("fee_floor"),
    b = crust("fee_ceil");
  const r = await shadow(a, b, raw(f));
  assert.ok(r.parity);
  assert.equal(r.first.changes[0].before.u64le, "1");
  assert.equal(r.first.changes[0].after.u64le, "2");
  const z = await shadow(a, b, raw(g));
  assert.ok(z.parity);
  assert.equal(z.counts.expectedRejections, 8);
  assert.equal(z.behavior, "inconclusive");
});
test("different rejection codes count as differences", async () => {
  const g = fixtures("calc", 1, 13)[1];
  const r = await pair("floor-root", "floor-rs", g);
  assert.ok(r.parity);
  assert.equal(r.counts.differences, 8);
  assert.equal(r.first.changes[0].field, "customError");
});
test("a cap violation and a boundary match remain distinct", async () => {
  const f = fixtures("calc", 8)[0];
  const r = await pair("floor-root", "floor-rt", f, 5);
  assert.ok(r.parity);
  assert.equal(r.behavior, "over-budget");
  assert.equal(r.counts.overBudget, 8);
  const z = await pair("floor-rs", "floor-rs", f, 0);
  assert.ok(z.parity);
  assert.equal(z.behavior, "sampled-match");
});
test("custom fixtures include full-width words, mixed encodings and distinct account roles", async () => {
  const f = JSON.parse(reference("fees.json"));
  const r = await pair("floor-rs", "ceil-rs", f, 5);
  assert.ok(r.parity);
  assert.equal(r.counts.differences, 2);
  assert.equal(r.counts.expectedRejections, 1);
  const mixed = fixtures("counter-v2", 3)[0];
  mixed.cases.push({ name: "short", u64le: ["1"], expect: 8 });
  const z = await pair("counter", "counter", mixed);
  assert.ok(z.parity);
  assert.equal(z.counts.matched, 3);
  assert.equal(z.counts.expectedRejections, 1);
});
test("mismatched states, missing cases and stale responses cannot pass", () => {
  const counts = {
    matched: 1,
    expectedRejections: 0,
    differences: 0,
    inconclusive: 0,
    overBudget: 0,
  };
  const r = {
    request: "a",
    version: 1,
    elapsedMs: 1,
    rows: ["x"],
    counts: [1, 0, 0, 0, 0],
  };
  assert.equal(compareRows(r, ["z"], "a", counts), 0);
  assert.throws(() => compareRows({ ...r, rows: [] }, ["x"], "a", counts));
  assert.throws(() => compareRows(r, ["x"], "b", counts));
  assert.throws(() => compareRows({ ...r, counts: [] }, ["x"], "a", counts));
});
test("empty or invalid inputs fail closed", async () => {
  const f = fixtures("calc", 1)[0];
  f.cases = [];
  await assert.rejects(pair("floor-rs", "floor-rs", f), /independent cases/);
  const child = spawnSync(
    fileURLToPath(
      new URL("native/target/release/mycelium-replay", import.meta.url),
    ),
    [],
    { input: '{"version":2}' },
  );
  assert.equal(child.status, 2);
  assert.equal(child.stdout.length, 0);
});
test("revision mode uses only base fixtures, handles a Crust change, and detects a missing binary", () => {
  const dir = mkdtempSync(join(tmpdir(), "myc-shadow-test-"));
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.invalid",
        ...args,
      ],
      { cwd: dir, encoding: "utf8" },
    ).trim();
  const put = (file, data) => writeFileSync(join(dir, file), data);
  const save = () => {
    git("add", "-f", ".");
    git("commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q");
    mkdirSync(join(dir, "solana"));
    mkdirSync(join(dir, "examples/crust"), { recursive: true });
    put(
      "solana/behavior-policy.json",
      raw({
        samples: 10,
        programs: [
          {
            id: "counter",
            binary: "counter.so",
            profile: "counter-v2",
            budget: 5,
          },
        ],
      }),
    );
    put("counter.so", ref("counter"));
    put(
      "examples/crust/fee_floor.so.b64",
      crust("fee_floor").toString("base64"),
    );
    const base = save();
    put("counter.so", ref("threshold"));
    put(
      "examples/crust/fee_floor.so.b64",
      crust("fee_ceil").toString("base64"),
    );
    put("solana/behavior-policy.json", "{}");
    const go = (name) =>
      spawnSync(
        process.execPath,
        [path, "revisions", base, save(), "--out", name],
        { cwd: dir, env: { PATH: process.env.PATH }, encoding: "utf8" },
      );
    const test = go("report.json");
    assert.equal(test.status, 0, test.stderr);
    const result = JSON.parse(readFileSync(join(dir, "report.json")));
    assert.equal(result.programs[0].counts.differences, 1);
    assert.equal(result.programs[1].behavior, "different");
    assert.equal(result.cases, 31);
    rmSync(join(dir, "counter.so"));
    assert.equal(go("bad.json").status, 2);
    assert.equal(JSON.parse(readFileSync(join(dir, "bad.json"))).parity, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
