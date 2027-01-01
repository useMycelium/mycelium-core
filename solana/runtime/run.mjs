import assert from "node:assert/strict";
import { createHash, randomInt } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  openSync,
  closeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import {
  createKeyPairSignerFromPrivateKeyBytes,
  AccountRole,
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
  compileTransaction,
  signTransaction,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
} from "@solana/kit";
import { referenceProgram } from "../reference.mjs";
import { cases, numberBytes, rpcError, evaluate, verify } from "./check.mjs";

assert.equal(
  process.argv.length,
  4,
  "Usage: node run.mjs NEW_OUTPUT VALIDATOR",
);
const output = resolve(process.argv[2]),
  liteOnly = process.argv[3] === "--lite",
  validator = resolve(process.argv[3]);
const run = (cmd, args) =>
  execFileSync(cmd, args, {
    encoding: "utf8",
    timeout: 120000,
    cwd: import.meta.dirname + "/../../lean-svm",
  });
if (!liteOnly) {
  const version = run(validator, ["--version"]).trim();
  assert.match(version, /^solana-test-validator 4\.2\.0 /);
}
assert.match(run("lean", ["--version"]), /version 4\.36\.0.*611c117/);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const system = "11111111111111111111111111111111";
const signer = (s) =>
  createKeyPairSignerFromPrivateKeyBytes(
    Buffer.from(sha("synthetic-only-mycelium-v050-" + s), "hex"),
  );
const payer = await signer("payer");
const programs = ["counter", "threshold"];
const addresses = await Promise.all(
  programs.map(async (p) => (await signer(p)).address),
);
const binaries = programs.map(referenceProgram);
const write = (p, d) =>
  writeFileSync(p, JSON.stringify(d, null, 2) + "\n", { flag: "wx" });
