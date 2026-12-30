// Opt-in structural candidates for compact, no-call sBPF v3 programs.
// Decode the complete instruction stream before editing. No ELF section,
// symbol, relocation, function, or indirect jump can refer to a moved PC.
import { check } from "../../fixtures.mjs";

const EXIT = 0x95,
  JA = 0x05,
  MOV = 0xb7;
const exit = Buffer.from("9500000000000000", "hex");
const jumps = new Set([
  JA,
  0x15,
  0x1d,
  0x25,
  0x2d,
  0x35,
  0x3d,
  0x45,
  0x4d,
  0x55,
  0x5d,
  0x65,
  0x6d,
  0x75,
  0x7d,
  0xa5,
  0xad,
  0xb5,
  0xbd,
  0xc5,
  0xcd,
  0xd5,
  0xdd,
]);
// Single-slot loads, stores and ordinary ALU64. No calls, long immediates,
// or instructions with implicit register operands.
const simple = new Set([
  0x61,
  0x69,
  0x71,
  0x79,
  0x62,
  0x6a,
  0x72,
  0x7a,
  0x63,
  0x6b,
  0x73,
  0x7b,
  0x07,
  0x0f,
  0x17,
  0x1f,
  0x27,
  0x2f,
  0x37,
  0x3f,
  0x47,
  0x4f,
  0x57,
  0x5f,
  0x67,
  0x6f,
  0x77,
  0x7f,
  0x97,
  0x9f,
  0xa7,
  0xaf,
  MOV,
  0xbf,
  0xc7,
  0xcf,
]);

