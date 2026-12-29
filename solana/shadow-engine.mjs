// Optional cross-check. The existing comparator remains authoritative.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  openSync,
  closeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compare } from "./compare.mjs";
import { parseFixture, check, digest } from "./fixtures.mjs";
import { AccountRole } from "@solana/kit";
const nativePath = fileURLToPath(
  new URL("./native/target/release/mycelium-replay", import.meta.url),
);
const fields = [
  "matched",
  "expectedRejections",
  "differences",
  "inconclusive",
  "overBudget",
];
const hex = (data) => Buffer.from(data).toString("hex");
const encode = (obj) => Buffer.from(JSON.stringify(obj));
function observation(x) {
  if (x.outcome === "rejected") return ["rejected", x.cu, x.code];
  check(
    x.outcome === "success",
    "Runtime error in JS simulation, parity unavailable",
  );
  const ret = x.returnData;
  const accounts = x.accounts.map((a) => [
    a.address,
    a.owner,
    a.lamports,
    a.executable,
    digest(a.data),
  ]);
  return [
    "success",
    x.cu,
    [ret ? [ret.program, digest(Buffer.from(ret.hex, "hex"))] : null, accounts],
  ];
}
export function compareRows(native, js, request, counts) {
  check(
    native.version === 1 &&
      native.request === request &&
      Number.isFinite(native.elapsedMs) &&
      native.elapsedMs >= 0,
    "Wrong native response or request",
  );
  check(
    Array.isArray(native.rows) &&
      native.rows.length === js.length &&
      js.length > 0,
    "Missing native case",
  );
  const index = js.findIndex((hash, i) => hash !== native.rows[i]);
  if (index !== -1) return index;
  check(
    JSON.stringify(native.counts) ===
      JSON.stringify(fields.map((k) => counts[k])),
    "Count mismatch",
  );
  return null;
}
// Use a private, unlinked stdin file so the native reader can run while
// the main JS thread is busy simulating. No inherited tokens or RPC settings.
function runNative(input) {
  const dir = mkdtempSync(join(tmpdir(), "mycelium-shadow-"));
  const path = join(dir, "request");
  let fd;
  try {
    writeFileSync(path, input, { flag: "wx", mode: 0o600 });
    fd = openSync(path, "r");
    return new Promise((resolve, reject) => {
      const child = spawn(nativePath, [], {
        stdio: [fd, "pipe", "pipe"],
        timeout: 180000,
        killSignal: "SIGKILL",
        env: { LANG: "C" },
      });
      let stdout = "",
        stderr = "";
      child.on("error", reject);
      child.stdout.setEncoding("utf8").on("data", (s) => {
        if (stdout.length + s.length > 2 * 1024 * 1024) {
          child.kill("SIGKILL");
          reject(new Error("Oversized native response"));
        } else stdout += s;
      });
      child.stderr.setEncoding("utf8").on("data", (s) => {
        stderr = (stderr + s).slice(0, 320);
      });
      child.on("close", (code, signal) => {
        if (code !== 0)
          return reject(
            new Error("Native worker failed: " + (stderr || signal || code)),
          );
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error("Malformed native response"));
        }
      });
    });
  } finally {
    if (fd !== undefined) closeSync(fd);
    rmSync(dir, { recursive: true, force: true });
  }
}
export async function shadow(before, after, raw, budget = null) {
  check(
    budget === null ||
      (Number.isFinite(budget) && budget >= 0 && budget <= 1000),
    "Invalid CU cap",
  );
  const body = JSON.parse(raw.toString("utf8"));
  const f = parseFixture(body);
  const job = encode({
    version: 1,
    program: f.program,
    left: hex(before),
    right: hex(after),
    budget,
    accounts: f.accounts.map(({ address, role, state }) =>
      state
        ? {
            address,
            owner: state.programAddress,
            lamports: String(state.lamports),
            data: hex(state.data),
            signer: [
              AccountRole.WRITABLE_SIGNER,
              AccountRole.READONLY_SIGNER,
            ].includes(role),
            writable: [
              AccountRole.WRITABLE_SIGNER,
              AccountRole.WRITABLE,
            ].includes(role),
          }
        : { address, builtin: true },
    ),
    cases: f.cases.map((c) => ({ data: hex(c.data), expect: c.expected })),
  });
  check(job.length <= 40 * 1024 * 1024, "Native request too large");
  const rows = [];
  const started = performance.now();
  const [native, js] = await Promise.allSettled([
    runNative(job),
    Promise.resolve().then(() => {
      const start = performance.now();
      const { report } = compare(
        before,
        after,
        raw,
        budget,
        (i, c, a, b, row) => {
          rows.push(
            digest(
              encode([
                i,
                hex(c.data),
                c.expected,
                observation(a),
                observation(b),
                row.result,
                row.overBudget,
              ]),
            ),
          );
        },
      );
      return { report, ms: performance.now() - start };
    }),
  ]);
  if (js.status === "rejected") throw js.reason;
  if (native.status === "rejected") throw native.reason;
  const { report, ms } = js.value;
  const request = digest(job);
  const bad = compareRows(native.value, rows, request, report.counts);
  const first = report.firstFailure;
  const result = {
    parity: bad === null,
    behavior: report.status,
    counts: report.counts,
    request,
    base: digest(before),
    candidate: digest(after),
    fixtures: digest(raw),
    jsDigest: digest(rows.join("")),
    nativeDigest: digest(native.value.rows.join("")),
    jsMs: ms,
    nativeMs: native.value.elapsedMs,
    wallMs: performance.now() - started,
    first: first
      ? { ...first, input: body.cases.find((c) => c.name === first.name) }
      : null,
  };
  if (bad !== null)
    result.disagreement = {
      index: bad,
      input: body.cases[bad],
      js: rows[bad],
      native: native.value.rows[bad],
      replay: { ...body, cases: [body.cases[bad]] },
    };
  return result;
}
