import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFixture } from "../../fixtures.mjs";
import { verify } from "./verify.mjs";

const dir = process.env.MYCELIUM_EVIDENCE_DIR;
assert(
  dir,
  "Set MYCELIUM_EVIDENCE_DIR to a freshly generated controls report.",
);
const read = (file) => readFileSync(join(dir, file), "utf8");
const raw = read("results.json");
const { schema, groups } = JSON.parse(raw);
const group = (id) => groups.find((g) => g.id === id);

test("the displayed digest covers every byte of the downloaded JSON", () => {
  const hash = createHash("sha256")
    .update(readFileSync(join(dir, "results.json")))
    .digest("hex");
  assert(read("index.html").includes("<code>" + hash + "</code>"));
  assert(read("review.md").includes(hash));
});
test("HTML and CI notes use the same scope, unit and rebuild instructions", () => {
  for (const file of ["index.html", "review.md"]) {
    const text = read(file);
    assert(
      text.includes(
        "Five intentional changes detected. Five unchanged controls passed.",
      ),
    );
    assert.doesNotMatch(text, /five .*regressions detected/i);
    assert(text.includes("1 case matched"));
    assert(!/\b1 cases\b/.test(text));
    assert(text.includes("9 cases matched"));
    assert(text.includes("results.json SHA-256"));
    assert(text.includes("Run demo again in a new output directory"));
  }
});
test("five comparisons include complete controls for the very same fixtures", () => {
  assert.equal(schema, "mycelium.controls/1");
  assert.deepEqual(
    groups.map((g) => g.id),
    ["counter", "rounding", "codes", "cost", "shared"],
  );
  for (const { result: r, control: c } of groups) {
    assert.equal(c.verdict, "unchanged");
    assert.equal(c.differences + c.raised, 0);
    assert.equal(c.cases, r.cases);
    assert.deepEqual(
      c.records.map((p) => p.fixturesSha256),
      r.records.map((p) => p.fixturesSha256),
    );
    for (const side of [c, r]) {
      const rows = side.records.flatMap((p) => p.rows);
      assert.equal(rows.length, r.cases);
      assert.equal(new Set(rows.map((x) => x.name)).size, rows.length);
      assert.equal(
        rows.filter((x) => x.result === "different").length,
        side.differences,
      );
      assert.equal(
        rows.filter((x) => x.after.cu > x.before.cu).length,
        side.raised,
      );
    }
  }
});
test("every download is a valid one-case fixture matching its first finding", () => {
  for (const { id, result } of groups) {
    const file = id + "-case.json";
    const f = JSON.parse(read(file));
    assert.deepEqual(f, result.input);
    assert.equal(f.cases.length, 1);
    assert.equal(parseFixture(f).cases[0].name, result.first.name);
    assert(read("index.html").includes('href="' + file + '"'));
    assert(read("review.md").includes(result.first.name));
  }
});
test("identical wrong bytes pass a direct comparison and fail the arithmetic check", () => {
  const { result: r, control: c } = group("shared");
  assert.deepEqual(r.records[0].before, r.records[0].after);
  assert.notDeepEqual(c.records[0].before, r.records[0].before);
  assert.equal(r.differences, 0);
  assert.equal(c.specification.checks.filter((x) => !x.matched).length, 0);
  assert.equal(c.specification.checked, 1000);
  const errors = r.specification.checks.filter((x) => !x.matched);
  assert.equal(errors.length, 40);
  assert.deepEqual(errors[0], {
    name: "calc-10",
    matched: false,
    expected: "3950",
    actual: "3949",
  });
  assert.deepEqual(r.first, errors[0]);
});
test("matching rejections with higher CU stay distinct from changed error codes", () => {
  const a = group("cost").result,
    b = group("codes").result;
  assert.equal(a.differences, 0);
  assert.equal(
    a.records[0].rows.filter(
      (x) => x.result === "expected-rejection" && x.after.cu > x.before.cu,
    ).length,
    8,
  );
  assert.deepEqual(
    [
      a.first.before.code,
      a.first.after.code,
      a.first.before.cu,
      a.first.after.cu,
    ],
    [2, 2, 31, 55],
  );
  assert.equal(
    b.records
      .flatMap((p) => p.rows)
      .filter((x) => x.before.code === 2 && x.after.code === 13).length,
    8,
  );
});
test("verification rejects a missing fixture, an omitted row and a single extra byte", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "control-check-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const expected = {
    "results.json": raw,
    "counter-case.json": read("counter-case.json"),
  };
  const file = join(tmp, "results.json");
  writeFileSync(file, raw);
  assert.throws(() => verify(tmp, expected), /ENOENT/);
  writeFileSync(join(tmp, "counter-case.json"), expected["counter-case.json"]);
  verify(tmp, expected);
  const changed = JSON.parse(raw);
  changed.groups[0].result.records[0].rows.pop();
  for (const v of [JSON.stringify(changed), raw + "\n"]) {
    writeFileSync(file, v);
    assert.throws(() => verify(tmp, expected), /results.json/);
  }
});
