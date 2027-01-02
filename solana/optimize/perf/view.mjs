export function advisory(d) {
  const base = d.rows[0],
    winner = (g) => d.rows.find((r) => r.label === d.goals[g]);
  const fee = winner("compute"),
    speed = winner("speed"),
    size = winner("size");
  return [
    "### Mycelium · Local performance review",
    "",
    d.good +
      " success cases and " +
      d.fail +
      " expected errors per build. " +
      d.rounds +
      " measured rounds with signature checks disabled.",
    "",
    "- Compute · " +
      fee.label +
      " · " +
      base.success.mean.toFixed(3) +
      " → " +
      fee.success.mean.toFixed(3) +
      " mean success CU.",
    "- Local speed · " +
      (speed === base
        ? "Keep Rust. No candidate cleared the speed rule."
        : speed.label +
          " · " +
          base.time.success.p95.toFixed(2) +
          " → " +
          speed.time.success.p95.toFixed(2) +
          " µs success p95."),
    "- Size · " +
      size.label +
      " · " +
      base.bytes +
      " → " +
      size.bytes +
      " bytes.",
    ...d.rows
      .filter((r) => !r.valid)
      .map(
        (r) =>
          "- Excluded " +
          r.label +
          " · " +
          r.changed +
          " behavior differences and " +
          r.increases +
          " inputs with higher CU.",
      ),
    "",
    "Advisory only. Samples cannot establish equivalence. Local LiteSVM timing does not predict confirmation time or fees.",
    "Fixture SHA-256 · " + d.fixturesSha256,
    "",
  ].join("\n");
}
export function page(...reports) {
  // The original v0.48.0 recordings predate the coreVersion field.
  const versions = new Set(reports.map((r) => r.coreVersion ?? "0.48.0"));
  const [version] = versions;
  const provenance = versions.size === 1 && /^\d+\.\d+\.\d+$/.test(version)
    ? "recorded with Core v" + version
    : "local replay";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Mycelium · Build performance</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:0 5vw 60px;max-width:1280px;background:#0b0b0c;color:#f7f6f2;font:16px/1.5 system-ui,sans-serif;--o:#ff813d;--line:#343436;--muted:#b7b7ba;font-variant-numeric:tabular-nums}
header,nav,.row,.actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{border-bottom:1px solid var(--line);padding:22px 0;justify-content:space-between}header strong{font-size:23px;letter-spacing:-1px}
small,.label{font:12px/1.5 ui-monospace,monospace;color:var(--o);letter-spacing:1px;text-transform:uppercase}
button,select{border-radius:9px;background:#19191b;border:1px solid #454548;color:inherit;padding:11px 15px;font:inherit;cursor:pointer}select{max-width:100%}button:hover,button[aria-pressed=true]{color:var(--o);border-color:var(--o);background:#241812}
button:focus-visible,summary:focus-visible,select:focus-visible{outline:3px solid #fff}
h1,h2,h3,p{margin:0}h1{font-size:clamp(34px,5vw,63px);line-height:1.09;letter-spacing:-.055em;margin:32px 0 12px}h2{font-size:24px;letter-spacing:-.04em;margin:28px 0 14px}p{color:var(--muted);max-width:78ch}nav{margin:23px 0 15px;gap:8px}
section{background:#151516;border:1px solid var(--line);border-radius:18px;padding:clamp(17px,2.8vw,34px)}
#big{font-size:clamp(27px,4.3vw,52px);letter-spacing:-.05em;line-height:1.17;margin:10px 0;font-weight:570;overflow-wrap:anywhere}em{font-style:normal;color:var(--o)}
#bars{display:grid;gap:12px;margin-top:24px}.bar{display:grid;grid-template-columns:145px 1fr 90px 104px;align-items:center;gap:14px;font-size:14px}.bar i{display:block;height:10px;background:#79797f;border-radius:3px}.bar .track{background:#29292c;border-radius:3px}.bar.chosen i{background:var(--o)}.chosen{color:var(--o)}.excluded i{background:repeating-linear-gradient(120deg,#69696d 0px 3px,#333335 3px 6px)}.excluded,th{color:var(--muted)}.bar b{text-align:right}.bar span:last-child{text-align:right;font-size:13px}
.actions{margin:18px 0}.actions button{font-size:14px}#settings{margin-top:20px}code,pre{font:14px/1.65 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}pre{background:#0b0b0d;padding:15px;border-radius:10px}
table{width:100%;border-collapse:collapse;text-align:right;font-size:14px}th,td{padding:12px 9px;border-bottom:1px solid var(--line);white-space:nowrap}th{font-weight:500}td:first-child,th:first-child{text-align:left;padding-left:0}details{border-bottom:1px solid var(--line);padding:17px 0}summary{cursor:pointer;font-weight:550}details p{margin-top:10px}#scores{overflow:auto}.note{font-size:14px;margin-top:12px}
@media(max-width:680px){header{padding:14px 0}header strong{font-size:20px}nav button{padding:10px 12px;font-size:14px}body{font-size:15px}.bar{grid-template-columns:1fr auto auto;gap:4px 8px}.bar .track{grid-row:2;grid-column:1/-1}.bar i{height:7px}.bar span:last-child{min-width:65px}table,tbody,thead,tr,td,th{display:block}thead{display:none}tr{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line);padding:10px 0;gap:8px}td{border:0;padding:0;text-align:left}td:first-child{grid-column:1/-1;font-weight:700}td:not(:first-child):before{content:attr(data-title);display:block;font-size:12px;color:#bdbdc2}.actions button{width:100%}}
</style>
<header><strong><em>✳</em> Mycelium</strong><small>${provenance}</small></header>
<main><h1>Build performance<em>.</em></h1>
<div class="row"><select aria-label="Workload" id="study"></select><p id="counts"></p></div>
<nav aria-label="Select an optimization goal"><button data-k="compute">Compute</button><button data-k="speed">Speed</button><button data-k="size">Size</button></nav>
<section><div aria-live="polite"><div class="label" id="target"></div><div id="big"></div><p id="reason"></p></div><div id="bars"></div>
<div id="settings"></div></section>
<p class="note">Shorter bars are better. Striped builds changed a result or used more compute on at least one input. All timings are local.</p>
<h2>Measurements</h2><div id="scores"></div>
<p class="note">CU = compute units. Times are in microseconds. p50 is the median, and p95 is the time at or below which 95% of calls finished in a round.</p>
<div id="evidence"></div>
<details><summary>How are builds selected?</summary><p>Every candidate must match the sampled outcomes, successful account state, return data and custom error codes. A single increase in CU on either path rules it out. Compute favors the lowest mean for successful calls. Size favors the smallest eligible binary.</p>
<p>Speed requires 200 distinct successful inputs and nine or more rounds. A candidate needs at least 5% lower successful p95, no increase in successful p50, and lower p95 in at least 80% of rounds. Rejection timing is reported separately. This is a screening rule. Repeat on a quiet machine before acting.</p>
<p id="method"></p><p>Simulation excludes compilation, transaction preparation, decoding, signing, RPC and network time. It includes the JavaScript to native call. No fees or confirmation times were measured. Signature checks were disabled. Sampled matches cannot prove equivalence.</p></details>
<details><summary>Builds and reproducibility</summary><pre id="info"></pre></details>
<div class="actions"><button id="json">Download results ↓</button><button id="md">Save PR summary ↓</button></div>
</main><script type="application/json" id="payload">${JSON.stringify(reports).replaceAll("<", "\\u003c")}</script><script>
(${render.toString()})(${advisory.toString()});
</script></html>`;
}
function render(advisory) {
  const el = (id) => document.getElementById(id);
  const all = JSON.parse(el("payload").textContent),
    sel = el("study");
  const n = (x) => x.toLocaleString("en-US", { maximumFractionDigits: 3 });
  const node = (tag, parent, text, cls = "") => {
    const a = document.createElement(tag);
    a.textContent = text ?? "";
    a.className = cls;
    parent.append(a);
    return a;
  };
  const clear = (id) => {
    const target = el(id);
    target.replaceChildren();
    return target;
  };
  const save = (name, body) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([body], { type: "application/octet-stream" }),
    );
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  const titles = {
    demo: "Tiered fee · Rust profiles",
    languages: "Fee floor · Four languages",
  };
  all.forEach((s, i) =>
    sel.add(new Option(titles[s.mode] || s.compiler.package, String(i))),
  );
  let key = "compute";
  function show() {
    const d = all[sel.selectedIndex],
      base = d.rows[0],
      w = d.rows.find((x) => x.label === d.goals[key]);
    document
      .querySelectorAll("nav button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.k === key)),
      );
    const [name, unit, score] = {
      compute: ["Mean per success", " CU", (r) => r.success.mean],
      speed: ["Local p95 per success", " µs", (r) => r.time.success.p95],
      size: ["Program size", " B", (r) => r.bytes],
    }[key];
    const fmt = (r) => n(score(r)) + unit;
    el("counts").textContent =
      n(d.good) +
      " successes · " +
      n(d.fail) +
      " expected errors · " +
      d.rounds +
      " rounds";
    el("target").textContent =
      name + " / " + (w === base ? "Retain Rust" : w.label);
    el("big").textContent =
      w === base ? fmt(base) + " · Keep Rust" : fmt(base) + " → " + fmt(w);
    const percent = (100 * (1 - score(w) / score(base))).toFixed(1);
    el("reason").textContent =
      w === base
        ? key === "speed"
          ? "No eligible build cleared the speed rule. A lower compute count alone does not show a speedup."
          : "No eligible build improved on Rust for this goal."
        : percent +
          "% lower than Rust. All sampled results and error codes matched. No input used more CU.";
    const max = Math.max(...d.rows.map(score));
    const bars = clear("bars");
    for (const r of d.rows) {
      const a = node(
        "div",
        bars,
        "",
        "bar " + (r === w ? "chosen" : r.valid ? "" : "excluded"),
      );
      node("span", a, r.label);
      node("i", node("div", a, "", "track")).style.width =
        (100 * score(r)) / max + "%";
      node("b", a, fmt(r));
      node(
        "span",
        a,
        r === w
          ? "Selected"
          : r === base
            ? "Baseline"
            : r.valid
              ? "Eligible"
              : "Excluded",
      );
    }
    const settings = clear("settings");
    if (w !== base && w.options) {
      const toml =
        [
          "[profile.release]",
          ...Object.entries(w.options).map(
            ([k, v]) =>
              k.toLowerCase().replaceAll("_", "-") +
              " = " +
              (/^\d+$/.test(v) ? v : JSON.stringify(v)),
          ),
        ].join("\n") + "\n";
      const det = node("details", settings);
      node("summary", det, "Try these compiler settings");
      node(
        "p",
        det,
        "Merge these overrides into the existing workspace release profile. Keep your other settings and replay your own fixtures.",
      );
      node("pre", det, toml);
      node("button", det, "Save Cargo settings ↓").onclick = () =>
        save("profile-" + w.label.slice(0, -3) + ".toml", toml);
    }
    const table = node("table", clear("scores")),
      head = node("tr", node("thead", table)),
      body = node("tbody", table);
    const titles = [
      "Build",
      "Mean CU",
      "Peak CU",
      "p50 µs",
      "p95 µs",
      "Error CU",
      "Error p50 µs",
      "Error p95 µs",
      "Bytes",
    ];
    for (const h of titles) node("th", head, h);
    for (const r of d.rows) {
      const row = node("tr", body, "", r === w ? "chosen" : "");
      [
        r.label,
        r.success.mean,
        r.success.max,
        r.time.success.p50,
        r.time.success.p95,
        r.reject.mean,
        r.time.reject.p50,
        r.time.reject.p95,
        r.bytes,
      ].forEach(
        (x, i) => (node("td", row, i ? n(x) : x).dataset.title = titles[i]),
      );
    }
    const ev = clear("evidence");
    if (d.rows.some((r) => !r.valid))
      node("h2", ev, "Why builds were excluded");
    for (const r of d.rows.filter((r) => !r.valid)) {
      const det = node("details", ev),
        a = r.witness;
      node(
        "summary",
        det,
        r.label +
          " · " +
          (r.changed
            ? n(r.changed) + " behavior differences"
            : n(r.increases) + " inputs used more CU"),
      );
      node(
        "p",
        det,
        "First example · " +
          a.name +
          " · " +
          a.before.cu +
          " → " +
          a.after.cu +
          " CU" +
          (a.before.code != null
            ? " · error " +
              a.before.code +
              " → " +
              (a.after.code ?? a.after.outcome)
            : ""),
      );
      node("pre", det, JSON.stringify(a, null, 2));
    }
    el("method").textContent =
      n(d.sampleCount) +
      " timed LiteSVM calls on " +
      d.host.os +
      " " +
      d.host.arch +
      ". One untimed warm-up pass. Input order was shuffled and build order rotated. Each path was repeated to at least 64 calls per round for timing. The table shows medians of the round percentiles. Error CU is the mean per expected rejection.";
    el("info").textContent = JSON.stringify(
      {
        runtime: d.runtime,
        host: d.host,
        distinctSuccesses: d.distinctGood,
        fixturesSha256: d.fixturesSha256,
        samplesSha256: d.samplesSha256,
        compiler: d.compiler,
        profiles:
          d.profiles || d.rows.map(({ label, sha256 }) => ({ label, sha256 })),
      },
      null,
      2,
    );
    el("json").onclick = () =>
      save(d.mode + "-performance.json", JSON.stringify(d, null, 2) + "\n");
    el("md").onclick = () => save(d.mode + "-review.md", advisory(d));
  }
  sel.onchange = show;
  document.querySelectorAll("nav button").forEach(
    (b) =>
      (b.onclick = () => {
        key = b.dataset.k;
        show();
      }),
  );
  show();
}
