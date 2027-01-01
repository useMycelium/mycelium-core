const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const num = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const labels = {
  rust: "Rust release",
  speed: "Speed",
  balanced: "Balanced",
  level1: "Level 1",
  size: "Size",
  compact: "Compact",
  thin: "Thin LTO",
  fat2: "Fat LTO · 2",
  fatS: "Fat LTO · s",
};
export function overview(s) {
  const winner = s.selection?.builds.find((b) => b.sha256 === s.selected.sha256);
  const first = s.baseline,
    last = winner?.after ?? first,
    saved = 100 * (1 - last.successCU / first.successCU);
  const rows = s.profiles
    .map((p) => {
      const base = p.label === "rust.so";
      const build = s.selection?.builds.find((b) => b.label === p.label);
      const selected = build && build === winner;
      const stats = base ? first : build?.after;
      const label = labels[p.label.slice(0, -3)];
      const detail = build?.issue;
      const profile =
        Object.entries(p.options)
          .map(([k, v]) => k.toLowerCase().replaceAll("_", "-") + "=" + v)
          .join(" · ") || "Unmodified release profile";
      const reason = p.duplicate
        ? "Same binary as " + p.duplicate
        : base
          ? "Baseline"
          : selected
            ? "Selected"
            : build.changed
              ? num(build.changed) + " mismatches"
              : build.increases
                ? num(build.increases) + " cost increases"
                : build.decision === "eligible"
                  ? "Eligible"
                  : "No saving";
      return `<details class="row ${selected ? "selected" : ""}">
    <summary><span>${label}</span>
    <span>${stats ? num(stats.successCU / s.success) : "—"}</span>
    <span>${stats ? num(stats.rejectCU / s.errors) : "—"}</span>
    <span>${num(p.bytes)} B</span>
    <strong>${esc(reason)}</strong></summary>
    <article><b>${esc(profile)}</b>
    ${stats ? `<p>Peak success cost · ${num(stats.peak)} CU</p>` : ""}
    ${detail ? `<p>First affected case · ${esc(detail.name)} · ${esc(detail.result)} · ${detail.before.cu} → ${detail.after.cu} CU</p>` : ""}
    <code>${esc(p.sha256)}</code></article></details>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
 <title>Mycelium · Rust build profiles</title>
 <style>
 *{box-sizing:border-box}body{margin:auto;max-width:1080px;padding:40px 5%;background:#0b0b0c;color:#f8f4ee;font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
 header,footer,nav{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
 header{padding-bottom:20px;border-bottom:1px solid #343435}
 header b{font-size:21px;letter-spacing:-1px}
 small,.label{font:12px/1.5 ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase}
 header b span,small,a,.selected strong{color:#ff8448}
 h1{font-size:clamp(30px,5vw,56px);font-weight:550;line-height:1.15;letter-spacing:-.055em;margin:30px 0 12px}
 h1 span{color:#ff8448;font-size:.55em;display:inline-block;letter-spacing:-.03em}
 p,article,footer{color:#c4c2bf}p{margin:10px 0 18px}
 h2{font-size:21px;letter-spacing:-.03em;margin:26px 0 2px;font-weight:550}
 .grid,summary{display:grid;grid-template-columns:1.1fr .85fr .85fr .85fr 1.5fr;align-items:center;gap:10px;padding:14px 16px;font-size:14px;font-variant-numeric:tabular-nums}
 .grid{color:#b7b6b3;font-size:13px}
 summary{cursor:pointer;border-top:1px solid #303031}summary:hover{background:#232324}
 summary span:first-child:before{content:"＋ ";color:#ff8448}
 details[open] summary span:first-child:before{content:"− "}
 .selected{background:#281a13}
 section{border:1px solid #303031;border-radius:16px;background:#151516;overflow:hidden}
 article{font-size:14px;padding:4px 18px 18px}code{font-size:12px}
 a{text-underline-offset:4px}nav{justify-content:flex-start;margin-top:24px;gap:18px;font-size:14px}
 .save{display:inline-block;padding:12px 16px;border-radius:9px;background:#ff712b;color:#121212;text-decoration:none;font-weight:650}
 footer{border-top:1px solid #303031;font-size:13px;padding-top:18px;margin-top:28px}
 @media(max-width:740px){body{padding-top:22px}.grid{display:none}summary{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;font-size:14px}
 summary span:first-child{grid-column:1/-1;font-weight:bold}summary strong{grid-column:1/-1}
 summary span:nth-child(2):before,summary span:nth-child(3):before,summary span:nth-child(4):before{display:block;font-size:12px;color:#b7b6b3}
 summary span:nth-child(2):before{content:"Mean CU"}summary span:nth-child(3):before{content:"Error CU"}summary span:nth-child(4):before{content:"Size"}}
 </style>
 <header><b>Mycelium<span>.</span></b><small>Rust profiles / v0.43</small></header>
 <h1>${winner ? num(first.successCU / s.success) + " → " + num(last.successCU / s.success) + " CU <span>" + saved.toFixed(1) + "% less</span>" : "Keep the Rust baseline"}</h1>
 <p>${esc(s.compiler.package)} · ${num(s.success)} successful calls and ${num(s.errors)} expected errors per distinct build.</p>
 <p>${winner ? "Selected " + esc(s.selected.label) + " for the lowest average success cost among matching builds. No tested case cost more." : s.unique === 1 ? "All profiles produced identical bytes." : "No alternative matched every case while reducing average success CU without any per-case increase."}</p>
 <h2>${s.profiles.length} profiles · ${s.unique} distinct builds</h2>
 <p>Expand a row for settings, hashes and the first affected input. Duplicate builds share the original result.</p>
 <section><div class="grid"><span>Profile</span><span>Mean CU</span><span>Mean error CU</span><span>Size</span><span>Decision</span></div>${rows}</section>
 <nav>${winner ? '<a class="save" href="report/selected.so" download>Selected .so ↓</a>' : ""}
 ${s.selection ? '<a href="report/index.html">Replay details ↗</a>' : '<a href="baseline.json" download>Baseline replay ↓</a>'}
 <a href="builds.json" download>Build record ↓</a></nav>
 <footer>Local LiteSVM replay with signature checks disabled. Results apply to the sampled inputs. Keep test binaries and reports local. ${s.oracle === "tiered-fee-v1" ? "The Rust baseline also matched the independent tiered-fee calculation." : ""}</footer></html>`;
}
