import { readFileSync, mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
const root = fileURLToPath(new URL("..", import.meta.url));
const home = resolve(root, "reports");
mkdirSync(home, { recursive: true });
const dir = mkdtempSync(join(home, "fees-"));
const example = join(root, "examples/solana");
const programs = JSON.parse(
  readFileSync(join(example, "programs.json"), "utf8"),
);
for (const [key, a] of Object.entries(programs)) {
  const bytes = Buffer.from(a.base64, "base64");
  if (createHash("sha256").update(bytes).digest("hex") !== a.sha256)
    throw Error("Demo binary mismatch");
  writeFileSync(join(dir, key + ".so"), bytes);
}
function run(key, name, status, fixtures = join(example, "fees.json")) {
  const cmd = spawnSync(
    "bun",
    [
      "src/cli.ts",
      "compare-so",
      join(dir, "floor-rattle.so"),
      join(dir, key + ".so"),
      "--fixtures",
      fixtures,
      "--out",
      join(dir, name),
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (cmd.status !== status || !cmd.stdout)
    throw Error(cmd.stderr || "Expected a comparison report");
  const r = JSON.parse(cmd.stdout);
  console.log(
    name,
    r.status,
    r.counts,
    r.matchedCU.before
      ? "matched CU " + r.matchedCU.before.mean + " → " + r.matchedCU.after.mean
      : "no matched successes",
  );
  return r;
}
const same = run("floor-rust", "equivalent-samples", 0);
const changed = run("ceil-rust", "regression", 1);
const replay = run(
  "ceil-rust",
  "replayed",
  1,
  join(dir, "regression/replay.json"),
);
if (
  same.counts.matched !== 4 ||
  same.counts.expectedRejections !== 1 ||
  changed.counts.differences !== 2 ||
  JSON.stringify(changed.firstFailure) !== JSON.stringify(replay.firstFailure)
)
  throw Error("Demo or replay mismatch");
console.log(
  "Replayed the fee change at 334 cents. Open",
  join(dir, "regression/report.html"),
);
if (process.argv.includes("--10k")) {
  const vectors = [
    [1, 1, 1, 0],
    [10000, 10000, 10000, 10000],
    [333, 30, 1, 1],
    [334, 30, 1, 0],
    [1000, 30, 1, 0],
    [1, 10000, 10000, 1],
    [10000, 1, 1, 9999],
    [4095, 4096, 4097, 0],
    [9999, 9999, 1, 10000],
    [1, 2, 3, 4],
  ];
  while (vectors.length < 10000) {
    const hash = createHash("sha256")
      .update("20261221/" + vectors.length)
      .digest();
    vectors.push([
      1 + (hash.readUInt32LE(0) % 10000),
      1 + (hash.readUInt32LE(4) % 10000),
      1 + (hash.readUInt32LE(8) % 10000),
      hash.readUInt32LE(12) % 10001,
    ]);
  }
  if (
    createHash("sha256").update(JSON.stringify(vectors)).digest("hex") !==
    "779e21bd98b610939f002b5b1ceee0db81a9e57c8c226489d901f98aaa79208e"
  )
    throw Error("SolanaBench input digest changed");
  const casesPath = join(dir, "10k.json");
  const cases = JSON.parse(readFileSync(join(example, "fees.json"), "utf8"));
  cases.cases = vectors.map((v, i) => ({
    name: "fee-" + i,
    u64le: v.map(String),
  }));
  writeFileSync(casesPath, JSON.stringify(cases));
  const control = run("floor-rust", "floor-10k", 0, casesPath);
  const change = run("ceil-rust", "ceiling-10k", 1, casesPath);
  const bad = vectors.filter(([x, y]) => (x * y) % 10000 !== 0).length;
  if (control.counts.matched !== 10000 || change.counts.differences !== bad)
    throw Error("Unexpected differences in large run");
  const results = JSON.parse(
    readFileSync(join(dir, "ceiling-10k/report.json"), "utf8"),
  );
  results.rows.forEach((row, i) => {
    const [x, y] = vectors[i];
    if (row.result !== ((x * y) % 10000 === 0 ? "matched" : "different"))
      throw Error("Wrong verdict for fee-" + i);
  });
  console.log(
    "Checked each difference against the floor/ceiling rule. Open",
    join(dir, "ceiling-10k/report.html"),
  );
}
