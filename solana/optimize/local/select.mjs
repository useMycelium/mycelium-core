import {generate} from "./generate.mjs";
import {mkdirSync, writeFileSync, readFileSync} from "node:fs";
import {join, basename, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {compare} from "../../compare.mjs";
import {read, readProgram, parseFixture, check, digest} from "../../fixtures.mjs";
import {rewrite, baseline, workloads} from "../batch/rewrite.mjs";

const scope = "Independent LiteSVM simulations with signature checks off. Results cover only the supplied cases. Test locally before use.";
const json = x => JSON.stringify(x, null, 2) + "\n";
const describe = b => ({bytes:b.length, sha256:digest(b)});
const total = rows => rows.reduce((sum,r)=>sum+r.cu,0);
const metrics = rows => {
  const good=rows.filter(x=>x.outcome==="success");
  const bad=rows.filter(x=>x.outcome==="rejected");
  return {successCU:total(good), rejectCU:total(bad), peak:Math.max(...good.map(x=>x.cu))};
};
function correct(a,expected) {
  return Number.isSafeInteger(a.cu) && a.cu>0 && (expected==="success"
    ? a.outcome==="success" : a.outcome==="rejected" && a.code===expected);
}
function reasonFor(b) {
  if (b.decision==="behavior mismatch") return b.issue
    ? "Outcome or custom-code mismatch at "+b.issue.name+"."
    : b.changed+" case(s) changed outcome or custom code.";
  if (b.decision==="cost increase") return b.issue
    ? "Cost increase on "+b.increases+" case(s); first at "+b.issue.name+": "+b.issue.before.cu+" → "+b.issue.after.cu+" CU."
    : "Cost increase on "+b.increases+" case(s).";
  if (b.decision==="no saving") return "No strict reduction in total success CU.";
  return "Eligible: matches every outcome and custom code with no per-case increase and lower total success CU.";
}

export function assess(rows,cases) {
  check(cases.length>0 && rows.length===cases.length,"Missing cases");
  let changed=0, increases=0, witness=-1, firstCost=-1;
  for(const [i,c] of cases.entries()) {
    const row=rows[i];
    check(row.name===c.name && row.expected===c.expected && correct(row.before,c.expected),
      "Baseline misses fixture expectation at "+c.name);
    const status=c.expected==="success"?"matched":"expected-rejection";
    if(row.result!==status || !correct(row.after,c.expected)){
      changed++; if(witness===-1)witness=i;
    }
    if(row.after.cu>row.before.cu){
      increases++; if(firstCost===-1)firstCost=i;
    }
  }
  const success=cases.filter(c=>c.expected==="success").length;
  check(success>0 && success<cases.length,"Include at least one successful input and one expected custom error");
  const before=metrics(rows.map(r=>r.before));
  const after=changed?null:metrics(rows.map(r=>r.after));
  const decision=changed?"behavior mismatch":increases?"cost increase":
    after.successCU>=before.successCU?"no saving":"eligible";
  return {decision,changed,increases,before,after,witness:witness>=0?witness:firstCost};
}
function escapeHTML(s) {
  return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
}

function html(result) {
  const {base,builds,selected,success,errors}=result;
  const winner=builds.find(x=>x.sha256===selected.sha256);
  const mean=x=>Number((x/success).toFixed(3)).toLocaleString("en-US");
  const tr=(b,stat,decision)=>`<tr><td>${escapeHTML(b.label)}<br><small>${b.sha256.slice(0,16)}</small></td><td>${stat?mean(stat.successCU):"—"}</td><td>${stat?.peak??"—"}</td><td>${stat?Number((stat.rejectCU/errors).toFixed(3)):"—"}</td><td>${decision}</td></tr>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Mycelium · Local comparison</title><style>
body{margin:7vw auto;padding:0 5%;max-width:1100px;background:#0b0b0c;color:#faf9f6;font:17px/1.55 system-ui}b,summary{color:#ff905d}b,code,small{font-family:monospace}h1{font-size:clamp(28px,5vw,64px);letter-spacing:-.045em;margin:14px 0;line-height:1.1}p,small{color:#bfbfbf}div{overflow:auto}table{width:100%;border-collapse:collapse;margin:26px 0}td,th{border-bottom:1px solid #363536;text-align:right;padding:14px;white-space:nowrap}th{color:#bbb;font-weight:500}td:first-child,th:first-child{text-align:left;padding-left:0}summary{cursor:pointer}details{margin:18px 0}code,pre,h1{overflow-wrap:anywhere;white-space:pre-wrap}</style>
<b>MYCELIUM / LOCAL REPLAY / V0.42</b>
<h1>${winner?mean(base.stats.successCU)+" → "+mean(winner.after.successCU)+" CU":"Keep the baseline"}</h1>
<p>${winner?"Mean CU per success · "+(100*(1-winner.after.successCU/base.stats.successCU)).toFixed(2)+"% lower":"No candidate met every condition."} · ${success} successes and ${errors} expected errors per build</p>
<div><table><thead><tr><th>Build</th><th>Mean success CU</th><th>Peak success CU</th><th>Mean error CU</th><th>Decision</th></tr></thead><tbody>
${tr(base,base.stats,"Baseline")}${builds.map(b=>tr(b,b.after,b===winner?"<b>Selected</b>":b.decision)).join("")}</tbody></table></div>
${builds.filter(b=>b.changes).map(b=>`<details ${b===winner?"open":""}><summary>${escapeHTML(b.label)} · ${b.bytes-base.bytes} bytes vs baseline</summary>${b.changes.map(c=>`<p>${escapeHTML(c.reason)} <small>Original instruction indices · ${c.pcs.join(", ")}</small></p>`).join("")}</details>`).join("")}
${builds.filter(b=>b.issue).map(b=>`<details><summary>${escapeHTML(b.label)} · ${escapeHTML(b.issue.name)} · ${b.decision}</summary><pre>${escapeHTML(json(b.issue))}</pre><p>Reproduce with ${b.witnessFile}</p></details>`).join("")}
<p>Selected build · ${escapeHTML(selected.label)}</p><code>${selected.sha256}</code>
<p>A build must match every observed outcome and custom error, use no extra CU on any input and reduce total success CU. Ties favor lower peak CU, then smaller binaries.</p>
<p>${scope} Keep the report and its fixture data private.</p></html>`;
}
export function run(dir,baseFile,fixtureFile,files=[],auto=false) {
  check(!auto || !files.length,"Use --generate without supplied candidates");
  check(files.length<=8,"At most eight builds");
  const original=readProgram(baseFile), raw=read(fixtureFile);
  const body=JSON.parse(raw.toString("utf8"));
  const {cases}=parseFixture(body);
  const success=cases.filter(c=>c.expected==="success").length;
  check(success && success<cases.length,"Supply success and error cases");
  const base={label:basename(baseFile),...describe(original)};
  const candidates=files.map(path=>({label:basename(path),bytes:readProgram(path)}));
  if(!files.length){
    const known=workloads.find(n=>digest(baseline(n))===base.sha256);
    if(auto && !known)candidates.push(...generate(original));
    else {
      check(known,"No automatic rewrite for this build. Supply one or more candidate .so files.");
      for(const pass of ["cold","bounded"])candidates.push({label:known+"-"+pass+".so",bytes:rewrite(known,original,pass)});
    }
  }
  const unique=new Set([base.sha256]);
  check(candidates.every(c=>{const hash=digest(c.bytes);if(unique.has(hash))return false;unique.add(hash);return true}),
    "Duplicate binaries. Use distinct builds.");
  const builds=[], pairReports=[];
  let runtime,baselineRows;
  for(const [i,c] of candidates.entries()){
    const {report}=compare(original,c.bytes,raw,0);
    const assessment=assess(report.rows,cases);
    const reference=digest(json(report.rows.map(r=>r.before)));
    baselineRows??=reference;
    check(reference===baselineRows,"Baseline outcomes or CU changed across comparisons");
    base.stats=assessment.before;
    runtime=report.runtime;
    const {decision,after,changed,increases,witness}=assessment;
    const entry={id:i+1,label:c.label,...describe(c.bytes),decision,after,changed,increases};
    if(c.changes)entry.changes=c.changes;
    if(witness>=0){
      const details=report.examples.find(r=>r.name===cases[witness].name) ??
        (report.firstFailure?.name===cases[witness].name?report.firstFailure:report.rows[witness]);
      entry.issue=details;
      entry.witnessFile="case-"+entry.id+".json";
    }
    entry.reason=reasonFor(entry);
    builds.push(entry);
    pairReports.push({report,witness});
  }
  const winner=builds.filter(x=>x.decision==="eligible").sort((x,y)=>
    x.after.successCU-y.after.successCU || x.after.peak-y.after.peak || x.bytes-y.bytes || x.sha256.localeCompare(y.sha256))[0];
  const selected=winner??base;
  const result={schema:"mycelium.local-selection/1",scope,runtime,fixturesSha256:digest(raw),
    success,errors:cases.length-success,base,builds,selected:{label:selected.label,sha256:selected.sha256,improved:!!winner}};
  mkdirSync(dir,{recursive:false,mode:0o700});
  const put=(name,data)=>writeFileSync(join(dir,name),data,{flag:"wx",mode:0o600});
  for(const [i,{report,witness}] of pairReports.entries()){
    put("comparison-"+(i+1)+".json",json(report));
    if(witness>=0)put(builds[i].witnessFile,json({...body,cases:[body.cases[witness]]}));
  }
  if(winner){
    put("selected.so",candidates[winner.id-1].bytes);
    check(digest(readFileSync(join(dir,"selected.so")))===winner.sha256,"Selected file changed");
  }
  put("results.json",json(result));
  put("index.html",html(result));
  return result;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const auto=process.argv[2]==="--generate";
    const [dir,base,input,...candidates]=process.argv.slice(auto?3:2);
    check(input,"node select.mjs [--generate] NEW_DIR BASE.so FIXTURES.json [CANDIDATE.so ...]");
    const r=run(dir,base,input,candidates,auto);
    for(const b of r.builds)console.log(JSON.stringify(b.label),b.decision,b.changed,"differences",b.increases,"cost increases");
    console.log(r.selected.improved?"Selected":"Retain",JSON.stringify(r.selected.label),r.selected.sha256);
    console.log("Report",join(dir,"index.html"));
  }catch(e){console.error(e.message);process.exitCode=2}
}
