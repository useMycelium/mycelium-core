import {mkdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import {fixtures} from "../../behavior.mjs";
import {baseline,rewrite} from "../batch/rewrite.mjs";
import {run} from "./select.mjs";

export function demo(dir,n=1000){
  mkdirSync(dir,{mode:0o700});
  const put=(name,data)=>{
    const path=join(dir,name);
    writeFileSync(path,data,{flag:"wx",mode:0o600});
    return path;
  };
  const [f,g]=fixtures("calc",n);
  f.cases.push(...g.cases);
  const file=put("cases.json",JSON.stringify(f,null,2)+"\n");
  const rust=baseline("amm_out");
  const original=put("rust.so",rust);
  const wrong=put("wrong-formula.so",baseline("sum"));
  const cold=put("cold.so",rewrite("amm_out",rust,"cold"));
  const better=put("bounded.so",rewrite("amm_out",rust,"bounded"));
  const report=run(join(dir,"report"),original,file,[cold,wrong,better]);
  assert.equal(report.selected.label,"bounded.so");
  assert.equal(report.builds[1].decision,"behavior mismatch");
  assert.equal(report.builds[2].after.successCU,39*n);
  assert.equal(report.base.stats.successCU,48*n);
  return report;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const result=demo(process.argv[2]);
  console.log("Rust AMM output · 48 → 39 CU · 18.75% lower mean success CU");
  console.log("Rejected wrong-formula.so ·",result.builds[1].changed,"differences");
  console.log("Matched 1,000 successful inputs and 8 custom errors on selected build.");
  console.log("Local simulations only. Signature checks disabled.");
}
