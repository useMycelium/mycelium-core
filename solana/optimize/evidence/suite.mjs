import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  cpSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compare } from "../../compare.mjs";
import { fixtures } from "../../behavior.mjs";
import { digest } from "../../fixtures.mjs";
import { referenceProgram as ref } from "../../reference.mjs";
import { crustProgram as crust } from "../../crust.mjs";
import { compiler, profiles } from "../source/compiler.mjs";
import { example, oracle } from "../source/demo.mjs";

const src = fileURLToPath(new URL("../source/example/", import.meta.url));

// Compile one intentionally incorrect example. Never edit the source checkout.
function compile(temp) {
  const tools = process.env.MYCELIUM_PLATFORM_TOOLS;
  const main = compiler(join(src, "Cargo.toml"), temp, tools);
  const [rust, size] = ["rust", "size"].map((k) =>
    main.build(k, profiles.find(([label]) => label === k)[1]),
  );
  const dir = join(temp, "changed");
  for (const file of ["src", "Cargo.lock", "Cargo.toml"])
    cpSync(join(src, file), join(dir, file), { recursive: true });
  const file = join(dir, "src/lib.rs"),
    old = readFileSync(file, "utf8");
  assert.equal(
    old.split("amount.min(5_000)").length,
    2,
    "Review the tiered fee mutation",
  );
  writeFileSync(file, old.replace("amount.min(5_000)", "amount.min(4_999)"));
  const altered = compiler(join(dir, "Cargo.toml"), temp, tools);
  const wrong = altered.build("mutant", {});
  main.unchanged();
  altered.unchanged();
  assert.notEqual(digest(rust), digest(wrong));
  return {
    rust,
    size,
    wrong,
    builds: { original: main.provenance, mutant: altered.provenance },
  };
}

function replay(before, after, groups, spec) {
  const records = [],
    witnesses = [],
    names = new Set(),
    checks = [];
  let raised = 0,
    firstCost = null;
  for (const fixture of groups) {
    const raw = Buffer.from(JSON.stringify(fixture));
    const { report } = compare(
      before,
      after,
      raw,
      null,
      spec
        ? (i, c, a, b) => {
            if (c.expected !== "success") return;
            assert.equal(a.outcome, "success");
            assert.equal(b.outcome, "success");
            try {
              oracle(i, c, b);
              checks.push({ name: c.name, matched: true });
            } catch (error) {
              if (
                error.code !== "ERR_ASSERTION" ||
                !error.message.startsWith("Incorrect fee at ")
              )
                throw error;
              checks.push({
                name: c.name,
                matched: false,
                expected: String(error.expected),
                actual: String(error.actual),
              });
            }
          }
        : undefined,
    );
    assert.equal(report.rows.length, fixture.cases.length);
    assert.equal(report.counts.inconclusive, 0);
    assert.equal(report.fixturesSha256, digest(raw));
    assert.equal(report.before.sha256, digest(before));
    assert.equal(report.after.sha256, digest(after));
    for (const [i, row] of report.rows.entries()) {
      assert.equal(row.name, fixture.cases[i].name);
      assert.equal(row.expected, fixture.cases[i].expect ?? "success");
      assert(!names.has(row.name), "Duplicate case");
      names.add(row.name);
      assert.equal(
        row.before.outcome,
        row.expected === "success" ? "success" : "rejected",
      );
      if (row.expected !== "success")
        assert.equal(row.before.code, row.expected);
      assert.notEqual(row.after.outcome, "runtime-error");
      if (row.after.cu > row.before.cu) {
        raised++;
        firstCost ??= row;
      }
    }
    if (report.firstFailure) witnesses.push(report.firstFailure);
    records.push(report);
  }
  const sum = (k) => records.reduce((n, r) => n + r.counts[k], 0);
  const cases = sum("cases"),
    matched = sum("matched"),
    rejected = sum("expectedRejections"),
    differences = sum("differences");
  assert.equal(cases, matched + rejected + differences);
  assert.equal(cases, names.size);
  if (spec)
    assert.deepEqual(
      checks.map((c) => c.name),
      records.flatMap((p) =>
        p.rows
          .filter((row) => row.expected === "success")
          .map((row) => row.name),
      ),
    );
  const field = witnesses[0]?.changes[0]?.field;
  const errors = checks.filter((c) => !c.matched);
  const verdict = differences
    ? field
    : errors.length
      ? "specification"
      : raised
        ? "higher-cu"
        : "unchanged";
  const focus = witnesses[0] ?? errors[0] ?? firstCost;
  const fixture = focus
    ? groups.find((g) => g.cases.some((c) => c.name === focus.name))
    : null;
  return {
    verdict,
    cases,
    matched,
    rejected,
    differences,
    raised,
    first: focus,
    specification: spec
      ? {
          name: "tiered-fee-v1",
          checked: checks.length,
          issues: errors.length,
          scope: "candidate successful output only",
          checks,
        }
      : null,
    input: fixture
      ? {
          ...fixture,
          cases: fixture.cases.filter((c) => c.name === focus.name),
        }
      : null,
    records,
  };
}

