import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const { compare } = await import(
  pathToFileURL(resolve(process.argv[2] || "solana", "compare.mjs"))
);
const read = p => JSON.parse(readFileSync(p));
const load = n => read(new URL("fixtures/" + n + ".json", import.meta.url));
const fixture = load("exit-cases");
const run = (a,b,cases) => {
  const {report} = compare(Buffer.from(a.base64,"base64"), Buffer.from(b.base64,"base64"),
    Buffer.from(JSON.stringify({...fixture,cases})),null);
  assert.equal(report.before.sha256,a.sha256);
  assert.equal(report.after.sha256,b.sha256);
  return report;
};
const boundary = [{name:"minimum",u64le:["1","1","1","1"]}];
const limits = load("limits");
assert.equal(run(limits.rootbit,limits.rattle,boundary).rows[0].result,"matched");
const evidence = {};
for(const lang of ["rootbit","rattle"]){
  const v1 = load("partial")[lang], v2 = load("whole")[lang];
  const r = run(v1,v2,[{name:"shortfall",u64le:["2","1","2","0"]}]);
  const row = r.firstFailure;
  assert.equal(row.before.outcome,"success");
  assert.equal(row.after.outcome,"success");
  assert.equal(row.changes[0].before.u64le,"1");
  assert.equal(row.changes[0].after.u64le,"0");
  evidence[lang] = {runtime:r.runtime.litesvm,inputs:[2,1,2,0],...row};
}
for (const name of ["partial","whole"]) {
  const p=load(name);
  const r=run(p.rootbit,p.rattle,fixture.cases);
  assert.equal(r.counts.matched+r.counts.expectedRejections,fixture.cases.length);
}
if(process.argv[3]){
  const m=read(process.argv[3]);
  const row=run(limits.rootbit,m.rattle,boundary).firstFailure;
  assert.equal(row.before.outcome,"success");
  assert.equal(row.after.code,200);
  evidence.editedRattle = {inputs:[1,1,1,1],...row};
}
console.log(JSON.stringify(evidence,null,2));
