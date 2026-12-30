import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate } from "./generate.mjs";
import { demo, inputs } from "./generate-demo.mjs";
import { baseline } from "../batch/rewrite.mjs";
import { run } from "./select.mjs";
import { digest } from "../../fixtures.mjs";

const root = mkdtempSync(join(tmpdir(), "mycelium-v042-"));
test.after(() => rmSync(root, { recursive: true, force: true }));
const file = (...names) => join(root, ...names);
const floor = () => readFileSync(new URL("../../../examples/behavior/floor-rs.so", import.meta.url));
const put = (name, content) => {
  writeFileSync(file(name), content, { flag: "wx" });
  return file(name);
};
const pc = (n) => 120 + 8 * n;

test("two non-manifest Rust builds preserve both error classes and improve", () => {
  demo(file("examples"), 24);
  for (const mode of ["floor", "ceil"]) {
    const dir = file("examples", mode);
    const result = JSON.parse(readFileSync(join(dir, "results.json")));
    assert.equal(digest(readFileSync(join(dir, "selected.so"))), result.selected.sha256);
    assert.equal(result.builds[2].changes.length, 2);
    assert.equal(result.builds[2].bytes, result.base.bytes + 8);
    const report = readFileSync(join(dir, "index.html"), "utf8");
    assert.match(report, /original instruction indices/i);
    assert.match(report, /error path/);
  }
});

test("unseen return codes are copied from the actual program, without editing it", () => {
  const b = floor();
  b.writeInt32LE(301, pc(0) + 4);
  b.writeInt32LE(302, pc(23) + 4);
  const f = inputs(16);
  for (const c of f.cases) if (c.expect) c.expect += 300;
  const path = put("custom.so", b);
  const result = run(file("custom"), path, put("in.json", JSON.stringify(f)), [], true);
  assert.equal(result.selected.label, "combined.so");
  assert.equal(result.builds[2].changed, 0);
  assert.equal(result.builds[2].increases, 0);
  assert.deepEqual(readFileSync(path), b);
  assert.throws(
    () => run(file("bad"), path, put("bad.json", JSON.stringify(inputs(2))), [], true),
    /Baseline/,
  );
  assert(!existsSync(file("bad")));
});

test("ordinary selects stay opt-in and exact manifest matches keep specialized passes", () => {
  const f = put("known.json", JSON.stringify(inputs(12)));
  const path = put("known.so", baseline("fee_floor"));
  assert.equal(run(file("known"), path, f, [], true).selected.label, "fee_floor-bounded.so");
  assert.throws(() => run(file("implicit"), put("unknown.so", floor()), f), /No automatic/);
  assert.throws(() => run(file("both"), path, f, [path], true), /without supplied/);
});

test("an outside jump or a read of r0 prevents moving the affected guard", () => {
  for (const change of [
    (b) => b.writeInt16LE(5 - 46, pc(45) + 2), // jump into the first guard
    (b) => (b[pc(1) + 1] = 0x02), // load through r0
    (b) => (b[pc(2) + 1] = 0), // branch comparing r0
    (b) => {
      b[pc(1)] = 0x7b;
      b[pc(1) + 1] = 0x02;
    }, // store r0
    (b) => {
      b[pc(1)] = 0xbf;
      b[pc(1) + 1] = 0x02;
    }, // copy r0
  ]) {
    const b = floor();
    change(b);
    const moves = generate(b).find((c) => c.label === "defer-errors.so").changes[0].pcs;
    assert.deepEqual(moves, [23]);
  }
});

test("do not move a fallthrough code across a live result read", () => {
  const b = floor();
  b[pc(39) + 1] = 0x03;
  const moves = generate(b).find((c) => c.label === "defer-errors.so").changes[0].pcs;
  assert.deepEqual(moves, [0]);
});

test("refuse calls, unrecognized layouts, malformed edges and unsupported programs", () => {
  for (const change of [
    (b) => (b[pc(21)] = 0x85),
    (b) => (b[pc(12)] = 0x18),
    (b) => (b[48] = 2),
    (b) => b[104]++,
    (b) => (b[pc(10) + 1] = 0xf1),
    (b) => b.writeInt16LE(-20, pc(2) + 2),
    (b) => b.writeInt16LE(99, pc(2) + 2),
    (b) => (b[pc(45)] = 0x07),
  ]) {
    const b = floor();
    change(b);
    assert.throws(() => generate(b));
  }
  assert.throws(() => generate(floor().subarray(0, 480)));
  const unchanged = readFileSync(new URL("../../../examples/behavior/counter.so", import.meta.url));
  assert.throws(() => generate(unchanged), /No applicable/);
});

test("all relocated branches resolve to instructions and output is deterministic", () => {
  for (const b of [floor(), baseline("sum")]) {
    const snapshot = Buffer.from(b);
    const all = generate(b);
    assert.deepEqual(generate(b), all);
    assert.deepEqual(b, snapshot);
    for (const { bytes } of all) {
      const start = bytes[56] === 1 ? 120 : 240;
      const size = start === 120 ? 96 : 152;
      for (const at of [size, size + 8])
        assert.equal(Number(bytes.readBigUInt64LE(at)), bytes.length - start);
      for (let p = start; p < bytes.length; p += 8)
        if ((bytes[p] & 7) === 5 && bytes[p] !== 0x95) {
          const target = p + 8 * (1 + bytes.readInt16LE(p + 2));
          assert(target >= start && target < bytes.length);
        }
    }
  }
});
