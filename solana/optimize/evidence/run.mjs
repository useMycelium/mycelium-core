import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { digest } from "../../fixtures.mjs";
import { verify } from "./verify.mjs";
import { suite } from "./suite.mjs";

const [mode, dir, ...extra] = process.argv.slice(2);
assert(
  ["demo", "verify"].includes(mode) && dir && !extra.length,
  "Use demo NEW_DIRECTORY or verify EXISTING_DIRECTORY",
);
if (mode === "demo") mkdirSync(dir, { mode: 0o700 });
const data = suite();
const raw = JSON.stringify(data);
const id = digest(raw);
const info = {
  counter: [
    "Outcome changed",
    "Amount 1 was accepted at 50 CU. The new guard rejects it with error 13 at 45 CU. The early exit is a regression.",
  ],
  rounding: [
    "Output changed",
    "For 334 cents, the recorded account value rose from 1 to 2.",
  ],
  codes: [
    "Custom errors changed",
    "Both builds rejected eight invalid inputs. Rust returned 2 and Rootbit returned 13 on each.",
  ],
  cost: [
    "Rejections cost more",
    "All sampled outcomes matched. Eight rejections used more compute. The first went from 31 to 55 CU.",
  ],
  shared: [
    "Reference disagreed",
    "The same deliberately altered Rust binary ran on both sides. Every case matched. Moving the tier boundary from 5,000 to 4,999 changed 40 successful results. The first was 3,949 instead of 3,950.",
  ],
};
const files = { "results.json": raw };
const summary =
  "Five intentional changes detected. Five unchanged controls passed.";
const rebuild =
  "Fixtures contain inputs and account setup. The runner deletes temporary tiered-fee binaries after each run. Run demo again in a new output directory to rebuild and replay them.";
let markdown = "# Mycelium control suite\n\n" + summary + "\n\n";
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const cards = [...data.groups]
  .reverse()
  .map(({ id, title, result: r, control }) => {
    const [verdict, desc] = info[id];
    const spec = r.specification;
    const proof = spec
      ? spec.issues +
        " differences across " +
        spec.checked +
        " successful outputs"
      : "Not run";
    const input = id + "-case.json";
    const matched =
      control.cases === 1 ? "1 case matched" : control.cases + " cases matched";
    files[input] = JSON.stringify(r.input, null, 2) + "\n";
    markdown +=
      "## " +
      title +
      " · " +
      verdict +
      "\n\n" +
      desc +
      "\n\n" +
      "First case · \`" +
      r.first.name +
      "\`  \nBehavior differences · " +
      r.differences +
      " of " +
      r.cases +
      "  \nUnchanged control · " +
      matched +
      "\n\n";
    const details = {
      case: r.input.cases[0],
      first: r.first,
      comparison: r.records
        .filter((p) => p.rows.some((row) => row.name === r.first.name))
        .map((p) => ({
          before: p.before,
          after: p.after,
          fixturesSha256: p.fixturesSha256,
        })),
    };
    return (
      "<article><small>" +
      esc(verdict) +
      "</small><h2>" +
      esc(title) +
      "</h2><p>" +
      esc(desc) +
      "</p><dl><dt>Behavior differences</dt><dd>" +
      r.differences +
      " of " +
      r.cases +
      "</dd><dt>Integer reference</dt><dd>" +
      proof +
      "</dd><dt>Unchanged control</dt><dd>" +
      matched +
      "</dd></dl><details><summary>Inspect the first case</summary><pre>" +
      esc(JSON.stringify(details, null, 2)) +
      '</pre><a href="' +
      input +
      '" download>Download fixture</a></details></article>'
    );
  })
  .join("");
const scope =
  "Controlled LiteSVM examples. Signature checks were disabled. The integer reference covers successful tiered-fee outputs only. No Lean proof, independent runtime check or production audit was performed.";
files["review.md"] =
  markdown +
  scope +
  "\n\n" +
  rebuild +
  "\n\nresults.json SHA-256 · \`" +
  id +
  "\`\n";
files["index.html"] =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;"><title>Mycelium · Replay controls</title><style>body{max-width:810px;margin:50px auto;padding:0 5%;background:#0b0b0c;color:#fbfaf7;font:16px/1.55 system-ui}small,a,summary{color:#ff8645}small{font:600 13px monospace;text-transform:uppercase;letter-spacing:1px}h1,h2{letter-spacing:-.04em;line-height:1.15;margin:12px 0}h1{font-size:clamp(32px,6vw,56px)}article{margin:20px 0;background:#151517;border:1px solid #363639;padding:clamp(15px,4vw,32px);border-radius:16px}p,dt{color:#c1c1c7}dl{display:grid;grid-template-columns:auto 1fr;gap:8px}dd{margin:0;text-align:right}summary{cursor:pointer}pre,code{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:580px){dl{display:block}dd{text-align:left;margin-bottom:9px}}</style><small>Mycelium / Replay controls</small><h1>When both builds are wrong</h1><p>' +
  summary +
  "</p><p>" +
  scope +
  "</p>" +
  cards +
  "<p>" +
  rebuild +
  "</p>" +
  '<a href="results.json" download>Full replay results</a> · <a href="review.md" download>Review notes</a><p>results.json SHA-256</p><code>' +
  id +
  "</code></html>";
if (mode === "demo") {
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(dir, name), text, { flag: "wx", mode: 0o600 });
} else verify(dir, files);
console.log("PASS · " + summary);
console.log(
  "Shared fee error · 0 differences between identical builds · 40 of 1,000 successful outputs disagreed with the integer reference.",
);
console.log(
  mode === "demo"
    ? resolve(dir, "index.html")
    : "All report files match the fresh replay.",
);