export function suite() {
  const temp = mkdtempSync(join(tmpdir(), "mycelium-controls-"));
  try {
    const { rust, size, wrong, builds } = compile(temp);
    const groups = [];
    function add(
      id,
      title,
      base,
      candidate,
      fixtures,
      expected,
      spec = false,
      clean = base,
    ) {
      const control = replay(clean, clean, fixtures, spec);
      assert.equal(control.verdict, "unchanged", id + " control");
      assert(control.matched > 0);
      assert.equal(control.cases, control.matched + control.rejected);
      assert.equal(control.raised, 0);
      assert.equal(control.specification?.issues ?? 0, 0);
      for (const p of control.records)
        for (const row of p.rows) assert.deepEqual(row.before, row.after);
      const result = replay(base, candidate, fixtures, spec);
      assert.equal(result.cases, control.cases);
      assert.equal(result.verdict, expected, id);
      groups.push({ id, title, control, result });
      return result;
    }
    const counter = add(
      "counter",
      "Counter threshold",
      ref("counter"),
      ref("threshold"),
      fixtures("counter-v2", 10000),
      "outcome",
    );
    assert.deepEqual(
      [
        counter.cases,
        counter.matched,
        counter.rejected,
        counter.differences,
        counter.first.name,
        counter.first.after.code,
      ],
      [10003, 9999, 3, 1, "amount-1", 13],
    );
    assert.deepEqual(
      [counter.first.before.cu, counter.first.after.cu],
      [50, 45],
    );
    const [f] = fixtures("crust-calc", 10);
    f.cases = [f.cases[3]];
    const round = add(
      "rounding",
      "Crust fee rounding",
      crust("fee_floor"),
      crust("fee_ceil"),
      [f],
      "data",
    );
    assert.equal(round.input.cases[0].u64le[0], "334");
    const change = round.first.changes[0];
    assert.deepEqual(
      [round.differences, change.before.u64le, change.after.u64le],
      [1, "1", "2"],
    );
    const codes = add(
      "codes",
      "Rust and Rootbit fee errors",
      ref("floor-rs"),
      ref("floor-root"),
      fixtures("calc", 1, 2),
      "customError",
    );
    assert.deepEqual(
      [codes.cases, codes.differences, codes.records[1].rows.length],
      [9, 8, 8],
    );
    assert(
      codes.records[1].rows.every(
        (r) => r.before.code === 2 && r.after.code === 13,
      ),
    );
    const tier = [example(1000)];
    const costs = add(
      "cost",
      "Tiered fee size profile",
      rust,
      size,
      tier,
      "higher-cu",
      true,
    );
    assert.deepEqual(
      [
        costs.matched,
        costs.rejected,
        costs.raised,
        costs.first.name,
        costs.first.before.cu,
        costs.first.after.cu,
      ],
      [1000, 14, 8, "guard-0", 31, 55],
    );
    assert.deepEqual(
      [costs.specification.checked, costs.specification.issues],
      [1000, 0],
    );
    assert.equal(
      costs.records[0].rows.filter(
        (r) => r.expected !== "success" && r.after.cu > r.before.cu,
      ).length,
      8,
    );
    const shared = add(
      "shared",
      "Same incorrect fee in both builds",
      wrong,
      wrong,
      tier,
      "specification",
      true,
      rust,
    );
    assert.deepEqual(
      [
        shared.differences,
        shared.matched,
        shared.rejected,
        shared.specification.checked,
      ],
      [0, 1000, 14, 1000],
    );
    assert.deepEqual(
      [
        shared.raised,
        shared.specification.issues,
        shared.first.name,
        shared.first.expected,
        shared.first.actual,
      ],
      [0, 40, "calc-10", "3950", "3949"],
    );
    assert.deepEqual(shared.input.cases[0].u64le, [
      "5000",
      "8000",
      "9999",
      "125",
    ]);
    return JSON.parse(
      JSON.stringify({ schema: "mycelium.controls/1", builds, groups }),
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
