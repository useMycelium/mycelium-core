import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {baseline,rewrite,workloads} from "./rewrite.mjs";
import {select} from "./run.mjs";
import {digest} from "../../fixtures.mjs";
test("only the matching original input can be specialized",()=>{
  const changed=baseline("sum");
  changed[changed.length-1]^=1;
  assert.throws(()=>rewrite("sum",changed,"bounded"));
  assert.throws(()=>rewrite("sum",baseline("divide"),"bounded"));
  assert.throws(()=>rewrite("sum",baseline("sum"),"untrusted"));
  assert.throws(()=>baseline("../other"));
});
test("recreate every candidate, leave original bytes in place, check winner",()=>{
  const reference=JSON.parse(readFileSync(new URL("./reference.json",import.meta.url)));
  assert.equal(workloads.length,48);
  assert.equal(new Set(workloads).size,48);
  assert.deepEqual(workloads,reference.results.map(r=>r.name));
  for (const {name,rows,selected} of reference.results){
    const original=baseline(name);
    for (const row of rows) {
      const data=row.pass==="rust"?original:rewrite(name,original,row.pass);
      assert.equal(data.length,row.bytes);
      assert.equal(digest(data),row.sha256);
    }
    assert.deepEqual(original,baseline(name));
    assert.equal(select(rows).pass,selected);
  }
});
const matrix=()=>["rust","cold","bounded"].map((pass,i)=>({
  pass,valid:1000,rejected:14,total:44000-i*2000,peak:44-i,bytes:592,
  differences:0,moreExpensive:0
}));
test("cost never outweighs a mismatch, missing row or individual regression",()=>{
  for (const change of [{differences:1},{moreExpensive:1},{rejected:13},{valid:999},{total:0}]) {
    const rows=matrix();
    Object.assign(rows[2],change);
    assert.equal(select(rows).pass,"cold");
    Object.assign(rows[1],change);
    assert.equal(select(rows).pass,"rust");
  }
});
test("invalid reference and incomplete comparisons stop, ties keep Rust",()=>{
  const rows=matrix();
  for (const r of rows) r.total=44000;
  assert.equal(select(rows).pass,"rust");
  assert.throws(()=>select(rows.slice(0,2)));
  rows[0].differences=1;
  assert.throws(()=>select(rows));
});
