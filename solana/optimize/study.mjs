import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtures } from "../behavior.mjs";
import { compare } from "../compare.mjs";
import { check, digest } from "../fixtures.mjs";
import { specialize } from "./fee.mjs";

const file = name => readFileSync(new URL("../../examples/"+name,import.meta.url));
export const baseline = () => file("behavior/floor-rs.so");
const toBytes = body => Buffer.from(JSON.stringify(body));

export function extended() {
  const [sample] = fixtures("calc",1,2);
  const grid = {...sample,cases:[]};
  const edges = [0n,1n,2n,9999n,10000n,10001n,1n<<32n,(1n<<64n)-1n];
  for (const x of edges) for (const y of edges) for (const z of edges) for (const v of edges) {
    const bad = [x,y,z].some(n=>n===0n || n>10000n) || v>10000n;
    grid.cases.push({name:"grid-"+grid.cases.length,u64le:[x,y,z,v].map(String),...(bad?{expect:2}:{})});
  }
  const layouts = [
    ["missing",[]],
    ["extra",[...sample.accounts,{address:"11111111111111111111111111111111",builtin:true}]],
    ...Object.entries({unsigned:{signer:false},readonly:{writable:false},
      owner:{owner:"11111111111111111111111111111111"},short:{dataHex:"00".repeat(7)},long:{dataHex:"00".repeat(9)}})
      .map(([name,fields])=>[name,[{...sample.accounts[0],...fields}]])
  ].map(([name,accounts])=>({...sample,accounts,cases:[{...sample.cases[0],name,expect:1}]}));
  const lengths = {...sample,cases:[0,8,31,33,40].map(n=>({name:"length-"+n,dataHex:"00".repeat(n),expect:1}))};
  return [grid,...layouts,lengths];
}

export function assess(rust, candidate, body) {
  const raw = toBytes(body);
  // Compare both programs to an independent integer oracle on every success.
  const {report} = compare(rust,candidate,raw,0,(i,c,a,b)=>{
    if (c.expected === "success") {
      const [x,y] = body.cases[i].u64le.map(BigInt);
      const expected = x*y/10000n;
      for (const state of [a,b]) {
        const output = state.accounts?.find(k=>k.address===body.accounts[0].address)?.data;
        check(state.outcome==="success" && output?.length===8 && output.readBigUInt64LE()===expected,"Fee oracle failed at "+c.name);
      }
    } else {
      check(a.outcome==="rejected" && a.code===c.expected,"Unexpected reference rejection at "+c.name);
    }
  });
  const errors = report.rows.filter(r=>r.expected!=="success");
  return {
    suite:body.cases[0].name, fixture:report.fixturesSha256, counts:report.counts, success:report.matchedCU, rejection:report.rejectedCU,
    rejected:errors.filter(r=>r.after.outcome==="rejected").length,
    higherRejectionCU:errors.filter(r=>r.after.outcome==="rejected" && r.after.cu>r.before.cu).length,
    ...(body.cases.length<=8?{codes:errors.map(r=>r.after.code??null)}:{}),
    firstFailure:report.firstFailure
  };
}
export function enforce(results) {
  const sizes = [10000,8,4096,1,1,1,1,1,1,1,5];
  check(results.length===sizes.length,"Missing suite");
  results.forEach((r,i)=>{
    const n=r.counts;
    const good = i===0 ? 10000 : i===2 ? 320 : 0;
    check(n.cases===sizes[i] && n.matched===good && n.expectedRejections===sizes[i]-good &&
          !n.differences && !n.inconclusive && !n.overBudget && !r.higherRejectionCU && r.firstFailure===null,
          "Candidate failed suite "+i);
    if (good) check(r.success.after.mean<r.success.before.mean,"No savings in suite "+i);
  });
}
export function study() {
  const rust=baseline(), optimized=specialize(rust);
  const [valid,invalid]=fixtures("calc",10000,2);
  const builds = {
    Rootbit:file("behavior/floor-root.so"),
    Rattle:file("behavior/floor-rt.so"),
    Crust:Buffer.from(file("crust/fee_floor.so.b64").toString().trim(),"base64"),
    "Mycelium sBPF":optimized
  };
  const rows=Object.entries(builds).map(([name,bytes])=>{
    const accepted=assess(rust,bytes,valid), guards=assess(rust,bytes,invalid);
    return {name,sha256:digest(bytes),bytes:bytes.length,accepted,guards};
  });
  const last=rows.at(-1);
  const extra=extended().map(body=>assess(rust,optimized,body));
  enforce([last.accepted,last.guards,...extra]);
  return {schema:"mycelium.fee-study/1",scope:"Recorded LiteSVM 1.6.4 samples, signatures disabled. Experimental fee_floor specialization only.",
    rust:{sha256:digest(rust),bytes:rust.length},inputs:invalid.cases.map(c=>c.u64le),rows,extra};
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const result=study();
  for (const r of result.rows) {
    console.log(r.name,r.accepted.success.before.mean,"→",r.accepted.success.after.mean,"CU ·",r.accepted.counts.matched,
      "successful matches ·",r.guards.rejected,"rejections ·",r.guards.counts.expectedRejections,"matching codes");
  }
  console.log("PASS · Mycelium sBPF matched Rust on 14,116 cases. No individual CU increase.");
  if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(result,null,2)+"\n",{flag:"wx"});
}
