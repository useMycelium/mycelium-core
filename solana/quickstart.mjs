// Run the included Rust fee example with Node 24 and the pinned Solana packages.
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inputs } from "./optimize/local/generate-demo.mjs";
import { run } from "./optimize/local/select.mjs";
import { digest } from "./fixtures.mjs";

assert.equal(process.versions.node.split(".")[0], "24", "Use Node 24");
const rust = fileURLToPath(new URL("../examples/behavior/floor-rs.so",import.meta.url));
const dir = mkdtempSync(join(process.cwd(),"mycelium-quickstart-"));
const reports = join(dir,"report");
const cases = join(dir,"cases.json");
writeFileSync(cases, JSON.stringify(inputs(1000),null,2)+"\n",{mode:0o600,flag:"wx"});
const summary = run(reports,rust,cases,[],true);
const pairs = summary.builds.map(({id})=>JSON.parse(readFileSync(join(reports,"comparison-"+id+".json"))));
const best = summary.builds.find(b=>b.sha256===summary.selected.sha256);
assert.equal(summary.success,1000);
assert.equal(summary.errors,14);
assert.equal(best?.label,"combined.so");
assert.equal(best.decision,"eligible");
assert.equal(best.increases,0);
assert.equal(best.changed,0);
assert.equal(summary.base.stats.successCU,46000);
assert.equal(best.after.successCU,43000);
const selected = readFileSync(join(reports,"selected.so"));
assert.equal(digest(selected),best.sha256);
writeFileSync(join(dir,"studio.json"),JSON.stringify({
  schema:"mycelium.studio/45",summary,pairs,binary:selected.toString("base64")
}),{mode:0o600,flag:"wx"});
console.log("Rust fee example · 46 → 43 mean success CU · 6.52% lower");
console.log("1,000 successes and 14 custom errors matched. No sampled input cost more.");
console.log("Local report",join(reports,"index.html"));
console.log("Studio → Optimize → My builds → Open results",join(dir,"studio.json"));
console.log("LiteSVM simulation with signature checks off. Sample matches do not prove equivalence.");
