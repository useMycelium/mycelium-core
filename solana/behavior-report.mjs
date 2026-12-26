import { statSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const labels = new Map([
  ["identical", "Same binary"],
  ["rewrite", "Equivalent rewrite"],
  ["threshold", "Amount threshold"],
  ["increment", "Counter update"],
  ["version", "Required version"],
  ["fee port", "Fee port"],
  ["rounding", "Fee rounding"],
  ["guard code", "Rejection code"],
  ["CU cap", "Compute budget"],
]);
const fmt = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const json = (name, x) =>
  '<a download="' +
  name +
  '.json" href="data:application/json;base64,' +
  Buffer.from(JSON.stringify(x, null, 2)).toString("base64") +
  '">' +
  name +
  " ↓</a>";
export function validate(x) {
  assert.ok(
    Number.isInteger(x.samples) && x.samples >= 10 && x.samples <= 10000,
  );
  assert.equal(
    x.results.length,
    labels.size,
    "Expected all nine benchmark pairs",
  );
  const seen = new Set();
  for (const { name, report: r, want, left, right } of x.results) {
    assert.ok(labels.has(name) && !seen.has(name));
    seen.add(name);
    assert.ok(
      [left, right].every(
        (s) => typeof s === "string" && /^[a-z0-9_-]{1,48}$/.test(s),
      ),
    );
    assert.equal(r.schema, "mycelium.behavior/1");
    assert.equal(r.samples, x.samples);
    assert.ok(["counter-v2", "calc"].includes(r.profile));
    const c = r.counts;
    for (const field of [
      "cases",
      "differences",
      "matched",
      "expectedRejections",
      "overBudget",
      "inconclusive",
    ])
      assert.ok(Number.isSafeInteger(c[field]) && c[field] >= 0);
    assert.equal(c.cases, x.samples + (r.profile === "calc" ? 8 : 3));
    assert.equal(
      c.cases,
      c.differences + c.matched + c.expectedRejections + c.inconclusive,
    );
    assert.ok(c.overBudget <= c.matched);
    assert.equal(r.runtimeErrors, 0);
    assert.equal(c.inconclusive, 0);
    assert.equal(r.status, want);
    assert.equal(
      r.status,
      c.differences
        ? "different"
        : !c.matched
          ? "inconclusive"
          : c.overBudget
            ? "over-budget"
            : "sampled-match",
    );
    for (const side of ["before", "after"]) {
      assert.match(r[side].sha256, /^[a-f0-9]{64}$/);
      assert.equal(r.matchedCU[side]?.n ?? 0, c.matched);
      if (c.matched) assert.ok(Number.isFinite(r.matchedCU[side].mean));
    }
  }
  return x.results;
}
function graphic(rows, total) {
  const diff = rows.filter((x) => x.report.status === "different").length;
  const budget = rows.filter((x) => x.report.status === "over-budget").length;
  const text = (
    x,
    y,
    size,
    s,
    color = "#f8f6f0",
    anchor = "start",
    weight = 400,
  ) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" fill="' +
    color +
    '" text-anchor="' +
    anchor +
    '" font-weight="' +
    weight +
    '">' +
    esc(s) +
    "</text>";
  const orange = "#ff803e",
    muted = "#bbb9b6";
  const header =
    text(72, 75, 37, "Mycelium", orange, "start", 700) +
    text(1528, 73, 22, "BEHAVIORBENCH     /     SOLANA sBPF", muted, "end") +
    text(
      72,
      160,
      65,
      fmt(total) + " paired cases across 9 build pairs",
      "#f8f6f0",
      "start",
      700,
    ) +
    text(
      74,
      216,
      30,
      diff +
        " behavioral changes     /     " +
        budget +
        " over budget     /     " +
        (9 - diff - budget) +
        " sampled matches",
      muted,
    );
  const headings = [
    "Build pair",
    "Cases",
    "Differences",
    "Over cap",
    "Mean CU on matches",
  ]
    .map((s, i) =>
      text(
        [75, 720, 965, 1170, 1524][i],
        290,
        23,
        s,
        muted,
        i ? "end" : "start",
      ),
    )
    .join("");
  const lines = rows
    .map(({ name, report: r }, i) => {
      const y = 342 + 54 * i,
        c = r.counts,
        m = r.matchedCU;
      return (
        '<path d="M72 ' +
        (y - 36) +
        'H1528" stroke="#333335"/>' +
        text(75, y, 27, labels.get(name)) +
        text(720, y, 27, fmt(c.cases), muted, "end") +
        text(
          965,
          y,
          27,
          fmt(c.differences),
          c.differences ? orange : muted,
          "end",
          600,
        ) +
        text(
          1170,
          y,
          27,
          r.budget === null ? "—" : fmt(c.overBudget),
          c.overBudget ? orange : muted,
          "end",
        ) +
        text(
          1524,
          y,
          27,
          m.before ? fmt(m.before.mean) + " → " + fmt(m.after.mean) : "—",
          muted,
          "end",
        )
      );
    })
    .join("");
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" font-family="Arial,sans-serif"><rect width="1600" height="900" fill="#0d0e10"/>' +
    header +
    headings +
    lines +
    text(
      74,
      858,
      23,
      "Rootbit  /  Rattlec  /  Rust      ·      LiteSVM simulations      ·      Signature checks disabled",
      muted,
    ) +
    text(1524, 858, 23, "usemycelium.tech", orange, "end") +
    "</svg>"
  );
}
export function render(bytes) {
  const input = JSON.parse(bytes.toString("utf8")),
    rows = validate(input);
  const total = rows.reduce((n, x) => n + x.report.counts.cases, 0);
  const svg = graphic(rows, total);
  const cards = rows
    .map(({ name, report: r, left, right }, i) => {
      const c = r.counts,
        m = r.matchedCU;
      const f = r.reduced?.detail ?? r.first;
      const side = (a) =>
        a.outcome === "rejected" ? "reject " + a.code : a.outcome;
      const witness = f
        ? "<p><strong>" +
          esc(
            r.reduced?.inputs ? "Input " + r.reduced.inputs.join(", ") : f.name,
          ) +
          "</strong> · " +
          esc(side(f.before) + " → " + side(f.after)) +
          " · " +
          esc(f.before.cu + " → " + f.after.cu) +
          " CU</p>"
        : "";
      const summary = m.before
        ? fmt(m.before.mean) + " → " + fmt(m.after.mean)
        : "No matched calls";
      return (
        "<details " +
        (name === "threshold" ? "open" : "") +
        "><summary><span>" +
        labels.get(name) +
        "</span><b>" +
        fmt(c.differences) +
        " different</b><em>" +
        r.status +
        "</em></summary><div><small>" +
        esc(left) +
        " → " +
        esc(right) +
        " · " +
        fmt(c.cases) +
        " cases</small>" +
        witness +
        "<p>" +
        fmt(c.matched) +
        " matched · " +
        fmt(c.expectedRejections) +
        " expected rejections · " +
        summary +
        " mean CU on matches" +
        (r.budget === null
          ? ""
          : " · " + fmt(c.overBudget) + " exceeded +" + esc(r.budget) + "%") +
        "</p>" +
        json("report-" + (i + 1), r) +
        (r.replay ? json("case-" + (i + 1), r.replay) : "") +
        "<details><summary>Build hashes and witness</summary><pre>" +
        esc(
          JSON.stringify(
            { before: r.before, after: r.after, witness: f, fixture: r.replay },
            null,
            2,
          ),
        ) +
        "</pre></details></div></details>"
      );
    })
    .join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline';base-uri 'none';form-action 'none'"><title>Mycelium · BehaviorBench</title>
 <style>*{box-sizing:border-box}body{margin:0 auto;padding:24px 4vw;max-width:1240px;background:#0d0e10;color:#eeeae5;font:16px/1.55 system-ui}header,nav{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}header{padding-bottom:18px;border-bottom:1px solid #353535}h1{font-size:22px;margin:0;letter-spacing:-1px}svg{width:100%;height:auto;display:block}button,a{color:#ff914c;font:inherit;background:none;text-decoration:none;cursor:pointer;border:0;padding:0}button{background:#ff803e;color:#111;font-weight:600;border-radius:8px;padding:8px 16px}h2{letter-spacing:-.04em}summary{cursor:pointer;list-style:none;display:grid;grid-template-columns:1fr 1fr auto;gap:12px;padding:14px 0;align-items:center}summary span:before{content:'+ ';color:#ff803e}details[open]>summary span:before{content:'− '}details{border-top:1px solid #353535}details div{padding:4px 20px 12px;background:#18191c;overflow-wrap:anywhere}details details{margin-top:12px}details details summary{display:block;color:#afaead}b,small,footer{color:#b9b7b5;font-weight:400}em{font:14px monospace;color:#ff914c}pre{white-space:pre-wrap;overflow-wrap:anywhere}details a{margin-right:24px}footer{margin:30px 0;overflow-wrap:anywhere;font-size:14px}#message{color:#ffc391}@media(max-width:640px){summary{grid-template-columns:1fr auto;gap:3px}b{grid-row:2;font-size:14px}svg{display:none}h2{font-size:22px}details div{padding:10px}}</style>
 <header><h1>Mycelium / BehaviorBench</h1><nav>${json("All results", input)}<button id="png">Save PNG ↓</button></nav></header>
 <div role="status" id="message"></div>${svg}
 <h2>Inspect 9 build pairs · ${fmt(total)} cases</h2>${cards}
 <footer>Each case compares two independent LiteSVM simulations with signatures unchecked. CU means compute units. Only the budget pair has a 5% cap. A sampled match does not prove equivalence.<br>Input SHA-256 · ${createHash("sha256").update(bytes).digest("hex")}</footer>
 <script>
 document.getElementById('png').onclick=async()=>{
 const note=document.getElementById('message')
 const src=new XMLSerializer().serializeToString(document.querySelector('svg'))
 const url=URL.createObjectURL(new Blob([src],{type:'image/svg+xml;charset=utf-8'}))
 try{
 const img=new Image();img.src=url;await img.decode()
 const canvas=document.createElement('canvas');canvas.width=1600;canvas.height=900
 canvas.getContext('2d').drawImage(img,0,0)
 const link=document.createElement('a');link.download='BehaviorBench.png';link.href=canvas.toDataURL('image/png');link.click()
 }catch{note.textContent='Export unavailable. Open this HTML file in Chrome or Safari.'}
 finally{URL.revokeObjectURL(url)}
 }
 </script></html>`;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const [src, out] = process.argv.slice(2);
  assert.ok(
    src && out && out.endsWith(".html"),
    "Expected input.json output.html",
  );
  assert.ok(statSync(src).size < 8 * 1024 * 1024, "Input file exceeds 8 MiB");
  writeFileSync(out, render(readFileSync(src)), { flag: "wx" });
  console.log("Dashboard saved to", out);
}
