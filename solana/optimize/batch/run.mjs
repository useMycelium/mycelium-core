import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import {
  createTransactionMessage,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
  compileTransaction,
  generateKeyPairSigner,
  signTransaction,
  AccountRole,
  getAddressCodec,
  lamports,
  pipe,
} from "@solana/kit";
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

import assert from "node:assert/strict";

const oracle = {
  sum: (x, y) => x + y,
  multiply: (x, y) => x * y,
  divide: (x, y) => x / y,
  remainder: (x, y) => x % y,
  distance: (x, y) => (x >= y ? x - y : y - x),
  ceil_div: (x, y) => 1n + (x - 1n) / y,
  and_mask: (x, y) => x & y,
  or_mask: (x, y) => x | y,
  toggle: (x, y) => x ^ y,
  select_bits: (x, y, z) => (x & z) | (y & ~z),
  update_mask: (x, y, z, v) => (v & ~y) | (x & y),
  low12: (x) => x % 4096n,
  minimum: (x, y) => (x <= y ? x : y),
  maximum: (x, y) => (x >= y ? x : y),
  cap_sum: (x, y, z) => (z < x + y ? z : x + y),
  floor_sub: (x, y, z, v) => (x >= v ? 0n : v - x),
  above_limit: (x, y, z) => BigInt(z < x + y),
  equal: (x, y) => BigInt(x === y),
  amm_out: (x, y, z) => (x * y) / (x + z),
  fee_floor: (x, y) => (x * y) / 10000n,
  fee_ceil: (x, y) => 1n + (x * y - 1n) / 10000n,
  after_fee: (x, y) => x - (x * y) / 10000n,
  impact_bps: (x, y) => (10000n * x) / (y + x),
  gross_up: (x, y) => 1n + (x * 10000n - 1n) / y,
  share_floor: (x, y, z) => (x * y) / z,
  share_ceil: (x, y, z) => 1n + (x * y - 1n) / z,
  vesting: (x, y, z) => (y < z ? (x * y) / z : x),
  residual: (x, y) => x % y,
  credit: (x, y, z, v) => x + v,
  interest: (x, y, z, v) => (v * (10000n + y)) / 10000n,
  mean3: (x, y, z) => (x + y + z) / 3n,
  weighted_mean: (x, y, z, v) => (x * y + v * z) / (y + z),
  norm2: (x, y, z) => x ** 2n + y ** 2n + z ** 2n,
  moving_average: (x, y, z, v) => (x + 3n * v) / 4n,
  midpoint: (x, y) => (x + y) / 2n,
  squared_difference: (x, y) => (x - y) ** 2n,
  utilization: (x, y, z) => (10000n * x) / (z + y),
  healthy: (x, y, z) => BigInt(10000n * z <= x * y),
  shortfall: (x, y, z, v) => (v >= x + y ? 0n : x + y - v),
  haircut: (x, y) => (x * (10000n - y)) / 10000n,
  coverage_bps: (x, y, z, v) => (10000n * v) / x,
  escrow: (x, y, z, v) => (v < x ? 0n : x),
  priority_fee: (x, y) => 1n + (x * y - 1n) / 1000000n,
  cu_headroom: (x, y) => (x >= y ? 0n : y - x),
  fits_budget: (x, y, z) => BigInt(z >= x + y),
  epoch_index: (x, y, z, v) => v / y,
  slot_in_epoch: (x, y, z, v) => v % y,
  padded_bytes: (x) => ((x - 1n) / 8n + 1n) * 8n,
};


import {baseline,workloads,rewrite} from "./rewrite.mjs";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
const n = 1000;
const sha = (b) => createHash("sha256").update(b).digest("hex");
const seed = 20261221;

