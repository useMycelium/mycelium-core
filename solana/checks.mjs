import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { compare, changes } from "./compare.mjs";
import { parseFixture, digest } from "./fixtures.mjs";
import { html } from "./report.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const fixture = () =>
  JSON.parse(readFileSync(join(root, "examples/solana/fees.json")));
const artifacts = JSON.parse(
  readFileSync(join(root, "examples/solana/programs.json")),
);
function binary(name) {
  const data = Buffer.from(artifacts[name].base64, "base64");
  assert.equal(digest(data), artifacts[name].sha256);
  return data;
}
const rattle = binary("floor-rattle"),
  rust = binary("floor-rust"),
  ceil = binary("ceil-rust");
const run = (a, b, f = fixture(), budget = null) =>
  compare(a, b, Buffer.from(JSON.stringify(f)), budget);
test("matches two real programs with different CUs and separate rejection costs", () => {
  const { report: r, replay } = run(rattle, rust);
  assert.equal(r.status, "sampled-match");
  assert.equal(r.counts.matched, 4);
  assert.equal(r.counts.expectedRejections, 1);
  assert.equal(r.matchedCU.before.mean, 62);
  assert.equal(r.matchedCU.after.p95, 46);
  assert.equal(r.rejectedCU.before.n, 1);
  assert.equal(replay, null);
});
test("detects changed account data and reproduces the exact witness", () => {
  const { report: r, replay } = run(rattle, ceil);
  assert.equal(r.status, "different");
  assert.equal(r.counts.differences, 2);
  assert.equal(r.matchedCU.before.n, 2);
  assert.equal(r.firstFailure.changes[0].before.u64le, "1");
  assert.equal(r.firstFailure.changes[0].after.u64le, "2");
  assert.equal(r.firstFailure.changes[0].offset, 0);
  assert.deepEqual(
    run(rattle, ceil, replay).report.firstFailure,
    r.firstFailure,
  );
  assert.match(html(r), /Behavior changed/);
});
test("accepts raw instruction hex and does not carry state across cases", () => {
  const f = fixture();
  f.cases = [
    { name: "raw", dataHex: parseFixture(f).cases[1].data.toString("hex") },
    ...f.cases.slice(0, 2),
  ];
  const r = run(rattle, ceil, f).report;
  assert.equal(r.rows[0].result, "different");
  assert.deepEqual(r.examples[0].changes, r.examples[1].changes);
  assert.equal(r.rows[1].result, "matched");
});
test("an empty domain, unexpected rejection or wrong error expectation cannot pass", () => {
  const f = fixture();
  f.cases = [f.cases.at(-1)];
  assert.equal(run(rust, rust, f).report.status, "inconclusive");
  delete f.cases[0].expect;
  assert.equal(run(rust, rust, f).report.counts.inconclusive, 1);
  f.cases.unshift(fixture().cases[0]);
  f.cases[1].expect = 1;
  assert.equal(run(rust, rust, f).report.status, "inconclusive");
  f.cases = [];
  assert.throws(() => parseFixture(f));
});
test("validates the account schema and rejects unsafe numeric conversions", () => {
  for (const edit of [
    (f) => f.accounts.push(f.accounts[0]),
    (f) => (f.accounts[0].address = f.programId),
    (f) => (f.accounts[0].signer = "false"),
    (f) => (f.accounts[0].lamports = 2000000),
    (f) => (f.cases[0].u64le[0] = "18446744073709551616"),
    (f) => (f.cases[0].u64le[0] = 1),
    (f) => (f.cases[0].dataHex = "00"),
    (f) => (f.cases[0].expect = null),
    (f) => (f.cases[0].name = "invalid<script>"),
    (f) => (f.accounts[0].dataHex = "a"),
    (f) => f.cases.push(f.cases[0]),
    (f) => (f.cases[0].unknown = true),
    (f) => (f.cases = Array(10001).fill(f.cases[0])),
  ]) {
    const f = fixture();
    edit(f);
    assert.throws(() => parseFixture(f));
  }
});
test("compares ownership, balance, executable status, presence, return data and error codes", () => {
  const acc = {
    address: "account",
    owner: "A",
    lamports: "1",
    executable: false,
    data: Buffer.from([3, 5]),
  };
  const a = { outcome: "success", accounts: [acc], returnData: null };
  const b = {
    ...a,
    accounts: [
      {
        ...acc,
        owner: "B",
        lamports: "2",
        executable: true,
        data: Buffer.from([3]),
      },
    ],
    returnData: { program: "B", hex: "ff" },
  };
  assert.deepEqual(
    changes(a, b).map((d) => d.field),
    ["returnData", "owner", "lamports", "executable", "data"],
  );
  assert.equal(changes(a, b).at(-1).offset, 1);
  assert.equal(changes(a, { ...b, accounts: [] }).at(-1).after, false);
  assert.equal(
    changes(
      { outcome: "rejected", code: 1 },
      { outcome: "rejected", code: 2 },
    )[0].field,
    "customError",
  );
  assert.equal(
    changes(a, { outcome: "rejected", code: 2 })[0].field,
    "outcome",
  );
});
test("enforces compute budget per matched success independently of behavior", () => {
  const { report: r, replay } = run(rust, rattle, fixture(), 5);
  assert.equal(r.status, "over-budget");
  assert.equal(r.counts.overBudget, 4);
  assert.equal(r.counts.differences, 0);
  assert.equal(replay.cases.length, 1);
  assert.equal(run(rust, rust, fixture(), 0).report.status, "sampled-match");
});
test("CLI returns 0/1/2, protects prior reports and rejects malformed artifacts", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "myc-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const before = join(dir, "before.so"),
    after = join(dir, "after.so"),
    cases = join(dir, "cases.json");
  writeFileSync(before, rattle);
  writeFileSync(after, rust);
  writeFileSync(cases, JSON.stringify(fixture()));
  const cli = (name, ...args) =>
    spawnSync(
      "bun",
      [
        "src/cli.ts",
        "compare-so",
        before,
        after,
        "--fixtures",
        cases,
        "--out",
        join(dir, name),
        ...args,
      ],
      { cwd: root, encoding: "utf8" },
    );
  assert.equal(cli("match").status, 0);
  assert.equal(cli("match").status, 2);
  writeFileSync(after, ceil);
  assert.equal(cli("change").status, 1);
  assert.equal(
    JSON.parse(readFileSync(join(dir, "change/replay.json"))).cases.length,
    1,
  );
  assert.equal(cli("badflag", "--max-cu-increase", "-3").status, 2);
  writeFileSync(after, "broken");
  assert.equal(cli("invalid").status, 2);
});
