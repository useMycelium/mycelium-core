import { reference, referenceProgram } from "./reference.mjs";
import { test } from "node:test";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { render } from "./behavior-report.mjs";
test("report uses the supplied results and rejects missing rows or inconsistent totals", () => {
  const dir = mkdtempSync(join(tmpdir(), "myc-report-"));
  try {
    const file = join(dir, "report.json");
    execFileSync(process.execPath, ["solana/behavior-bench.mjs", "128", file]);
    const data = readFileSync(file);
    assert.equal(readFileSync(join(dir, "report.html"), "utf8"), render(data));
    assert.match(render(data), /1,199 paired cases/);
    assert.match(render(data), /Fee calculation cost/);
    const x = JSON.parse(data);
    x.results[0].report.counts.cases++;
    assert.throws(() => render(Buffer.from(JSON.stringify(x))));
    x.results.pop();
    assert.throws(() => render(Buffer.from(JSON.stringify(x))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("base policy protects the four compiled targets even when head edits policy", () => {
  const dir = mkdtempSync(join(tmpdir(), "myc-ci-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir }).toString().trim();
  const put = (path, s) => writeFileSync(join(dir, path), s);
  try {
    git("init", "-q");
    git("config", "user.name", "test");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", "/dev/null");
    git("config", "user.email", "test@example.org");
    const policy = JSON.parse(reference("behavior-policy.json"));
    policy.samples = 128;
    for (const p of policy.programs) {
      put(
        p.id + ".so",
        referenceProgram(p.binary.split("/").at(-1).slice(0, -3)),
      );
      p.binary = p.id + ".so";
      delete p.sources;
    }
    policy.programs[0].sources = ["counter.root"];
    put("counter.root", "v1");
    mkdirSync(join(dir, "solana"));
    policy.programs.push({
      id: "custom",
      binary: "payments.so",
      profile: "custom",
      fixture: "solana/fees.json",
      budget: 5,
    });
    put("payments.so", referenceProgram("floor-rs"));
    put("solana/fees.json", reference("fees.json"));
    put("solana/behavior-policy.json", JSON.stringify(policy));
    function commit() {
      git("add", "-f", "solana", "counter.root", "*.so");
      git("commit", "-qm", "fixture");
      return git("rev-parse", "HEAD");
    }
    const base = commit();
    function run(head, ok) {
      const out = join(dir, "run-" + head);
      const env = { ...process.env };
      delete env.GITHUB_STEP_SUMMARY;
      const cli = () =>
        execFileSync(
          process.execPath,
          [join(process.cwd(), "solana/behavior-ci.mjs"), base, head, out],
          { cwd: dir, env, stdio: "pipe" },
        );
      if (ok) cli();
      else assert.throws(cli, (e) => e.status === 1);
      const x = JSON.parse(readFileSync(join(out, "summary.json")));
      assert.equal(x.ok, ok);
      return x;
    }
    assert.equal(run(base, true).results.length, 5);
    const unsafe = structuredClone(policy);
    unsafe.programs[0].budget = 100;
    put("solana/behavior-policy.json", JSON.stringify(unsafe));
    const weakened = run(commit(), false);
    assert.ok(weakened.results.every((x) => x.status === "sampled-match"));
    assert.match(weakened.audit.blocked[0], /raised CU cap/);
    put("counter.so", referenceProgram("threshold"));
    put("rust.so", referenceProgram("floor-rt"));
    put("solana/behavior-policy.json", "{}");
    put("solana/fees.json", "invalid head fixture");
    const fail = run(commit(), false);
    assert.deepEqual(fail.results[0].inputs, ["1"]);
    assert.equal(fail.results[3].status, "over-budget");
    assert.equal(fail.results[4].status, "sampled-match");
    assert.ok(fail.audit.blocked.length);
    put("counter.so", referenceProgram("counter"));
    put("counter.root", "edited");
    put("outside.so", "test");
    unlinkSync(join(dir, "rattlec.so"));
    const bad = run(commit(), false);
    assert.equal(bad.results[0].status, "source-only");
    assert.equal(bad.results[2].status, "error");
    assert.deepEqual(bad.untracked, ["outside.so"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import { reviewPolicy, validatePolicy } from "./behavior-policy.mjs";
test("policy blocks a weaker cap, less coverage, retargeting and source removal", () => {
  const base = validatePolicy(JSON.parse(reference("behavior-policy.json")));
  const changed = structuredClone(base);
  changed.samples = 10;
  changed.programs[0].budget = 50;
  changed.programs[0].sources = [];
  changed.programs[1].binary = "other.so";
  changed.programs.pop();
  const a = reviewPolicy(base, () => changed);
  assert.equal(a.blocked.length, 5);
  const strict = structuredClone(base);
  strict.programs[0].budget = 1;
  assert.deepEqual(
    reviewPolicy(base, () => strict),
    { blocked: [], changes: ["counter tightened CU cap to 1%"] },
  );
  assert.throws(() =>
    validatePolicy({ ...base, programs: [base.programs[0], base.programs[0]] }),
  );
  assert.ok(reviewPolicy(base, () => ({})).blocked.length);
});
test("custom policy accepts additions but preserves the previous expectations", () => {
  const base = validatePolicy({
    samples: 128,
    programs: [
      {
        id: "payments",
        budget: 5,
        binary: "payments.so",
        fixture: "cases.json",
        profile: "custom",
      },
    ],
  });
  const a = JSON.parse(reference("fees.json"));
  const b = structuredClone(a);
  const check = () =>
    reviewPolicy(
      base,
      () => base,
      (v) => JSON.stringify(v === "base" ? a : b),
    );
  b.cases.push({ ...a.cases[0], name: "another" });
  assert.equal(check().blocked.length, 0);
  b.cases[0].expect = 13;
  assert.equal(check().blocked.length, 1);
});

test("controlled replays are independent of monitored artifacts", () => {
  const policy = JSON.parse(reference("behavior-policy.json"));
  const original = referenceProgram("counter");
  const changed = referenceProgram("threshold");
  assert.notDeepEqual(original, changed);
  original.fill(0);
  assert.equal(referenceProgram("counter").readUInt32BE(), 0x7f454c46);
  assert.throws(() => referenceProgram("../../examples/behavior/counter"));
  for (const rule of policy.programs)
    assert.ok(rule.binary.startsWith("examples/behavior/"));
  // An accidental switch back to live files must fail, even when main matches v1.
  for (const file of ["behavior-bench.mjs", "public-example.mjs"]) {
    const code = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(code, /readProgram|readFileSync|examples\/behavior\//);
  }
});

import { crustProgram, demo as crustDemo } from "./crust.mjs";
import { diff as crustDiff, fixtures as crustFixtures } from "./behavior.mjs";

test("Crust fee port, rounding regression and per-require errors", () => {
  const r = crustDemo(64);
  assert.equal(r.guardChecks, 32);
  assert.deepEqual(r.meanSuccessfulCU, {
    rootbit: 38,
    rattlec: 62,
    rust: 46,
    crust: 35,
  });
  const floor = crustProgram("fee_floor");
  const result = crustDiff(floor, floor, {
    profile: "crust-calc",
    samples: 64,
  });
  assert.equal(result.status, "sampled-match");
  assert.equal(result.counts.expectedRejections, 8);
  assert.deepEqual(
    result.guardCodes,
    [6000, 6002, 6004, 6001, 6003, 6005, 6006, 6001],
  );
  assert.throws(() => crustFixtures("crust-calc", 10, 2));
  assert.equal(
    crustDiff(floor, floor, { profile: "calc", samples: 10 }).status,
    "inconclusive",
  );
  assert.equal(
    crustDiff(floor, referenceProgram("floor-rs"), {
      profile: "crust-calc",
      samples: 10,
    }).counts.differences,
    8,
  );
  const target = {
    id: "crust",
    binary: "fee.so",
    profile: "crust-calc",
    budget: 5,
  };
  validatePolicy({ samples: 10, programs: [target] });
  assert.throws(() =>
    validatePolicy({ samples: 10, programs: [{ ...target, code: 2 }] }),
  );
});

test("a Crust policy in a temporary base tree accepts unchanged bytes and flags a rounding change", () => {
  const dir = mkdtempSync(join(tmpdir(), "myc-crust-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir }).toString().trim();
  try {
    git("init", "-q");
    mkdirSync(join(dir, "solana"));
    const policy = {
      samples: 64,
      programs: [
        { id: "crust", binary: "fee.so", profile: "crust-calc", budget: 5 },
      ],
    };
    writeFileSync(
      join(dir, "solana/behavior-policy.json"),
      JSON.stringify(policy),
    );
    function commit(id) {
      writeFileSync(join(dir, "fee.so"), crustProgram(id));
      git("add", "-f", "solana", "fee.so");
      git(
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.org",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-qm",
        id,
      );
      return git("rev-parse", "HEAD");
    }
    const base = commit("fee_floor");
    const cli = join(process.cwd(), "solana/behavior-ci.mjs");
    function run(head, folder) {
      const out = join(dir, folder);
      const env = { ...process.env };
      delete env.GITHUB_STEP_SUMMARY;
      const launch = () =>
        execFileSync(process.execPath, [cli, base, head, out], {
          cwd: dir,
          env,
          stdio: "pipe",
        });
      if (head === base) launch();
      else assert.throws(launch, (e) => e.status === 1);
      return JSON.parse(readFileSync(join(out, "summary.json")));
    }
    const good = run(base, "good");
    assert.equal(good.ok, true);
    assert.equal(good.results[0].expectedRejections, 8);
    const bad = run(commit("fee_ceil"), "bad");
    assert.equal(bad.ok, false);
    assert.equal(bad.results[0].status, "different");
    assert.ok(bad.results[0].differences > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
