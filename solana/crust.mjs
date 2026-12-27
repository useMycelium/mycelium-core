import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { diff, fixtures } from "./behavior.mjs";
import { compare } from "./compare.mjs";
import { digest } from "./fixtures.mjs";
import { referenceProgram } from "./reference.mjs";

const pins = {
  fee_floor: {
    bytes: 544,
    sha256: "2fa051a40664346288b138bdb0af32311cd6e55bd2e246b59377e509e84b6a07",
    source: "12d68c032920eb708a88958bd6ab2982bd6d9b897bd6b20deb27c2f908d9b6e1",
  },
  fee_ceil: {
    bytes: 552,
    sha256: "7d0db31cc5127351a12bb637850a74946fcdfc2b4696f0b4db470f563a8ea4e7",
    source: "928cef668bf82e25473c25d4700cc7da90eb702971a391e4186f2385b5b128e6",
  },
};
export function crustProgram(name) {
  assert.ok(Object.hasOwn(pins, name));
  const read = (ext) =>
    readFileSync(
      new URL("../examples/crust/" + name + ext, import.meta.url),
      "utf8",
    ).replaceAll("\r\n", "\n");
  const elf = Buffer.from(read(".so.b64").trim(), "base64");
  assert.equal(digest(read(".crust")), pins[name].source);
  assert.equal(digest(elf), pins[name].sha256);
  return elf;
}

export function demo(n = 128) {
  const floor = crustProgram("fee_floor"),
    ceil = crustProgram("fee_ceil");
  const [valid, guards] = fixtures("crust-calc", n);
  const run = (a, b, suite) =>
    compare(a, b, Buffer.from(JSON.stringify(suite))).report;
  // Compare positive inputs separately. Each implementation has its own rejection contract.
  const costs = {};
  for (const [key, bytes, code] of [
    ["rootbit", referenceProgram("floor-root"), 13],
    ["rattlec", referenceProgram("floor-rt"), 2],
    ["rust", referenceProgram("floor-rs"), 2],
    ["crust", floor, null],
  ]) {
    const r = run(bytes, floor, valid);
    assert.equal(r.counts.matched, n);
    const g = run(
      bytes,
      bytes,
      code === null ? guards : fixtures("calc", n, code)[1],
    );
    assert.equal(g.counts.expectedRejections, 8);
    costs[key] = r.matchedCU.before.mean;
  }
  const probe = {
    ...valid,
    cases: [{ name: "334-cents", u64le: ["334", "30", "1", "0"] }],
  };
  const change = run(floor, ceil, probe).firstFailure.changes.find(
    (c) => c.field === "data",
  );
  assert.equal(change.before.u64le, "1");
  assert.equal(change.after.u64le, "2");
  const regression = diff(floor, ceil, { profile: "crust-calc", samples: n });
  assert.equal(regression.status, "different");
  assert.equal(regression.counts.expectedRejections, 8);
  return {
    samplesPerLanguage: n,
    meanSuccessfulCU: costs,
    guardChecks: 32,
    rounding: {
      cents: 334,
      bps: 30,
      before: 1,
      after: 2,
      differences: regression.counts.differences,
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  console.log(JSON.stringify(demo(Number(process.argv[2] ?? 128)), null, 2));
