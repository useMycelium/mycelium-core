import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fixtures } from "../../behavior.mjs";
import { digest, check, read, readProgram } from "../../fixtures.mjs";
import { specialize } from "../fee.mjs";
import { evaluate } from "../source/source.mjs";
import { compiler } from "../source/compiler.mjs";
import { example, oracle } from "../source/demo.mjs";
import { measure } from "./measure.mjs";
import { page, advisory } from "./view.mjs";

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const put = (p, b) => writeFileSync(p, b, { mode: 0o600, flag: "wx" });
const json = (x) => JSON.stringify(x, null, 2) + "\n";
export function languages(n = 1000) {
  const [ok, bad] = fixtures("calc", n, 2);
  const raw = Buffer.from(
    JSON.stringify({ ...ok, cases: [...ok.cases, ...bad.cases] }),
  );
  const get = (p) =>
    readProgram(path("../../../examples/behavior/" + p + ".so"));
  const rust = get("floor-rs");
  const crust = Buffer.from(
    readFileSync(
      path("../../../examples/crust/fee_floor.so.b64"),
      "utf8",
    ).trim(),
    "base64",
  );
  const builds = [
    ["rust.so", rust],
    ["Rootbit", get("floor-root")],
    ["Rattle", get("floor-rt")],
    ["Crust", crust],
    ["Mycelium sBPF", specialize(rust)],
  ].map(([label, data]) => ({ label, data }));
  return { raw, builds };
}
export function create(out, mode, rounds = 11, manifest, fixture) {
  check(!existsSync(out), "Use a new report directory");
  check(
    ["languages", "demo", "optimize"].includes(mode),
    "Choose demo, languages or optimize",
  );
  check(
    Number.isInteger(rounds) && rounds >= 1 && rounds <= 31,
    "Use 1 to 31 rounds",
  );
  let raw, builds, source;
  if (mode === "languages") {
    ({ raw, builds } = languages());
    mkdirSync(out, { mode: 0o700 });
    put(join(out, "cases.json"), raw);
  } else {
    const demo = mode === "demo";
    if (demo) manifest = path("../source/example/Cargo.toml");
    else if (statSync(manifest).isDirectory())
      manifest = join(manifest, "Cargo.toml");
    raw = demo ? Buffer.from(json(example(1000))) : read(fixture);
    const temp = mkdtempSync(join(tmpdir(), "myc-perf-"));
    try {
      const tool = compiler(
        resolve(manifest),
        temp,
        process.env.MYCELIUM_PLATFORM_TOOLS,
      );
      source = evaluate(out, raw, tool, demo ? oracle : undefined, true);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
    builds = source.profiles
      .filter((p) => !p.duplicate)
      .map((p) => {
        const data = readProgram(join(out, "builds", p.label));
        check(digest(data) === p.sha256, "Binary changed since replay");
        return { label: p.label, data, options: p.options };
      });
  }
  const { samples, ...result } = measure(
    builds,
    raw,
    rounds,
    mode === "demo" ? oracle : undefined,
  );
  if (source)
    check(
      result.goals.compute === source.selected.label,
      "Compute selection changed between replays",
    );
  result.mode = mode;
  result.coreVersion = JSON.parse(readFileSync(path("../../../package.json"), "utf8")).version;
  result.profiles = source?.profiles;
  result.compiler = source?.compiler;
  result.sampleCount = samples.length;
  const csv =
    "round,case_index,build_index,position,nanoseconds\n" +
    samples.map((s) => s.join(",")).join("\n") +
    "\n";
  result.samplesSha256 = digest(csv);
  put(join(out, "samples.csv"), csv);
  put(join(out, "performance.json"), json(result));
  put(join(out, "performance.html"), page(result));
  put(join(out, "review.md"), advisory(result));
  console.table(
    result.rows.map((r) => ({
      build: r.label,
      CU: +r.success.mean.toFixed(3),
      peakCU: r.success.max,
      errorCU: +r.reject.mean.toFixed(3),
      median_us: +r.time.success.p50.toFixed(3),
      p95_us: +r.time.success.p95.toFixed(3),
      bytes: r.bytes,
      changed: r.changed,
      higher: r.increases,
    })),
  );
  console.log("Goals (Rust means retain)", result.goals);
  console.log(
    result.sampleCount,
    "timed local simulations. Signature checks disabled.",
  );
  console.log("Report", resolve(out, "performance.html"));
  return result;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const [mode, out, rounds = "11", manifest, fixture, ...extra] =
      process.argv.slice(2);
    check(
      out &&
        !extra.length &&
        (mode === "optimize" ? manifest && fixture : !manifest && !fixture),
      "node solana/optimize/perf/run.mjs demo|languages NEW_DIR [ROUNDS] or optimize NEW_DIR ROUNDS MANIFEST CASES",
    );
    create(out, mode, Number(rounds), manifest, fixture);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