// Exact compact ELF layouts. The two executable segment sizes vary with code length.
const layouts = [
  [
    120,
    96,
    "f0VMRgIBAQAAAAAAAAAAAAMA9wABAAAAAAAAAAEAAABAAAAAAAAAAAAAAAAAAAAAAwAAAEAAOAABAAAAAAAAAAEAAAABAAAAeAAAAAAAAAAAAAAAAQAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAA",
  ],
  [
    240,
    152,
    "f0VMRgIBAQAAAAAAAAAAAAMA9wABAAAAAAAAAAEAAABAAAAAAAAAAAAAAAAAAAAAAwAAAEAAOAADAAAAAAAAAAEAAAAEAAAA6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAIAAAAAAAAAAgAAAAAAAAAAQAAAAEAAADwAAAAAAAAAAAAAAABAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  ],
];
function decode(bytes) {
  const layout = layouts.find(([start, size, template]) => {
    const len = bytes.length - start;
    if (len < 16 || len % 8 || len > 8 * 16384) return false;
    const header = Buffer.from(bytes.subarray(0, start));
    return (
      header.readBigUInt64LE(size) === BigInt(len) &&
      header.readBigUInt64LE(size + 8) === BigInt(len) &&
      header.fill(0, size, size + 16).equals(Buffer.from(template, "base64"))
    );
  });
  check(
    layout,
    "Unsupported compact sBPF v3 layout or code length. Supply compiled candidates instead.",
  );
  const [start, size] = layout;
  const code = [],
    targets = new Set();
  for (let off = start; off < bytes.length; off += 8) {
    const raw = bytes.subarray(off, off + 8),
      op = raw[0],
      pc = code.length;
    check((raw[1] & 15) <= 10 && raw[1] >> 4 <= 10, "Invalid register at " + pc);
    check(simple.has(op) || jumps.has(op) || raw.equals(exit), "Unsupported instruction at " + pc);
    let target;
    if (jumps.has(op)) {
      if (op === JA) check(raw[1] === 0 && raw.readInt32LE(4) === 0, "Noncanonical jump");
      target = pc + 1 + raw.readInt16LE(2);
      check(target >= 0 && target < (bytes.length - start) / 8, "Jump outside program");
      targets.add(target);
    }
    code.push({ pc, raw, op, target });
  }
  check([JA, EXIT].includes(code.at(-1).op), "Fallthrough at end of program");
  return { code, targets, header: bytes.subarray(0, start), size };
}

function setsResult(ins) {
  return ins.op === MOV && ins.raw[1] === 0 && ins.raw.readInt16LE(2) === 0;
}
function touchesResult(ins) {
  if ((ins.raw[1] & 15) === 0) return true;
  // Register source for LDX/STX, conditional register branches and ALU64.
  const kind = ins.op & 7;
  return (
    (kind === 1 || kind === 3 || ((kind === 5 || kind === 7) && ins.op & 8)) && ins.raw[1] >> 4 === 0
  );
}
function overwritten(code, start) {
  // Restrict the optional post-guard check to a short straight-line path.
  for (const ins of code.slice(start, start + 64)) {
    if (setsResult(ins)) return true;
    if (!simple.has(ins.op) || touchesResult(ins)) return false;
  }
  return false;
}

// Move a constant return code to the taken edges of a straight-line guard
// sequence. On fallthrough the very next write to r0 must kill that constant.
// No other edge may enter the interior, and no intervening instruction may
// touch r0. A branch must terminate directly at an exit instruction.
function groups({ code, targets }) {
  const result = [];
  for (const first of code) {
    if (!setsResult(first) || first.raw.readInt32LE(4) <= 0 || targets.has(first.pc)) continue;
    const edges = [];
    for (let pc = first.pc + 1; pc < code.length; pc++) {
      const ins = code[pc];
      if (setsResult(ins)) {
        if (edges.length) result.push({ first, edges });
        break;
      }
      if (targets.has(pc) || ins.op === EXIT || ins.op === JA || touchesResult(ins)) break;
      if (ins.target !== undefined) {
        // A final success branch can skip the shared exit. Insert the
        // constant before that exit, but keep unrelated jumps targeting
        // the exit itself, including a return from the successful path.
        if (ins.target === pc + 2 && code[pc + 1].op === EXIT && overwritten(code, pc + 2)) {
          result.push({ first, edges, fallthrough: pc + 1 });
          break;
        }
        if (code[ins.target].op !== EXIT) break;
        edges.push(pc);
      }
    }
  }
  return result;
}
function encode({ code, header, size }, delayed, direct) {
  const removed = new Set(delayed.map((g) => g.first.pc));
  const map = new Map(),
    out = [],
    redirected = new Map();
  const inserts = new Map(
    delayed.filter((g) => g.fallthrough !== undefined).map((g) => [g.fallthrough, g]),
  );
  for (const ins of code) {
    const group = inserts.get(ins.pc);
    if (group) {
      for (const pc of group.edges) redirected.set(pc, out.length);
      out.push(group.first.raw);
    }
    if (removed.has(ins.pc)) continue;
    map.set(ins.pc, out.length);
    out.push(direct && ins.op === JA && code[ins.target].op === EXIT ? exit : Buffer.from(ins.raw));
  }
  for (const group of delayed) {
    if (group.fallthrough !== undefined) continue;
    for (const pc of group.edges) redirected.set(pc, out.length);
    out.push(group.first.raw, exit);
  }
  for (const ins of code) {
    if (ins.target === undefined) continue;
    const at = map.get(ins.pc);
    if (out[at] === exit) continue;
    const dst = redirected.get(ins.pc) ?? map.get(ins.target);
    check(Number.isInteger(dst) && Math.abs(dst - at - 1) <= 32767, "Invalid relocated branch");
    out[at].writeInt16LE(dst - at - 1, 2);
  }
  const head = Buffer.from(header);
  for (const off of [size, size + 8]) head.writeBigUInt64LE(BigInt(out.length * 8), off);
  return Buffer.concat([head, ...out]);
}
export function generate(bytes) {
  const program = decode(bytes);
  const delayed = groups(program);
  const direct = program.code
    .filter((i) => i.op === JA && program.code[i.target].op === EXIT)
    .map((i) => i.pc);
  const candidates = [];
  function add(name, delay, inline) {
    const changes = [];
    if (inline)
      changes.push({
        rule: "direct exit",
        pcs: direct,
        reason: "Return immediately instead of jumping to an exit instruction.",
      });
    if (delay)
      changes.push({
        rule: "defer error codes",
        pcs: delayed.map((g) => g.first.pc),
        reason: "Set the return code only on the error path. The success path overwrites that register.",
      });
    candidates.push({
      label: name + ".so",
      bytes: encode(program, delay ? delayed : [], inline),
      changes,
    });
  }
  if (direct.length) add("direct-exit", false, true);
  if (delayed.length) add("defer-errors", true, false);
  if (direct.length && delayed.length) add("combined", true, true);
  check(candidates.length, "No applicable rewrite. Keep the original or supply compiled candidates.");
  return candidates;
}
