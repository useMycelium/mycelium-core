// Experimental, exact-build-only specialization. No in-place edits, RPC or deployment.
import { digest, check } from "../fixtures.mjs";

export const rustHash = "015d2752f22bbf9d163c69cc794cad5b8a510accabefe27e367cabf9aaa72853";

export function specialize(rust) {
  check(Buffer.isBuffer(rust) && digest(rust) === rustHash, "Unsupported Rust fee build");
  const header = Buffer.from(rust.subarray(0, 120));
  const body = [], fixups = [], labels = new Map();
  function emit(op, regs, offset = 0, imm = 0) {
    const line = Buffer.alloc(8);
    line.writeUInt8(op, 0);
    line.writeUInt8(regs, 1);
    line.writeInt16LE(offset, 2);
    line.writeInt32LE(imm, 4);
    body.push(line);
  }
  function branch(label) { fixups.push([body.length - 1, label]); }

  // Keep all 9 Rust account and instruction checks, in order. Move the
  // error-code assignment off the success path and rebind each failure exit.
  for (let pc = 1; pc <= 22; pc++) {
    const i = 120 + 8 * pc;
    const line = Buffer.from(rust.subarray(i,i+8));
    body.push(line);
    if (line[0] === 0x55 || line[0] === 0x5d) {
      check(pc + 1 + line.readInt16LE(2) === 38, "Unexpected Rust jump target");
      branch("layout");
    }
  }
  check(fixups.length === 9, "Missing layout guard");
  // v in [0,10000]. x,y,z in [1,10000]. Direct unsigned comparisons
  // avoid temporaries and retain the baseline validation order.
  for (const [reg, offset] of [[5,10384],[2,10360],[3,10368],[4,10376]]) {
    emit(0x79, 0x10 | reg, offset);
    if (reg !== 5) { emit(0x15,reg,0,0); branch("input"); }
    emit(0x25,reg,0,10000); branch("input");
  }
  // x*y <= 100,000,000 < 2^32, so the original post-multiply
  // truncation is redundant. Keep the floor division after multiplication.
  emit(0x2f,0x32);
  emit(0x37,2,0,10000);
  emit(0x7b,0x21,96);
  for (const [label, code] of [["success",0],["layout",1],["input",2]]) {
    labels.set(label, body.length);
    emit(0xb7,0,0,code);
    emit(0x95,0);
  }
  for (const [pc,label] of fixups) body[pc].writeInt16LE(labels.get(label)-pc-1,2);
  // This pinned ELF has one text segment and no section table.
  for (const field of [96,104]) header.writeBigUInt64LE(BigInt(body.length*8),field);
  return Buffer.concat([header,...body]);
}
