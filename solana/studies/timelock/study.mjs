import { compiler, profiles } from "../../optimize/source/compiler.mjs";
import { digest } from "../../fixtures.mjs";
import { compare } from "../../compare.mjs";
import { fixture, checkBuild } from "./fixture.mjs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
export const options = [
  ...profiles,
  ...[
    ["thin", "3", "thin"],
    ["fat2", "2", "fat"],
    ["fatS", "s", "fat"],
    ["fatZ", "z", "fat"],
  ].map(([name, opt, lto]) => [
    name,
    { OPT_LEVEL: opt, CODEGEN_UNITS: "1", LTO: lto },
  ]),
];
export function judge(control, arm) {
  assert.equal(control.length, 1003);
  assert.equal(arm.length, control.length);
  let higher = 0;
  for (let i = 0; i < arm.length; i++) {
    assert(
      Number.isSafeInteger(arm[i]) &&
        arm[i] > 0 &&
        Number.isSafeInteger(control[i]) &&
        control[i] > 0,
    );
    if (arm[i] > control[i]) higher++;
  }
  const mean = (v) => v.slice(0, 1000).reduce((a, b) => a + b, 0) / 1000;
  const success = mean(arm);
  const [zero, vault, proposal] = arm.slice(-3);
  return {
    success,
    zero,
    vault,
    proposal,
    higher,
    eligible: higher === 0 && success < mean(control),
  };
}
export async function measure(load, out) {
  const f = fixture();
  const save = (file, body) =>
    writeFileSync(
      join(out, file),
      typeof body === "string" || Buffer.isBuffer(body)
        ? body
        : JSON.stringify(body, null, 2) + "\n",
      { flag: "wx" },
    );
  save("cases.json", f);
  const builds = [],
    unique = new Map();
  let base, control;
  for (const [label, settings] of options) {
    const bin = load(label, settings);
    assert.equal(bin.readUInt32LE(48), 3);
    const hash = digest(bin);
    if (unique.has(hash)) {
      unique.get(hash).profiles.push(label);
      continue;
    }
    base ??= bin;
    const { report, alias } = await checkBuild(base, bin, f);
    assert.equal(report.rows.length, 1001);
    const costs = report.rows
      .map((x) => x.after.cu)
      .concat(alias.map((x) => x.cu));
    control ??= costs;
    assert.deepEqual(
      report.rows.map((x) => x.before.cu),
      control.slice(0, 1001),
    );
    const row = {
      label,
      profiles: [label],
      sha256: hash,
      bytes: bin.length,
      settings,
      ...judge(control, costs),
    };
    unique.set(hash, row);
    builds.push(row);
    save(label + ".so", bin);
    save(label + ".json", { report, alias });
  }
  const probe = { ...f, cases: [{ name: "wrong-length", dataHex: "01" }] };
  const diagnostic = compare(base, base, Buffer.from(JSON.stringify(probe)))
    .report.rows[0].before;
  assert.equal(diagnostic.outcome, "runtime-error");
  assert.match(diagnostic.error, /InvalidInstructionData/);
  const best =
    builds
      .filter((x) => x.eligible)
      .sort((a, b) => a.success - b.success || a.bytes - b.bytes)[0] ??
    builds[0];
  const summary = {
    study: "propose_withdraw",
    upstream: "dbda10716155e8a00ca2023d8660c32035bf17c4",
    toolchain: "v1.57",
    target: "sbpfv3-solana-solana",
    settings: options,
    successes: 1000,
    expectedErrors: 3,
    diagnostic,
    builds,
    selected: best.label,
    delta: builds[0].success - best.success,
  };
  save("summary.json", summary);
  console.table(
    builds.map(
      ({ label, success, zero, vault, proposal, higher, eligible, bytes }) => ({
        label,
        success,
        zero,
        vault,
        proposal,
        higher,
        eligible,
        bytes,
      }),
    ),
  );
  console.log(
    "Selected",
    best.label,
    "·",
    summary.delta,
    "CU saved per success on this fixture",
  );
  console.log(
    "Per binary · 1,000 successes, 1 zero amount and 2 signed invalid destinations. Verified post-state.",
  );
  return summary;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  assert.equal(process.versions.node.split(".")[0], "24");
  assert.equal(
    process.argv.length,
    4,
    "Provide program/Cargo.toml and new report directory",
  );
  const out = resolve(process.argv[3]);
  mkdirSync(out);
  const tmp = mkdtempSync(join(tmpdir(), "mycelium-build-"));
  try {
    const c = compiler(
      process.argv[2],
      tmp,
      process.env.MYCELIUM_PLATFORM_TOOLS, true,
    );
    writeFileSync(
      join(out, "compiler.json"),
      JSON.stringify(c.provenance, null, 2),
    );
    const result = await measure(c.build, out);
    c.unchanged();
    const ref = JSON.parse(
      readFileSync(new URL("./reference.json", import.meta.url)),
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(result)),
      ref,
      "Compiler or replay output differs. Review summary.json before using results.",
    );
    console.log(
      "PASS · Timelock binary hashes, errors and measurements reproduced.",
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
