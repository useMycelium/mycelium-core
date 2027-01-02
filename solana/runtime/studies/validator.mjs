import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  openSync,
  closeSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import {
  getAddressCodec,
  getSignatureFromTransaction,
  getBase64EncodedWireTransaction,
} from "@solana/kit";
import { payer, snapshot, sha } from "./cases.mjs";
import { loader } from "../../studies/token/study.mjs";
import { rpcError } from "../check.mjs";
export function parseError(err) {
  if (err === null) return ["ok", null];
  const [i, kind] = err.InstructionError;
  assert(Number.isSafeInteger(i) && i >= 0);
  return [rpcError({ InstructionError: [0, kind] }), i];
}
export async function withValidator(bin, images, initial, execute) {
  assert.match(
    execFileSync(bin, ["--version"], { encoding: "utf8" }),
    /^solana-test-validator 4\.2\.0 /,
  );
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
  async function read(keys, slot = 0) {
    const result = await rpc("getMultipleAccounts", keys, {
      encoding: "base64",
      commitment: "confirmed",
      minContextSlot: slot,
    });
    assert(result.context.slot >= slot);
    return result.value.map(snapshot);
  }
  async function send(sign) {
    const tx = await sign(
      (await rpc("getLatestBlockhash", { commitment: "confirmed" })).value
        .blockhash,
    );
    const sig = await rpc(
      "sendTransaction",
      getBase64EncodedWireTransaction(tx),
      { encoding: "base64", skipPreflight: true, maxRetries: 5 },
    );
    assert.equal(sig, getSignatureFromTransaction(tx));
    for (let i = 0; i < 150; i++) {
      const [s] = (await rpc("getSignatureStatuses", [sig])).value;
      if (["confirmed", "finalized"].includes(s?.confirmationStatus)) {
        assert(Number.isSafeInteger(s.slot) && s.slot > 0);
        return { sig, slot: s.slot, result: parseError(s.err) };
      }
      await delay(250);
    }
    throw Error("Unconfirmed transaction " + sig);
  }
  async function timestamp(slot) {
    for (let i = 0; i < 70; i++) {
      try {
        const time = await rpc("getBlockTime", slot);
        if (Number.isSafeInteger(time) && time > 0) return time;
      } catch (e) {
        if (i === 69) throw e;
      }
      await delay(500);
    }
    throw Error("Missing block time");
  }
  try {
    for (const a of initial) {
      const file = join(wd, a.address + ".json");
      writeFileSync(
        file,
        JSON.stringify({
          pubkey: a.address,
          account: {
            owner: a.programAddress,
            lamports: Number(a.lamports),
            executable: false,
            rentEpoch: 0,
            space: a.data.length,
            data: [a.data.toString("base64"), "base64"],
          },
        }),
      );
      args.push("--account", a.address, file);
    }
    for (const [id, bytes] of images) {
      const file = join(wd, id + ".so");
      writeFileSync(file, bytes);
      args.push("--bpf-program", id, file);
    }
    const fd = openSync(log, "w");
    try {
      proc = spawn(bin, args, {
        cwd: wd,
        stdio: ["ignore", fd, fd],
        env: { ...process.env, HOME: wd, RAYON_NUM_THREADS: "2" },
      });
    } finally {
      closeSync(fd);
    }
    let ready = false;
    for (let i = 0; i < 180; i++) {
      await delay(500);
      assert(
        proc.exitCode === null && !proc.signalCode,
        "Agave startup failed",
      );
      try {
        if ((await rpc("getHealth")) === "ok") {
          ready = true;
          break;
        }
      } catch {}
    }
    assert(ready, "Validator timeout");
    assert.equal((await rpc("getVersion"))["solana-core"], "4.2.0");
    for (const [id, bytes] of images) {
      const [program] = await read([id]);
      assert(program.executable);
      let code = Buffer.from(program.hex, "hex");
      if (program.owner === loader) {
        assert.equal(code.readUInt32LE(), 2);
        const [pd] = await read([getAddressCodec().decode(code.subarray(4))]);
        assert.equal(pd.owner, loader);
        code = Buffer.from(pd.hex, "hex");
        assert.equal(code.readUInt32LE(), 3);
        code = code.subarray(45);
      }
      assert.equal(sha(code), sha(bytes), "Validator program image " + id);
    }
    return await execute({ read, send, timestamp });
  } catch (e) {
    for (const path of [log, join(wd, "test-ledger", "validator.log")]) {
      try {
        console.error(readFileSync(path, "utf8").slice(-1400));
      } catch {}
    }
    throw e;
  } finally {
    if (proc?.pid && proc.exitCode === null && !proc.signalCode) {
      const done = new Promise((resolve) => proc.once("exit", resolve));
      proc.kill("SIGTERM");
      const timeout = setTimeout(() => proc.kill("SIGKILL"), 5000);
      await done;
      clearTimeout(timeout);
    }
    rmSync(wd, { recursive: true, force: true });
  }
}
