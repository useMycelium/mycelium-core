const escape = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const pct = (x) =>
  x == null ? "—" : (x > 0 ? "+" : "") + Number(x.toFixed(2)) + "%";
const fmt = (x) =>
  x == null ? "—" : x.toLocaleString("en-US", { maximumFractionDigits: 2 });
const title = {
  different: "Behavior changed",
  "sampled-match": "All sampled cases matched",
  inconclusive: "Comparison inconclusive",
  "over-budget": "Compute budget exceeded",
};
const status = (x) =>
  x.outcome === "rejected" ? "Error " + x.code : x.outcome;
export function html(r) {
  const { counts: c, matchedCU: cu, firstFailure: f } = r;
  const color = r.status === "sampled-match" ? "#74e6bc" : "#ff965a";
  const delta = f?.changes.find((x) => x.field === "data");
  const detail =
    delta?.before.u64le !== undefined && delta?.after.u64le !== undefined
      ? "Account data as u64 LE   ·   " +
        delta.before.u64le +
        " → " +
        delta.after.u64le
      : f?.changes.map((d) => d.field).join(", ") ||
        (f?.overBudget
          ? "CU limit exceeded"
          : "Check the expected outcome and runtime errors.");
  const metric = (key, a, b, unit = "") =>
    "<tr><td>" +
    key +
    "</td><td>" +
    fmt(a) +
    unit +
    "</td><td>" +
    fmt(b) +
    unit +
    "</td></tr>";
  const sorted = [...r.rows].sort(
    (a, b) =>
      Number(b.overBudget || ["inconclusive", "different"].includes(b.result)) -
      Number(a.overBudget || ["inconclusive", "different"].includes(a.result)),
  );
  return `<!doctype html><html lang="en"><meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
 <title>Mycelium Compare · ${title[r.status]}</title>
 <style>
 *{box-sizing:border-box}body{margin:0;background:#0b0c0e;color:#f5f3ec;font:16px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
 main{width:min(94%,1060px);margin:auto;padding:32px 0}
 header,.pair,.stats{display:flex;align-items:center;justify-content:space-between;gap:20px}
 header{border-bottom:1px solid #33343a;padding-bottom:20px}header b{font-size:23px;letter-spacing:-1px}
 h1{font-size:clamp(34px,5vw,64px);line-height:1.08;letter-spacing:-.06em;margin:26px 0 10px}
 h2{font-size:21px;letter-spacing:-.04em;margin:0 0 14px}
 p,small{color:#b8bbc1;margin:6px 0 14px}code,pre,.label{font:13px/1.6 ui-monospace,monospace;overflow-wrap:anywhere;white-space:pre-wrap}
 em{font-style:normal;color:#ff863f}.stats{border-block:1px solid #34363a;padding:20px 0;margin:28px 0;display:grid;grid-template-columns:repeat(4,1fr)}
 .stats b{display:block;font-size:32px;letter-spacing:-1px}.stats span{color:#babcc4;font-size:14px}
 .pair{align-items:stretch;margin-bottom:24px}.card{flex:1;min-width:0;padding:24px;background:#151619;border:1px solid #2b2e34;border-radius:14px}
 .accent{color:${color}}.focus{border-top:2px solid ${color}}.focus b{font-size:22px;overflow-wrap:anywhere}
 table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:right;padding:10px 6px;border-top:1px solid #2d3036}td:first-child,th:first-child{text-align:left;overflow-wrap:anywhere}
 th,summary{color:#bfc2c9}summary{cursor:pointer}details{margin-top:17px}
 .scroll{overflow:auto;max-height:440px}th{position:sticky;top:0;background:#151619}
 footer{margin-top:20px;color:#aaadb6}code{display:block}
 @media(max-width:700px){.pair{display:grid;grid-template-columns:1fr}.card{padding:16px}.stats{grid-template-columns:1fr 1fr}header{gap:8px}header b{font-size:19px}td,th{font-size:12px}.label{font-size:11px}}
 </style>
 <main><header><b><em>✳</em> Mycelium / Compare</b><span class="label">SOLANA · LITESVM ${escape(r.runtime.litesvm)}</span></header>
 <h1>${title[r.status]}<em>.</em></h1>
 <p>${escape(r.scope)}</p>
 <div class="stats">${[
   [c.cases, "Cases"],
   [c.matched, "Matched successes"],
   [c.expectedRejections, "Expected rejections"],
   [c.differences, "Differences"],
 ]
   .map(([v, k]) => `<div><b>${v}</b><span>${k}</span></div>`)
   .join("")}</div>
 <div class="pair"><div class="card focus">
 ${
   f
     ? `<h2 class="accent">Replay · ${escape(f.name)}</h2><b>${escape(detail)}</b>
 <p>${escape(status(f.before))} → ${escape(status(f.after))} · ${f.before.cu} → ${f.after.cu} CU</p>
 <p>Use <strong>replay.json</strong> with the original pair of binaries to isolate this case.</p>
 <details><summary>Case details</summary><pre>${escape(JSON.stringify(f, null, 2))}</pre></details>`
     : `<h2 class="accent">Coverage</h2><p>${c.matched ? "Both programs returned the same account state and return data for each successful case." : "No matching successful case. Include a valid input before relying on this comparison."}</p>`
 }
 <p>${c.inconclusive} inconclusive · ${c.overBudget} over budget</p>
 <small>${r.maxIncreasePct === null ? "No per-case compute limit set." : "Maximum increase per matched success is " + r.maxIncreasePct + "%."}</small>
 </div><div class="card"><h2>Matched successes · ${pct(cu.meanChangePct)} mean CU</h2>
 <table><thead><tr><th>Metric</th><th>Before</th><th>After</th></tr></thead><tbody>
 ${["mean", "p50", "p95", "max"].map((k) => metric(k.toUpperCase() + " CU", cu.before?.[k], cu.after?.[k])).join("")}
 ${metric("Program bytes", r.before.bytes, r.after.bytes)}
 </tbody></table></div></div>
 <div class="card"><h2>Cases</h2>
 <div class="scroll"><table><thead><tr><th>Case</th><th>Before CU</th><th>After CU</th><th>Result</th></tr></thead><tbody>
 ${sorted.map((row) => `<tr><td>${escape(row.name)}</td><td>${row.before.cu}</td><td>${row.after.cu}</td><td class="${row.overBudget || ["different", "inconclusive"].includes(row.result) ? "accent" : ""}">${row.overBudget ? "over-budget" : row.result}</td></tr>`).join("")}
 </tbody></table></div></div>
 <footer><details><summary>Program ID and SHA-256 digests</summary><pre>${escape(JSON.stringify({ program: r.runtime.programId, before: r.before.sha256, after: r.after.sha256, fixtures: r.fixturesSha256 }, null, 2))}</pre></details>
 <p>Logs, internal calls, wall time and network fees are outside this comparison. Full results are in report.json.</p></footer></main></html>`;
}
