import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { read, readProgram, check } from "./fixtures.mjs";
import { compare } from "./compare.mjs";
import { html } from "./report.mjs";

function run([before, after, ...args]) {
  const opts = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i],
      v = args[i + 1];
    check(
      ["--fixtures", "--out", "--max-cu-increase"].includes(k) &&
        !opts.has(k) &&
        v &&
        !v.startsWith("--"),
      "Unknown, duplicate or incomplete option " + k,
    );
    opts.set(k, v);
  }
  check(
    before && after && opts.has("--fixtures") && opts.has("--out"),
    "Expected before.so after.so --fixtures cases.json --out NEW_DIR [--max-cu-increase PERCENT]",
  );
  const dir = resolve(opts.get("--out"));
  check(
    !existsSync(dir),
    "Output already exists. Choose a new --out directory.",
  );
  const limit = opts.get("--max-cu-increase");
  check(
    limit === undefined || /^\d{1,6}(\.\d{1,4})?$/.test(limit),
    "Use a nonnegative percentage such as 5",
  );
  const raw = read(opts.get("--fixtures"));
  const { report, replay } = compare(
    readProgram(before),
    readProgram(after),
    raw,
    limit === undefined ? null : Number(limit),
  );
  mkdirSync(resolve(dir, ".."), { recursive: true });
  mkdirSync(dir, { mode: 0o700 });
  const save = (name, data) =>
    writeFileSync(resolve(dir, name), data, { mode: 0o600, flag: "wx" });
  save("report.json", JSON.stringify(report, null, 2) + "\n");
  save("report.html", html(report));
  save("fixtures.json", raw);
  if (replay) save("replay.json", JSON.stringify(replay, null, 2) + "\n");
  const { status, counts, matchedCU, firstFailure } = report;
  console.log(
    JSON.stringify({
      status,
      counts,
      matchedCU,
      firstFailure,
      report: resolve(dir, "report.json"),
    }),
  );
  return status === "sampled-match" ? 0 : status === "inconclusive" ? 2 : 1;
}
try {
  process.exitCode = run(process.argv.slice(2));
} catch (e) {
  console.error(JSON.stringify({ status: "error", detail: e.message }));
  process.exitCode = 2;
}