const wd = mkdtempSync(join(tmpdir(), "mycelium-local-"));
const port = randomInt(18000, 28000);
const args = [
  "--quiet",
  "--ledger",
  join(wd, "test-ledger"),
  "--bind-address",
  "127.0.0.1",
  "--rpc-port",
  String(port),
  "--faucet-port",
  String(port + 3),
  "--gossip-port",
  String(port + 5),
  "--mint",
  payer.address,
];
let proc;
const log = join(wd, "agave.log");
async function rpc(method, ...params) {
  assert(
    proc?.pid && proc.exitCode === null && !proc.signalCode,
    "Validator stopped",
  );
  const r = await fetch("http://127.0.0.1:" + port, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  const x = await r.json();
  assert(r.ok && "result" in x && !x.error, JSON.stringify(x));
  return x.result;
}
function account(key, owner, data) {
  const pubkey = key.address;
  const item = {
    lamports: 2000000,
    owner,
    data: [data.toString("base64"), "base64"],
    executable: false,
    rentEpoch: 0,
    space: data.length,
  };
  const file = join(wd, pubkey + ".json");
  write(file, { pubkey, account: item });
  args.push("--account", pubkey, file);
  return {
    address: pubkey,
    lamports: 2000000n,
    programAddress: owner,
    data,
    executable: false,
    space: BigInt(data.length),
  };
}
function snapshot(a) {
  assert(a);
  const data = Array.isArray(a.data)
    ? Buffer.from(a.data[0], "base64")
    : Buffer.from(a.data);
  return {
    owner: a.programAddress ?? a.owner,
    lamports: Number(a.lamports),
    hex: data.toString("hex"),
    executable: a.executable,
  };
}
async function fetchAccounts(keys) {
  const { value } = await rpc("getMultipleAccounts", keys, {
    encoding: "base64",
    commitment: "confirmed",
  });
  return { state: snapshot(value[0]), reviewer: snapshot(value[1]) };
}
function localError(r) {
  if (!(r instanceof FailedTransactionMetadata)) return "ok";
  const error = r.err();
  assert.equal(error.index, 0);
  const kind = error.err();
  if (Number.isInteger(kind.code)) return "custom:" + kind.code;
  // litesvm 1.6.4 InstructionErrorFieldless.InvalidInstructionData is enum value 2.
  if (kind === 2 || String(kind) === "InvalidInstructionData")
    return "builtin:InvalidInstructionData";
  throw Error(
    "Unexpected LiteSVM error " +
      String(kind) +
      " " +
      JSON.stringify(kind) +
      " " +
      r.toString(),
  );
}
async function execute(f) {
  const { input, keys, initial, expected, wrapping, instruction } = f;
  const ids = keys.map((k) => k.address);
  const start = { state: snapshot(initial[0]), reviewer: snapshot(initial[1]) };
  if (!liteOnly) assert.deepEqual(await fetchAccounts(ids), start);
  const vm = new LiteSVM().withSigverify(true);
  if (input.threshold !== undefined)
    vm.addProgram(instruction.programAddress, binaries[input.threshold]);
  vm.setAccount({
    address: payer.address,
    programAddress: system,
    lamports: 1000000000n,
    data: new Uint8Array(),
    space: 0n,
    executable: false,
  });
  for (const a of initial) vm.setAccount(a);
  const local = () => ({
    state: snapshot(vm.getAccount(ids[0])),
    reviewer: snapshot(vm.getAccount(ids[1])),
  });
  assert.deepEqual(local(), start);
  async function signed(blockhash) {
    let m = setTransactionMessageFeePayer(
      payer.address,
      createTransactionMessage({ version: "legacy" }),
    );
    m = setTransactionMessageLifetimeUsingBlockhash(
      { blockhash, lastValidBlockHeight: 999999n },
      m,
    );
    return signTransaction(
      [payer, ...keys].map((k) => k.keyPair),
      compileTransaction(
        appendTransactionMessageInstructions([instruction], m),
      ),
    );
  }
  const outcome = localError(
    vm.sendTransaction(await signed(vm.latestBlockhash())),
  );
  const lite = { outcome, ...local() };
  const row = {
    input,
    program: instruction.programAddress,
    accounts: ids,
    dataHex: instruction.data.toString("hex"),
    start,
    wrapping,
    expected,
    lite,
  };
  if (liteOnly) return row;
  const tx = await signed(
    (await rpc("getLatestBlockhash", { commitment: "confirmed" })).value
      .blockhash,
  );
  const sig = await rpc(
    "sendTransaction",
    getBase64EncodedWireTransaction(tx),
    { encoding: "base64", skipPreflight: true },
  );
  assert.equal(sig, getSignatureFromTransaction(tx));
  for (let i = 0; i < 120; i++) {
    const [s] = (await rpc("getSignatureStatuses", [sig])).value;
    if (["confirmed", "finalized"].includes(s?.confirmationStatus)) {
      const agave = { outcome: rpcError(s.err), ...(await fetchAccounts(ids)) };
      console.log(input.id, lite.outcome, agave.outcome, agave.state.hex);
      return { ...row, agave };
    }
    await delay(250);
  }
  throw Error("Unconfirmed transaction " + sig);
}
try {
  const model = readFileSync(
    new URL("../../lean-svm/Mycelium/Model.lean", import.meta.url),
    "utf8",
  );
  const driver = readFileSync(new URL("Predict.lean", import.meta.url), "utf8");
  const lean = join(wd, "Counter.lean");
  writeFileSync(lean, model + "\n" + driver);
  const decoded = cases.filter((c) => c.threshold !== undefined);
  const predictions = run("lean", [
    "--run",
    lean,
    ...decoded.map((c) =>
      [c.threshold, c.state, c.amount, c.version].join(","),
    ),
  ])
    .trim()
    .split("\n");
  assert.equal(predictions.length, decoded.length);
  for (const [i, bin] of binaries.entries()) {
    const file = join(wd, programs[i] + ".so");
    writeFileSync(file, bin);
    args.push("--bpf-program", addresses[i], file);
  }
  const fixtures = [];
  for (const [i, input] of cases.entries()) {
    const builtin = input.threshold === undefined;
    const keys = await Promise.all(
      ["state", "reviewer"].map((n) => signer(input.id + n)),
    );
    const owner = addresses[input.threshold ?? 0];
    const initial = [
      account(keys[0], owner, numberBytes(input.state)),
      account(keys[1], owner, Buffer.alloc(0)),
    ];
    const [original, value, outcome, post] = builtin
      ? [null, null, "builtin:InvalidInstructionData", input.state]
      : predictions[i].split(",");
    const wrapping = builtin
      ? null
      : { outcome: original, stateHex: numberBytes(value).toString("hex") };
    const expected = {
      outcome,
      state: {
        ...snapshot(initial[0]),
        hex: numberBytes(post).toString("hex"),
      },
      reviewer: snapshot(initial[1]),
    };
    const instruction = {
      programAddress: builtin ? system : owner,
      accounts: keys.map((k, j) => ({
        address: k.address,
        role: j ? AccountRole.READONLY_SIGNER : AccountRole.WRITABLE_SIGNER,
      })),
      data: builtin
        ? Buffer.from([255])
        : Buffer.concat([
            numberBytes(input.amount),
            Buffer.from([input.version]),
          ]),
    };
    fixtures.push({ input, keys, initial, expected, wrapping, instruction });
  }
  // A fresh checkout may lack reports/. Keep the final directory exclusive.
  mkdirSync(dirname(output), { recursive: true });
  mkdirSync(output);
  if (!liteOnly) {
    const fd = openSync(log, "w");
    proc = spawn(validator, args, {
      cwd: wd,
      stdio: ["ignore", fd, fd],
      env: { ...process.env, HOME: wd, RAYON_NUM_THREADS: "2" },
    });
    closeSync(fd);
    for (let i = 0; i < 180; i++) {
      await delay(500);
      assert(
        proc.exitCode === null && !proc.signalCode,
        "Agave startup failed",
      );
      try {
        if ((await rpc("getHealth")) === "ok") break;
      } catch {}
    }
    assert.equal((await rpc("getVersion"))["solana-core"], "4.2.0");
  }
  const rows = [];
  for (const f of fixtures) rows.push(await execute(f));
  const meta = {
    lean: "4.36.0",
    lite: "1.6.4",
    modelSha256: sha(model),
    driverSha256: sha(driver),
    binaries: binaries.map(sha),
  };
  if (liteOnly) {
    for (const r of rows) assert.deepEqual(r.expected, r.lite);
    write(join(output, "lite.json"), { ...meta, rows });
    console.log("Lean and LiteSVM only. No Agave observations.");
  } else {
    const { failures, witnesses, modelGaps } = evaluate(rows);
    const report = {
      schema: "mycelium-counter-v1",
      agave: "4.2.0",
      ...meta,
      rows,
      failures,
      witnesses,
      modelGaps,
    };
    write(join(output, "results.json"), report);
    write(join(output, "counterexamples.json"), {
      failures,
      witnesses,
      modelGaps,
    });
    verify(rows);
    assert.deepEqual(
      { ...meta, rows: rows.map(({ agave, ...row }) => row) },
      JSON.parse(readFileSync(new URL("./lite.json", import.meta.url))),
    );
    console.log(
      "PASS · 12 checked predictions, 2 original model differences, 1 System Program control, 1 intentional threshold difference.",
    );
  }
} catch (e) {
  try {
    console.error(readFileSync(log, "utf8").slice(-1000));
  } catch {}
  try {
    console.error(
      readFileSync(join(wd, "test-ledger", "validator.log"), "utf8").slice(
        -1600,
      ),
    );
  } catch {}
  throw e;
} finally {
  if (proc?.pid && proc.exitCode === null && !proc.signalCode) {
    proc.kill("SIGTERM");
    const timer = setTimeout(() => proc.kill("SIGKILL"), 5000);
    await new Promise((done) => proc.once("exit", done));
    clearTimeout(timer);
  }
  rmSync(wd, { recursive: true, force: true });
}