const vectors = [
  [1, 1, 1, 0],
  [10000, 10000, 10000, 10000],
  [333, 30, 1, 1],
  [334, 30, 1, 0],
  [1000, 30, 1, 0],
  [1, 10000, 10000, 1],
  [10000, 1, 1, 9999],
  [4095, 4096, 4097, 0],
  [9999, 9999, 1, 10000],
  [1, 2, 3, 4],
];
while (vectors.length < n) {
  const r = createHash("sha256")
    .update(seed + "/" + vectors.length)
    .digest();
  vectors.push([
    1 + (r.readUInt32LE(0) % 10000),
    1 + (r.readUInt32LE(4) % 10000),
    1 + (r.readUInt32LE(8) % 10000),
    r.readUInt32LE(12) % 10001,
  ]);
}
const bad = [
  [0, 1, 1, 0],
  [1, 0, 1, 0],
  [1, 1, 0, 0],
  [10001, 1, 1, 0],
  [1, 10001, 1, 0],
  [1, 1, 10001, 0],
  [1, 1, 1, 10001],
  [2n ** 64n - 1n, 1, 1, 0],
];
const addr = (i) => getAddressCodec().decode(new Uint8Array(32).fill(i));
function reset(state, program, vm, owner = program, len = 8) {
  vm.setAccount({
    address: state,
    programAddress: owner,
    data: new Uint8Array(len).fill(255),
    executable: false,
    lamports: lamports(2000000n),
    space: BigInt(len),
  });
}
function machine(bytes, payer, program, state) {
  const vm = new LiteSVM().withSigverify(true).withTransactionHistory(0n);
  vm.airdrop(payer, lamports(2000000000n));
  vm.addProgram(program, bytes);
  reset(state, program, vm);
  return vm;
}
function tx(state, payer, program, vm, input, kind = "valid") {
  const b = Buffer.alloc(32);
  input.forEach((x, i) => b.writeBigUInt64LE(BigInt(x), i * 8));
  const role =
    kind === "unsigned"
      ? AccountRole.WRITABLE
      : kind === "readonly"
        ? AccountRole.READONLY_SIGNER
        : AccountRole.WRITABLE_SIGNER;
  const ix = {
    programAddress: program,
    accounts: kind === "missing" ? [] : [{ address: state, role }],
    data: kind === "short" ? b.subarray(0, 24) : b,
  };
  return pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayer(payer, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: vm.latestBlockhash(), lastValidBlockHeight: 100n },
        m,
      ),
    (m) => appendTransactionMessageInstructions([ix], m),
    compileTransaction,
  );
}
const invalid = [
  ...bad.map((v) => ["domain", v]),
  ...["short", "missing", "readonly", "unsigned", "wrongOwner", "length"].map(
    (k) => [k, vectors[0]],
  ),
];
function snapshot(state,vm) {
  const a = vm.getAccount(state);
  assert(a?.exists);
  return {
    owner: a.programAddress,
    amount: a.lamports.toString(),
    exec: a.executable,
    data: Buffer.from(a.data).toString("hex"),
  };
}
export function select(rows) {
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(r=>r.pass),["rust","cold","bounded"]);
  const eligible=rows.filter(r=>r.valid===n && r.rejected===invalid.length &&
    r.differences===0 && r.moreExpensive===0 && Number.isSafeInteger(r.total) && r.total>0);
  assert(eligible.includes(rows[0]),"Invalid baseline");
  const sorted=eligible.sort((a,b)=>a.total-b.total || a.peak-b.peak || a.bytes-b.bytes);
  return sorted[0].total<rows[0].total ? sorted[0] : rows[0];
}
export async function inputs(){
  const feeKey=await generateKeyPairSigner(), dataKey=await generateKeyPairSigner();
  const payer=feeKey.address, state=dataKey.address, program=addr(92);
  const hash=new LiteSVM().latestBlockhash();
  const cases=[];
  for(const [kind,vector] of [...vectors.map(v=>["valid",v]),...invalid]){
    const keys=kind==="unsigned" || kind==="missing" ? [feeKey.keyPair] : [feeKey.keyPair,dataKey.keyPair];
    const signed=await signTransaction(keys,tx(state,payer,program,{latestBlockhash:()=>hash},vector,kind));
    cases.push({kind,vector,signed});
  }
  return {payer,state,program,hash,cases};
}
export function replay(name,ctx) {
  const {state,payer,program,hash,cases}=ctx;
  const rust=baseline(name);
  const versions=["rust","cold","bounded"].map(pass=>{
    const bytes=pass==="rust"?rust:rewrite(name,rust,pass);
    const vm=machine(bytes,payer,program,state);
    assert.equal(vm.latestBlockhash(),hash);
    return {vm,bytes,stats:{pass,bytes:bytes.length,sha256:sha(bytes),total:0,peak:0,rejectTotal:0,
      valid:0,rejected:0,differences:0,moreExpensive:0,first:null}};
  });
  for(const {kind,vector,signed} of cases){
    let reference;
    const valid=kind==="valid";
    const expected=valid?oracle[name](...vector.map(BigInt)):(kind==="domain"?2:1);
    for(const {vm,stats:r} of versions){
      reset(state,program,vm,kind==="wrongOwner"?addr(93):program,kind==="length"?16:8);
      const prior=snapshot(state,vm);
      const result=vm.sendTransaction(signed);
      const failed=result instanceof FailedTransactionMetadata;
      const meta=failed?result.meta():result;
      const cost=Number(meta.computeUnitsConsumed());
      const after=snapshot(state,vm);
      const code=failed?result.err()?.err?.()?.code:null;
      const same=after.owner===prior.owner && after.exec===prior.exec && after.amount===prior.amount;
      const matched=same && Number.isSafeInteger(cost) && cost>0 && meta.returnData().data().length===0 &&
        (valid?(!failed && after.data.length===16 && Buffer.from(after.data,"hex").readBigUInt64LE()===expected)
          :(failed && code===expected && prior.data===after.data));
      if(r.pass==="rust"){
        assert(matched,"Rust reference disagrees with oracle at "+name+" / "+kind+" / "+vector);
        reference=cost;
      }
      if(!matched)r.differences++;
      if(cost>reference)r.moreExpensive++;
      if(!matched || cost>reference)r.first??={kind,vector:vector.map(String),cost,reference,code,matched};
      if(valid){r.valid++;r.total+=cost;r.peak=Math.max(r.peak,cost);}
      else {r.rejected++;r.rejectTotal+=cost;}
    }
  }
  const rows=versions.map(v=>v.stats);
  const winner=select(rows);
  return {name,rows,selected:winner.pass,saved:rows[0].total-winner.total};
}
export async function run(dir,names=workloads) {
  assert(names.length>0 && names.every(x=>workloads.includes(x)) && new Set(names).size===names.length);
  mkdirSync(dir,{recursive:false});
  const ctx=await inputs(), results=[];
  for(const name of names){
    const r=replay(name,ctx);
    const selected=r.rows.find(x=>x.pass===r.selected);
    const source=baseline(name);
    const bytes=r.selected==="rust"?source:rewrite(name,source,r.selected);
    assert.equal(sha(bytes),selected.sha256);
    writeFileSync(join(dir,name+".so"),bytes,{flag:"wx"});
    results.push(r);
    console.log(name,r.selected,r.rows[0].total/n,"→",selected.total/n,"CU");
  }
  const report={schema:"mycelium.batch/1",signatureChecks:true,seed,valid:n,rejected:invalid.length,results};
  writeFileSync(join(dir,"results.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});
  return report;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, ,dir,...names]=process.argv;
  assert(dir,"Provide a new output directory and optional workload names");
  await run(dir,names.length?names:workloads);
}
