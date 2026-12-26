// Public NIST example vectors only. Never accepts private application keys.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { arch, platform, cpus } from "node:os";
import * as c from "node:crypto";
import { performance } from "node:perf_hooks";
const manifest = JSON.parse(
  await readFile(new URL("./vectors.json", import.meta.url)),
);
const root =
  "https://raw.githubusercontent.com/usnistgov/ACVP-Server/" +
  manifest.commit +
  "/gen-val/json-files/";
const hex = (x) => Buffer.from(x, "hex");
const rounds = Number(process.env.MYC_ROUNDS ?? 1000);
assert(Number.isInteger(rounds) && rounds >= 100 && rounds <= 100000);
const data = {};
async function remote(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      assert(response.ok, "NIST examples HTTP " + response.status);
      return Buffer.from(await response.arrayBuffer());
    } catch (e) {
      if (i === 2) throw e;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (i + 1)));
    }
  }
}
for (const [name, hash] of Object.entries(manifest.files)) {
  const body = process.env.MYC_ACVP_DIR
    ? await readFile(join(process.env.MYC_ACVP_DIR, name))
    : await remote(
        root + name.replace(/-(prompt|expectedResults)\.json$/, "/$1.json"),
      );
  assert.equal(
    c.hash("sha256", body, "hex"),
    hash,
    "Unexpected NIST file " + name,
  );
  data[name] = JSON.parse(body);
}
// Convert published raw keys and seeds to the DER containers accepted by Node/OpenSSL.
function der(tag, body) {
  const n = body.length;
  assert(n < 65536);
  return Buffer.concat([
    Buffer.from(
      n < 128
        ? [tag, n]
        : n < 256
          ? [tag, 129, n]
          : [tag, 130, n >> 8, n & 255],
    ),
    body,
  ]);
}
const seq = (...parts) => der(48, Buffer.concat(parts));
const oid = (suffix) => seq(der(6, hex("60864801650304" + suffix)));
const secret = (alg, bytes, seed) =>
  c.createPrivateKey({
    type: "pkcs8",
    format: "der",
    key: seq(hex("020100"), alg, der(4, der(seed ? 128 : 4, bytes))),
  });
const pub = (alg, bytes) =>
  seq(alg, der(3, Buffer.concat([Buffer.of(0), bytes])));
const inputs = [
  "ML-KEM-512",
  "ML-KEM-768",
  "ML-KEM-1024",
  "ML-DSA-44",
  "ML-DSA-65",
  "ML-DSA-87",
];
const rows = [],
  cases = [];
const measure = (fn) => {
  for (let i = 0; i < 50; i++) fn();
  const samples = [];
  for (let i = 0; i < rounds; i++) {
    const t = performance.now();
    fn();
    samples.push((performance.now() - t) * 1000);
  }
  samples.sort((a, b) => a - b);
  const at = (p) => Number(samples[Math.ceil(p * rounds) - 1].toFixed(3));
  return { p50: at(0.5), p95: at(0.95) };
};
for (const [index, set] of inputs.entries()) {
  const kem = index < 3;
  const alg = oid(["0401", "0402", "0403", "0311", "0312", "0313"][index]);
  function run(suite, accept, check, count) {
    const tests = data[suite + "-prompt.json"].testGroups.filter(
      (g) => g.parameterSet === set && accept(g),
    );
    const answers = data[suite + "-expectedResults.json"].testGroups;
    assert.equal(tests.length, 1);
    const { tgId, tests: group } = tests[0];
    const expected = answers.find((g) => g.tgId === tgId).tests;
    assert.equal(group.length, count);
    assert.equal(expected.length, count);
    for (const input of group) {
      const result = expected.find((r) => r.tcId === input.tcId);
      const label = suite + " group " + tgId + " case " + input.tcId;
      assert(result, label);
      assert(check(input, result), label + " did not match");
      cases.push({
        set,
        suite,
        tgId,
        tcId: input.tcId,
        expected: result.testPassed ?? "exact bytes",
        matched: true,
      });
    }
  }
  run(
    kem ? "ML-KEM-keyGen-FIPS203" : "ML-DSA-keyGen-FIPS204",
    () => true,
    (t, r) => {
      const key = secret(alg, hex(kem ? t.d + t.z : t.seed), true);
      const actual = c
        .createPublicKey(key)
        .export({ type: "spki", format: "der" });
      return actual.equals(pub(alg, hex(kem ? r.ek : r.pk)));
    },
    25,
  );
  if (kem) {
    run(
      "ML-KEM-encapDecap-FIPS203",
      (g) => g.function === "decapsulation",
      (t, r) =>
        c.decapsulate(secret(alg, hex(t.dk), false), hex(t.c)).equals(hex(r.k)),
      10,
    );
  } else {
    run(
      "ML-DSA-sigVer-FIPS204",
      (g) => g.signatureInterface === "external" && g.preHash === "pure",
      (t, r) =>
        c.verify(
          null,
          hex(t.message),
          {
            type: "spki",
            format: "der",
            key: pub(alg, hex(t.pk)),
            context: hex(t.context),
          },
          hex(t.signature),
        ) === r.testPassed,
      15,
    );
  }
  const generate = () => c.generateKeyPairSync(set.toLowerCase());
  const { privateKey, publicKey } = generate();
  const msg = Buffer.alloc(1024, 65);
  const first = kem
    ? () => c.encapsulate(publicKey)
    : () => c.sign(null, msg, privateKey);
  const sample = first();
  const second = kem
    ? () => c.decapsulate(privateKey, sample.ciphertext)
    : () => c.verify(null, msg, publicKey, sample);
  if (kem) assert(second().equals(sample.sharedKey));
  else assert(second());
  const row = {
    set,
    matched: cases.filter((x) => x.set === set).length,
    bytes: kem ? sample.ciphertext.length : sample.length,
    timing: {
      keygen: measure(generate),
      [kem ? "encapsulate" : "sign"]: measure(first),
      [kem ? "decapsulate" : "verify"]: measure(second),
    },
  };
  rows.push(row);
  console.log(set, row.matched, "matched", JSON.stringify(row.timing));
}
assert.equal(cases.length, 225);
const report = {
  schema: 1,
  acvp: manifest.commit,
  node: process.version,
  openssl: process.versions.openssl,
  host: [platform(), arch(), cpus()[0]?.model ?? "unknown"].join(" / "),
  rounds,
  warmup: 50,
  messageBytes: 1024,
  unit: "microseconds",
  rows,
  matched: cases.length,
  cases,
};
await writeFile(
  process.argv[2] ?? "pq-report.json",
  JSON.stringify(report, null, 2) + "\n",
);
if (process.env.GITHUB_STEP_SUMMARY) {
  const table = rows
    .map(
      (r) =>
        "| " +
        r.set +
        " | " +
        r.matched +
        " | " +
        Object.entries(r.timing)
          .map(([k, v]) => k + " " + v.p50 + " / " + v.p95)
          .join(" · ") +
        " |",
    )
    .join("\n");
  await writeFile(
    process.env.GITHUB_STEP_SUMMARY,
    "## Post-quantum checks\n\n225 NIST example cases matched. " +
      rounds +
      " timed calls per operation. No certification or speed threshold.\n\n| Parameter set | Cases | p50 / p95 (µs) |\n|---|---|---|\n" +
      table +
      "\n",
    { flag: "a" },
  );
}
