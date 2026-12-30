import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {demo} from "./demo.mjs";
import {assess,run} from "./select.mjs";
const root=mkdtempSync(join(tmpdir(),"mycelium-local-"));
test.after(()=>rmSync(root,{recursive:true,force:true}));
const dir=join(root,"fixtures");
const result=demo(dir,10);
const file=x=>join(dir,x);
const bytes=x=>readFileSync(file(x));
const candidate=(d,b,...others)=>run(file(d),file(b),file("cases.json"),others.map(file));
test("real sBPF selection, report, and exact replay of the differing input",()=>{
  assert.deepEqual(bytes("report/selected.so"),bytes("bounded.so"));
  assert.equal(result.builds[1].decision,"behavior mismatch");
  const witness=JSON.parse(bytes("report/case-2.json"));
  assert.equal(witness.cases.length,1);
  assert.equal(witness.cases[0].name,result.builds[1].issue.name);
  assert.match(bytes("report/index.html").toString(),/48 → 39/);
});
test("automatic candidates require an exact recognized baseline",()=>{
  assert.equal(candidate("auto","rust.so").selected.sha256,result.selected.sha256);
  assert.throws(()=>candidate("unknown","cold.so"),/No automatic/);
});
test("arbitrary supplied builds work even when the baseline is outside the manifest",()=>{
  const r=candidate("custom","cold.so","bounded.so","wrong-formula.so");
  assert.equal(r.selected.label,"bounded.so");
  assert.equal(r.base.stats.successCU,460);
});
test("higher cost or wrong answers keep the original with no new binary",()=>{
  const r=candidate("retain","bounded.so","rust.so","wrong-formula.so");
  assert.equal(r.selected.improved,false);
  assert.equal(r.builds[0].decision,"cost increase");
  assert(!existsSync(file("retain/selected.so")));
});
test("reject duplicate builds, stale outputs, empty or invalid coverage",()=>{
  assert.throws(()=>candidate("dup","cold.so","cold.so"),/Duplicate/);
  assert.throws(()=>candidate("report","rust.so","cold.so"),/EEXIST/);
  const f=JSON.parse(bytes("cases.json"));
  f.cases=f.cases.slice(0,2);
  writeFileSync(file("incomplete.json"),JSON.stringify(f));
  assert.throws(()=>run(file("miss"),file("rust.so"),file("incomplete.json")),/success and error/);
});
const cases=[{name:"a",expected:"success"},{name:"b",expected:2}];
function assessPair(code=2,cu=5,before=2,success=9){
  return assess([
    {name:"a",expected:"success",before:{outcome:"success",cu:10},after:{outcome:"success",cu:success},result:"matched"},
    {name:"b",expected:2,before:{outcome:"rejected",cu:5,code:before},after:{outcome:"rejected",cu,code},result:"expected-rejection"}
  ],cases);
}
test("a single higher rejection cost disqualifies a cheaper candidate",()=>{
  assert.equal(assessPair(2,6).decision,"cost increase");
  assert.equal(assessPair(2,6).witness,1);
});
test("wrong error codes, failed baseline expectations, ties and missing rows",()=>{
  assert.equal(assessPair(3).decision,"behavior mismatch");
  assert.throws(()=>assessPair(2,5,3),/Baseline/);
  assert.equal(assessPair(2,5,2,10).decision,"no saving");
  assert.throws(()=>assess([],cases),/Missing/);
});
