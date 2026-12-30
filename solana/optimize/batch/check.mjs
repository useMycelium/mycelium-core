import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { run } from "./run.mjs";
import { digest } from "../../fixtures.mjs";
const root=mkdtempSync(join(tmpdir(),"mycelium-batch-"));
try {
  const expected=JSON.parse(readFileSync(new URL("./reference.json", import.meta.url)));
  const out=join(root,"results");
  const live=await run(out);
  assert.deepEqual(live,expected,"Unexpected results, review generated report and pinned simulator");
  assert.equal(live.results.length,48);
  const sum={rust:0,selected:0};
  for(const item of live.results){
    const selected=item.rows.find(r=>r.pass===item.selected);
    assert.equal(digest(readFileSync(join(out,item.name+".so"))),selected.sha256);
    assert.equal(selected.differences,0);
    assert.equal(selected.moreExpensive,0);
    sum.rust+=item.rows[0].total;
    sum.selected+=selected.total;
  }
  console.log("PASS · 48 workloads · 96 candidates · 146,016 signed LiteSVM executions");
  console.log("Mean success CU reduction, equally weighted sample:", (100*(1-sum.selected/sum.rust)).toFixed(2)+"%");
} finally { rmSync(root,{recursive:true,force:true}); }
