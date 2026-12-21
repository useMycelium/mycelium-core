import { address, AccountRole } from "@solana/kit";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

export const digest = (data) => createHash("sha256").update(data).digest("hex");
export const payer = "6URwbPipuA4MJLG7LCRRZuWnms3JZ9cRG3z9indXWz8G";
export function check(ok, message) {
  if (!ok) throw new Error(message);
}
export function read(path, max = 4 * 1024 * 1024) {
  const s = statSync(path);
  check(
    s.isFile() && s.size > 0 && s.size <= max,
    "Expected a nonempty file of at most " + max + " bytes at " + path,
  );
  const raw = readFileSync(path);
  check(raw.length === s.size, "Input changed during read");
  return raw;
}
export function readProgram(path) {
  const b = read(path);
  check(
    b.length >= 64 &&
      b.subarray(0, 6).toString("hex") === "7f454c460201" &&
      [247, 263].includes(b.readUInt16LE(18)),
    "Expected a 64-bit little-endian Solana sBPF ELF at " + path,
  );
  return b;
}
function keys(o, allowed, what) {
  check(
    o &&
      typeof o === "object" &&
      !Array.isArray(o) &&
      Object.keys(o).every((k) => allowed.includes(k)),
    "Unknown or invalid " + what + " field",
  );
}
function uint(s) {
  check(
    typeof s === "string" &&
      /^(0|[1-9][0-9]{0,19})$/.test(s) &&
      BigInt(s) <= 18446744073709551615n,
    "Use decimal strings within the u64 range",
  );
  return BigInt(s);
}
function hex(s, max) {
  check(
    typeof s === "string" &&
      s.length <= 2 * max &&
      s.length % 2 === 0 &&
      /^[0-9a-fA-F]*$/.test(s),
    "Invalid or oversized hex data",
  );
  return Buffer.from(s, "hex");
}
export function parseFixture(f) {
  keys(f, ["programId", "accounts", "cases"], "fixture");
  const program = address(f.programId);
  check(program !== payer, "Reserved fee payer");
  check(
    Array.isArray(f.accounts) && f.accounts.length <= 24,
    "Supply at most 24 accounts",
  );
  const seen = new Set([program, payer]);
  const accounts = f.accounts.map((a) => {
    const builtin = a?.builtin === true;
    keys(
      a,
      builtin
        ? ["address", "builtin"]
        : ["address", "owner", "signer", "writable", "dataHex", "lamports"],
      "account",
    );
    const id = address(a.address);
    check(!seen.has(id), "Duplicate or reserved account " + id);
    seen.add(id);
    if (builtin) return { address: id, role: AccountRole.READONLY };
    check(
      typeof a.signer === "boolean" && typeof a.writable === "boolean",
      "Explicit boolean signer and writable flags required",
    );
    const role = a.writable
      ? a.signer
        ? AccountRole.WRITABLE_SIGNER
        : AccountRole.WRITABLE
      : a.signer
        ? AccountRole.READONLY_SIGNER
        : AccountRole.READONLY;
    const data = hex(a.dataHex, 65536);
    const balance = uint(a.lamports);
    check(balance > 0n, "Fixture accounts must be funded");
    return {
      address: id,
      role,
      state: {
        address: id,
        programAddress: a.owner === "program" ? program : address(a.owner),
        lamports: balance,
        data: new Uint8Array(data),
        space: BigInt(data.length),
        executable: false,
      },
    };
  });
  check(
    Array.isArray(f.cases) && f.cases.length > 0 && f.cases.length <= 10000,
    "Supply 1 to 10000 independent cases",
  );
  const names = new Set();
  const cases = f.cases.map((c) => {
    keys(c, ["name", "dataHex", "u64le", "expect"], "case");
    check(
      typeof c.name === "string" &&
        /^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,79}$/.test(c.name) &&
        !names.has(c.name),
      "Expected unique simple case names",
    );
    names.add(c.name);
    check(
      (c.dataHex !== undefined) !== (c.u64le !== undefined),
      "Provide either dataHex or u64le for " + c.name,
    );
    let data;
    if (c.dataHex !== undefined) data = hex(c.dataHex, 1232);
    else {
      check(
        Array.isArray(c.u64le) && c.u64le.length <= 154,
        "Invalid u64le array",
      );
      data = Buffer.alloc(c.u64le.length * 8);
      c.u64le.forEach((v, i) => data.writeBigUInt64LE(uint(v), i * 8));
    }
    const expected = c.expect === undefined ? "success" : c.expect;
    check(
      expected === "success" ||
        (Number.isInteger(expected) && expected >= 0 && expected <= 4294967295),
      "expect must be success or a custom program error code",
    );
    return { name: c.name, data, expected };
  });
  return { program, accounts, cases };
}
