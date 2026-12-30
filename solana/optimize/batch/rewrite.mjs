// Only pinned Anza v1.57 benchmark ELFs are accepted. No input is edited in place.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {digest} from "../../fixtures.mjs";
const raw=readFileSync(new URL("baselines.json",import.meta.url));
assert.equal(digest(raw),"7f52e1af44d1132530ed1ec5ba92d7575ace2ffa437f9d4eb0176192b09a82fe");
const manifest=JSON.parse(raw);
export const workloads=Object.freeze(Object.keys(manifest));
export function baseline(name){
  assert(workloads.includes(name),"Unknown workload");
  return Buffer.from(manifest[name].elf,"base64");
}
function ins(op,reg=0,imm=0){
  const b=Buffer.alloc(8);
  b[0]=op; b[1]=reg; b.writeInt32LE(imm,4);
  return b;
}
// A local interval analysis only on the straight-line part of the successful path.
// Stop at branches and unrecognized arithmetic. Never change a division or a store.
function narrow(lines,ranges){
  const out=[];
  for (let i=0;i<lines.length;i++){
    const b=lines[i],d=b[1]&15,s=b[1]>>4,n=b.readInt32LE(4);
    const a=ranges[d], v=b[0]&8 ? ranges[s] : [n,n];
    const next=lines[i+1];
    if (a && a[0]>=0 && b[0]===0x57 && n===65535 && a[1]<=65535) continue;
    if (a && a[0]>=0 && b.equals(ins(0x67,d,32)) && next?.equals(ins(0x77,d,32)) && a[1]<=0xffffffff) {
      i++; continue;
    }
    let bound;
    if (v && [0xbf,0xb7].includes(b[0])) bound=v;
    if (a && v){
      if ([0x07,0x0f].includes(b[0])) bound=[a[0]+v[0],a[1]+v[1]];
      if (b[0]===0x1f) bound=[a[0]-v[1],a[1]-v[0]];
      if ([0x27,0x2f].includes(b[0]) && v[0]>=0) bound=[a[0]*v[0],a[1]*v[1]];
    }
    if (!bound || bound[0]<0 || !Number.isSafeInteger(bound[1])) return out.concat(lines.slice(i));
    ranges[d]=bound;
    out.push(b);
  }
  return out;
}
export function rewrite(name,bytes,mode){
  assert(workloads.includes(name) && digest(bytes)===manifest[name].sha256,"Unsupported build");
  assert(["cold","bounded"].includes(mode),"Unknown pass");
  const head=Buffer.from(bytes.subarray(0,240)), code=[];
  assert.equal(head.readBigUInt64LE(128),240n);
  assert.equal(head.readBigUInt64LE(152),BigInt(bytes.length-240));
  for(let p=240;p<bytes.length;p+=8)code.push(Buffer.from(bytes.subarray(p,p+8)));
  assert(code[0].equals(ins(0xb7,0,1)) && code[23].equals(ins(0xb7,0,2)) && code.at(-1).equals(ins(0x95)));
  const out=[], fixes=[];
  function guard(b,kind){
    fixes.push([out.length,kind]); out.push(b);
  }
  function retain(pc,kind){
    const b=code[pc];
    if((b[0]&7)!==5){ out.push(b); return; }
    assert.equal(pc+1+b.readInt16LE(2),code.length-1);
    guard(b,kind);
  }
  for(let pc=1;pc<23;pc++)retain(pc,1);
  assert.equal(fixes.length,9);
  const ranges={};
  let pc=24;
  for(const offset of [10384,10360,10368,10376]){
    const load=code[pc],reg=load[1]&15;
    assert(load[0]===0x79 && load[1]>>4===1 && load.readInt16LE(2)===offset);
    ranges[reg]=[offset===10384?0:1,10000];
    out.push(load);pc++;
    if(offset===10384){
      assert(code[pc][0]===0x25 && code[pc][1]===reg && code[pc].readInt32LE(4)===10000);
      retain(pc++,2);continue;
    }
    const copy=code[pc][0]===0xbf;
    const tmp=copy?code[pc][1]&15:reg;
    if(copy)assert(code[pc].equals(ins(0xbf,(reg<<4)|tmp)));
    const plus=pc+Number(copy), cmp=code[plus+1];
    assert(code[plus].equals(ins(0x07,tmp,-10001)));
    assert(cmp[1]===tmp && ((cmp[0]===0xa5 && cmp.readInt32LE(4)===-10000) ||
      (cmp[0]===0xb5 && cmp.readInt32LE(4)===-10001)));
    assert.equal(plus+2+cmp.readInt16LE(2),code.length-1);
    if(mode==="cold"){
      for(let j=pc;j<=plus+1;j++)retain(j,2);
    }else{
      // For the pinned builds the biased scratch values are dead on success.
      guard(ins(0x15,reg,0),2);guard(ins(0x25,reg,10000),2);
      if(copy)delete ranges[tmp];
    }
    pc=plus+2;
  }
  const tail=code.slice(pc);
  for(const [i,b] of tail.entries())if((b[0]&7)===5 && b[0]!==0x95){
    const target=i+1+b.readInt16LE(2);
    assert(target>i && target<tail.length);
  }
  out.push(...(mode==="bounded"?narrow(tail,ranges):tail));
  const failure=out.length;
  out.push(ins(0xb7,0,1),ins(0x95),ins(0xb7,0,2),ins(0x95));
  for(const [i,k] of fixes)out[i].writeInt16LE(failure+2*(k-1)-i-1,2);
  for (const at of [152,160])head.writeBigUInt64LE(BigInt(out.length*8),at);
  return Buffer.concat([head,...out]);
}
