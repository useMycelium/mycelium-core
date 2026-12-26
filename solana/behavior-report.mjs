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
  const get = (key) => rows.find((r) => r.name === key).report;
  const changed = rows
    .filter((x) => x.report.status === "different")
    .sort((a, b) => b.report.counts.differences - a.report.counts.differences);
  const fee = get("fee port"),
    guard = get("guard code"),
    cap = get("CU cap");
  const sameFee =
    fee.suites[0].sha256 === guard.suites[0].sha256 &&
    fee.after.sha256 === guard.after.sha256 &&
    fee.matchedCU.before?.n === fee.samples &&
    guard.matchedCU.before?.n === fee.samples &&
    guard.matchedCU.after.mean === fee.matchedCU.after.mean &&
    cap.before.sha256 === fee.after.sha256 &&
    cap.after.sha256 === fee.before.sha256 &&
    cap.suites[0].sha256 === fee.suites[0].sha256 &&
    cap.matchedCU.before?.n === fee.samples &&
    cap.matchedCU.before.mean === fee.matchedCU.after.mean &&
    cap.matchedCU.after.mean === fee.matchedCU.before.mean;
  if (
    !sameFee ||
    changed.length !== 5 ||
    changed.some((x) => !x.report.counts.differences) ||
    !cap.budget ||
    !cap.counts.overBudget
  )
    return tableGraphic(rows, total);
  const paper = "#f7f5ef",
    light = "#b6b7b9",
    shade = "#888a8d",
    amber = "#ff762f",
    grid = "#353638";
  const T = (
    x,
    y,
    size,
    str,
    color = paper,
    weight = 400,
    anchor = "start",
    extra = "",
  ) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" font-weight="' +
    weight +
    '" text-anchor="' +
    anchor +
    '" fill="' +
    color +
    '" ' +
    extra +
    ">" +
    esc(str) +
    "</text>";
  const L = (x1, y1, x2, y2, c = grid, dash = "") =>
    '<line x1="' +
    x1 +
    '" y1="' +
    y1 +
    '" x2="' +
    x2 +
    '" y2="' +
    y2 +
    '" stroke="' +
    c +
    '" stroke-width="1.5" stroke-dasharray="' +
    (dash || "none") +
    '"/>';
  const mono = 'font-family="monospace" letter-spacing="1.3"';
  const left = 64,
    split = 946;
  const bars = [
    ["Rootbit", guard.matchedCU.before.mean, "#96d7ca"],
    ["Rust", fee.matchedCU.after.mean, "#f1d6ab"],
    ["Rattlec", fee.matchedCU.before.mean, amber],
  ];
  const top = Math.max(
    10,
    Math.ceil(Math.max(...bars.map((a) => a[1])) / 10) * 10,
  );
  const axisX = 331,
    axisW = 427,
    max = Math.max(10, changed[0].report.counts.differences);
  const steps = Math.max(1, Math.floor(Math.log10(max)));
  const axisEnd = Math.max(10, 10 ** steps, max);
  const X = (n) => axisX + (Math.log10(n) / Math.log10(axisEnd)) * axisW;
  const count = rows.filter((r) => r.report.status === "sampled-match").length;
  const cy = 684,
    Y = (n) => cy - (n / top) * 295;
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" role="img" aria-label="Behavior differences on a logarithmic scale and mean compute units per matched fee calculation" font-family="Arial, Helvetica, sans-serif"><rect width="1600" height="900" fill="#0b0c0e"/>';
  svg +=
    '<g transform="translate(52 26) scale(.58)"><g fill="#FF6A1A" transform="translate(6 6) scale(.9)"><path d="M50.3 40.2L49.7 39.4L48.4 37.8L47.3 36.1L46.3 34.3L45.4 32.5L44.5 30.6L44.1 29.7Q43.4 29.2 43.3 30.0L43.8 30.9L44.6 32.9L45.5 34.7L46.5 36.6L47.6 38.4L48.8 40.1L49.4 40.9Q50.4 41.3 50.3 40.2Z"/><path d="M60.3 53.5L59.9 52.6L59.0 50.6L58.0 48.8L56.8 47.0L55.5 45.3L54.1 43.7L52.6 42.2L51.1 40.8L49.5 39.4L47.8 38.2L46.0 37.0L44.2 36.0L42.4 34.9L40.5 34.0L38.6 33.1L36.7 32.3L35.7 31.9Q34.9 32.0 35.4 32.8L36.3 33.2L38.2 34.0L40.0 34.9L41.9 35.9L43.6 36.9L45.3 38.0L47.0 39.2L48.6 40.5L50.1 41.8L51.6 43.3L52.9 44.8L54.2 46.4L55.3 48.0L56.4 49.7L57.3 51.5L58.0 53.4L58.4 54.3Q60.1 55.5 60.3 53.5Z"/><path d="M58.8 37.3L58.6 36.3L58.1 34.2L57.5 32.2L56.8 30.2L56.1 28.3L55.2 26.4L54.4 24.5L53.5 22.6L53.0 21.7Q52.3 21.2 52.2 22.0L52.6 23.0L53.5 24.9L54.3 26.8L55.0 28.7L55.7 30.6L56.3 32.6L56.8 34.5L57.3 36.5L57.5 37.6Q58.4 38.5 58.8 37.3Z"/><path d="M59.5 25.0L59.4 24.0L59.3 21.9L59.0 19.8L58.5 17.8L57.9 15.7L57.3 13.8L56.9 12.8Q56.4 12.3 56.3 13.0L56.6 14.0L57.2 16.0L57.7 18.0L58.1 20.0L58.3 22.0L58.5 24.0L58.5 25.1Q59.1 25.9 59.5 25.0Z"/><path d="M64.1 65.5L63.8 64.5L63.2 62.5L62.6 60.6L62.0 58.6L61.4 56.6L60.9 54.7L60.5 52.7L60.1 50.7L59.8 48.7L59.6 46.6L59.4 44.6L59.3 42.5L59.1 40.5L59.0 38.4L59.0 36.4L59.0 34.3L59.1 32.3L59.2 30.2L59.3 28.2L59.5 26.1L59.8 24.1L60.1 22.1L60.4 20.0L60.8 18.0L61.2 16.0L61.6 13.9L61.8 12.9Q61.5 12.1 60.9 12.7L60.7 13.8L60.3 15.8L59.8 17.8L59.4 19.8L59.0 21.9L58.6 23.9L58.3 26.0L58.0 28.0L57.8 30.1L57.6 32.2L57.4 34.3L57.3 36.4L57.3 38.5L57.3 40.6L57.4 42.6L57.4 44.7L57.5 46.8L57.6 48.9L57.8 51.0L58.0 53.1L58.3 55.2L58.7 57.3L59.2 59.3L59.6 61.3L60.1 63.4L60.5 65.4L60.8 66.4Q63.2 68.8 64.1 65.5Z"/><path d="M86.7 51.0L87.1 50.0L88.0 48.1L88.8 46.2L89.5 44.2L90.0 42.2L90.4 40.1L90.6 39.1Q90.4 38.3 89.9 38.9L89.6 39.9L89.1 42.0L88.6 43.9L87.9 45.8L87.1 47.7L86.2 49.5L85.7 50.5Q85.8 51.6 86.7 51.0Z"/><path d="M74.7 62.7L75.6 62.2L77.3 61.0L79.0 59.7L80.7 58.4L82.2 56.9L83.6 55.3L84.9 53.6L86.1 52.0L87.4 50.3L88.6 48.7L89.9 47.1L91.2 45.4L92.5 43.8L93.8 42.2L94.4 41.4Q94.6 40.4 93.6 40.7L93.0 41.5L91.6 43.1L90.3 44.7L89.0 46.3L87.6 47.9L86.3 49.5L85.0 51.1L83.7 52.7L82.4 54.3L81.0 55.7L79.5 57.1L77.9 58.3L76.3 59.4L74.5 60.4L73.6 60.9Q72.6 62.8 74.7 62.7Z"/><path d="M90.3 57.5L91.2 57.1L93.1 56.2L94.9 55.1L96.7 54.0L98.4 52.8L100.1 51.6L101.7 50.3L103.3 49.0L104.1 48.3Q104.4 47.5 103.5 47.6L102.7 48.3L101.1 49.5L99.5 50.8L97.8 51.9L96.1 53.1L94.3 54.1L92.5 55.0L90.6 55.9L89.7 56.3Q88.9 57.4 90.3 57.5Z"/><path d="M63.0 67.6L64.0 67.2L65.9 66.5L67.8 65.7L69.8 65.0L71.7 64.2L73.6 63.4L75.5 62.7L77.5 62.0L79.4 61.3L81.4 60.6L83.3 60.0L85.3 59.3L87.3 58.7L89.2 58.0L91.2 57.4L93.2 56.9L95.2 56.3L97.2 55.8L99.2 55.2L101.2 54.7L103.1 54.1L105.1 53.6L107.1 53.0L109.1 52.4L110.1 52.1Q110.8 51.4 109.9 51.2L108.9 51.5L106.9 52.0L104.9 52.5L102.9 53.0L100.8 53.5L98.8 53.9L96.8 54.4L94.8 54.9L92.8 55.4L90.8 55.9L88.7 56.4L86.7 56.9L84.7 57.5L82.7 58.1L80.7 58.6L78.7 59.2L76.7 59.8L74.7 60.3L72.7 61.0L70.8 61.6L68.8 62.2L66.8 62.8L64.9 63.4L62.9 64.0L61.9 64.3Q59.6 66.9 63.0 67.6Z"/><path d="M74.2 78.0L75.1 78.5L76.9 79.4L78.8 80.3L80.8 81.1L82.8 81.8L84.7 82.5L86.7 83.2L88.7 83.8L90.7 84.4L92.7 85.0L93.7 85.3Q94.7 85.0 94.0 84.2L93.0 83.9L91.0 83.2L89.1 82.6L87.1 81.9L85.2 81.2L83.3 80.4L81.4 79.7L79.5 78.8L77.7 77.9L76.0 76.9L75.1 76.3Q73.2 76.4 74.2 78.0Z"/><path d="M83.6 85.9L84.5 86.4L86.3 87.5L88.2 88.4L90.2 89.2L92.1 89.9L94.1 90.5L95.1 90.9Q96.1 90.7 95.4 89.9L94.4 89.6L92.5 88.9L90.6 88.1L88.7 87.3L87.0 86.3L85.2 85.3L84.3 84.7Q83.0 84.7 83.6 85.9Z"/><path d="M61.2 67.2L61.9 67.9L63.4 69.3L65.0 70.8L66.5 72.2L68.1 73.5L69.8 74.9L71.4 76.2L73.1 77.4L74.7 78.7L76.3 80.0L77.9 81.3L79.5 82.6L81.0 83.9L82.6 85.3L84.2 86.6L85.7 88.0L87.2 89.4L88.7 90.8L90.2 92.3L91.7 93.7L92.4 94.4Q93.6 94.7 93.3 93.6L92.6 92.8L91.1 91.3L89.7 89.8L88.3 88.3L86.8 86.9L85.3 85.4L83.8 84.0L82.2 82.6L80.7 81.2L79.2 79.8L77.7 78.4L76.1 77.0L74.6 75.6L73.0 74.2L71.5 72.9L70.0 71.5L68.5 70.0L67.1 68.6L65.7 67.1L64.4 65.5L63.7 64.8Q60.4 63.8 61.2 67.2Z"/><path d="M59.4 82.1L59.1 83.1L58.6 85.1L58.0 87.0L57.2 88.9L56.3 90.7L55.3 92.5L54.3 94.3L53.2 96.0L52.0 97.7L50.9 99.4L50.3 100.3Q50.2 101.4 51.2 100.9L51.8 100.1L53.0 98.4L54.2 96.7L55.4 95.0L56.5 93.2L57.6 91.4L58.6 89.5L59.5 87.6L60.3 85.6L60.9 83.6L61.2 82.6Q60.7 80.9 59.4 82.1Z"/><path d="M60.3 95.0L60.6 96.0L61.3 97.9L62.1 99.9L63.0 101.8L64.0 103.6L65.1 105.4L65.7 106.3Q66.6 106.7 66.5 105.7L66.0 104.8L65.0 103.1L64.0 101.3L63.2 99.4L62.5 97.5L61.9 95.5L61.6 94.6Q60.6 93.7 60.3 95.0Z"/><path d="M60.7 65.7L60.6 66.7L60.4 68.8L60.2 70.9L60.0 72.9L59.8 75.0L59.6 77.1L59.4 79.1L59.3 81.2L59.2 83.4L59.1 85.5L59.2 87.6L59.4 89.7L59.7 91.8L60.0 93.8L60.2 95.9L60.4 97.9L60.5 100.0L60.7 102.0L60.8 104.1L61.0 106.2L61.0 107.2Q61.7 108.2 62.2 107.1L62.2 106.1L62.1 104.0L62.1 102.0L62.0 99.9L61.9 97.8L61.8 95.7L61.7 93.6L61.5 91.6L61.3 89.5L61.2 87.5L61.3 85.5L61.4 83.5L61.6 81.5L61.9 79.4L62.2 77.4L62.5 75.3L62.8 73.3L63.2 71.3L63.6 69.3L64.0 67.2L64.2 66.2Q62.9 63.0 60.7 65.7Z"/><path d="M40.3 77.3L39.6 78.1L38.3 79.7L37.0 81.4L35.9 83.2L34.9 85.0L33.9 86.8L33.4 87.7Q33.4 88.6 34.2 88.2L34.7 87.3L35.7 85.5L36.8 83.7L37.9 82.0L39.2 80.4L40.5 78.9L41.2 78.1Q41.4 76.9 40.3 77.3Z"/><path d="M50.4 69.7L49.5 70.3L47.7 71.4L46.0 72.6L44.3 73.8L42.7 75.1L41.1 76.4L39.5 77.7L37.8 78.8L36.0 79.8L34.2 80.8L32.4 81.7L30.5 82.5L28.6 83.3L26.7 83.9L25.7 84.3Q25.0 85.0 26.0 85.2L27.0 84.9L29.0 84.3L30.9 83.6L32.9 82.8L34.8 81.9L36.7 81.0L38.5 80.0L40.3 78.9L42.0 77.7L43.7 76.4L45.4 75.2L47.0 74.1L48.8 73.0L50.5 72.0L51.4 71.5Q52.4 69.7 50.4 69.7Z"/><path d="M27.9 79.7L27.2 80.4L25.8 82.0L24.6 83.7L23.5 85.5L22.4 87.3L21.5 89.2L21.0 90.1Q21.1 90.7 21.6 90.4L22.1 89.5L23.1 87.6L24.1 85.9L25.2 84.2L26.5 82.6L27.9 81.0L28.6 80.3Q28.7 79.4 27.9 79.7Z"/><path d="M38.6 73.0L37.7 73.5L35.7 74.3L33.9 75.3L32.1 76.4L30.4 77.6L28.7 78.9L27.0 80.1L25.3 81.2L23.6 82.3L21.8 83.4L20.1 84.5L18.3 85.6L17.5 86.2Q17.1 86.9 17.9 86.9L18.8 86.3L20.5 85.3L22.3 84.2L24.1 83.2L25.9 82.1L27.6 81.0L29.4 79.8L31.0 78.6L32.8 77.5L34.5 76.5L36.3 75.6L38.2 74.8L39.2 74.4Q40.1 73.2 38.6 73.0Z"/><path d="M22.3 74.2L21.3 74.3L19.2 74.7L17.2 75.1L15.2 75.6L13.2 76.2L11.2 76.7L10.2 77.0Q9.7 77.6 10.4 77.7L11.4 77.5L13.4 76.9L15.4 76.4L17.4 76.0L19.4 75.6L21.4 75.3L22.5 75.2Q23.2 74.5 22.3 74.2Z"/><path d="M61.8 64.3L60.9 64.7L58.9 65.6L57.0 66.4L55.1 67.3L53.2 68.1L51.4 69.0L49.5 69.7L47.6 70.4L45.7 71.0L43.7 71.6L41.7 72.1L39.7 72.6L37.7 73.0L35.7 73.3L33.7 73.6L31.7 73.7L29.6 73.9L27.5 73.9L25.5 74.0L23.4 74.0L21.4 74.0L19.3 73.9L17.3 73.8L15.2 73.7L13.1 73.5L11.1 73.3L10.0 73.2Q9.3 73.6 10.0 74.1L11.0 74.2L13.0 74.5L15.1 74.7L17.2 74.9L19.2 75.1L21.3 75.2L23.4 75.3L25.5 75.3L27.6 75.3L29.7 75.3L31.7 75.3L33.8 75.2L35.9 75.0L38.0 74.8L40.1 74.5L42.2 74.1L44.2 73.6L46.3 73.2L48.3 72.6L50.3 72.1L52.3 71.4L54.3 70.7L56.2 69.9L58.2 69.2L60.1 68.6L62.1 67.9L63.1 67.6Q65.2 64.9 61.8 64.3Z"/><path d="M47.8 58.4L46.9 57.9L45.1 56.9L43.4 55.7L41.8 54.5L40.2 53.2L38.7 51.9L37.3 50.4L35.9 49.0L34.5 47.4L33.1 45.9L31.8 44.3L30.5 42.7L29.8 41.9Q28.9 41.5 29.1 42.5L29.7 43.3L31.0 45.0L32.2 46.6L33.6 48.2L34.9 49.8L36.3 51.4L37.8 52.9L39.3 54.3L40.8 55.7L42.5 57.1L44.2 58.3L46.0 59.4L46.8 60.0Q48.7 60.0 47.8 58.4Z"/><path d="M31.5 53.7L30.5 53.7L28.4 53.5L26.3 53.5L24.2 53.6L22.1 53.8L20.1 54.0L19.1 54.1Q18.3 54.7 19.1 55.0L20.2 54.9L22.2 54.8L24.3 54.6L26.3 54.6L28.4 54.7L30.4 54.8L31.4 54.9Q32.5 54.4 31.5 53.7Z"/><path d="M63.2 64.4L62.3 64.0L60.4 63.1L58.4 62.3L56.5 61.5L54.5 60.8L52.6 60.0L50.7 59.3L48.7 58.5L46.7 57.8L44.7 57.2L42.7 56.6L40.7 56.0L38.7 55.5L36.7 54.9L34.7 54.4L32.7 53.9L30.8 53.3L28.9 52.6L27.0 51.8L25.1 50.9L23.3 50.0L21.5 49.0L20.5 48.5Q19.5 48.6 20.0 49.5L20.9 50.0L22.7 51.1L24.5 52.0L26.4 53.0L28.3 53.8L30.3 54.6L32.3 55.3L34.3 55.9L36.2 56.5L38.2 57.2L40.2 57.8L42.1 58.5L44.0 59.2L46.0 59.9L47.8 60.7L49.7 61.6L51.6 62.4L53.4 63.3L55.3 64.2L57.1 65.1L59.0 66.0L60.7 67.0L61.7 67.5Q65.1 67.3 63.2 64.4Z"/></g></g>';
  svg +=
    T(131, 73, 38, "Mycelium", paper, 700, "start", 'letter-spacing="-1.4"') +
    T(1536, 68, 21, "BEHAVIORBENCH   /   SOLANA sBPF", light, 400, "end", mono);
  svg += L(64, 113, 1536, 113);
  svg += T(
    left,
    209,
    82,
    fmt(total),
    amber,
    700,
    "start",
    'letter-spacing="-3"',
  );
  svg += T(
    left + Math.max(157, fmt(total).length * 44),
    209,
    73,
    "paired cases",
    paper,
    700,
    "start",
    'letter-spacing="-3"',
  );
  svg +=
    T(1536, 173, 30, "9 build pairs", paper, 600, "end") +
    T(
      1536,
      213,
      24,
      changed.length +
        " changed   /   " +
        count +
        " matched   /   1 over budget",
      light,
      400,
      "end",
    );
  svg += L(left, 257, 1536, 257) + L(split, 293, split, 777);
  svg +=
    T(
      left,
      323,
      35,
      "Cases with different behavior",
      paper,
      700,
      "start",
      'letter-spacing="-.9"',
    ) +
    T(
      left,
      361,
      23,
      "Five changed pairs  ·  Log scale, each tick is 10×",
      light,
    );
  svg +=
    T(
      995,
      323,
      35,
      "Fee calculation cost",
      paper,
      700,
      "start",
      'letter-spacing="-.9"',
    ) +
    T(
      995,
      361,
      23,
      "Mean CU across " + fmt(fee.samples) + " matched calls per build",
      light,
    );
  for (let i = 0; i <= steps; i++) {
    const x = X(10 ** i);
    svg +=
      L(x, 398, x, 718, grid, "4 6") +
      T(x, 755, 21, fmt(10 ** i), light, 400, "middle");
  }
  for (const [i, a] of changed.entries()) {
    const n = a.report.counts.differences;
    const y = 427 + i * 67,
      x = X(n);
    svg +=
      T(left, y + 9, 26, labels.get(a.name)) +
      L(axisX, y, axisX + axisW, y, "#303236");
    svg +=
      '<path d="M' +
      axisX +
      " " +
      y +
      "H" +
      x +
      '" stroke="' +
      amber +
      '" stroke-width="5"/><circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="11" fill="' +
      amber +
      '" stroke="#0b0c0e" stroke-width="3"/>';
    svg += T(894, y + 9, 28, fmt(n), paper, 700, "end");
  }
  for (const n of [0, top / 2, top])
    svg +=
      L(1052, Y(n), 1536, Y(n), grid, n ? "4 6" : "") +
      T(1035, Y(n) + 7, 21, fmt(n), light, 400, "end");
  for (const [i, [name, n, c]] of bars.entries()) {
    const x = 1134 + i * 161,
      y = Y(n);
    svg +=
      '<rect x="' +
      (x - 51) +
      '" width="102" y="' +
      y +
      '" height="' +
      (cy - y) +
      '" rx="5" fill="' +
      c +
      '"/>';
    svg +=
      T(x, y - 13, 32, fmt(n), c, 700, "middle") +
      T(x, 722, 25, name, paper, 500, "middle");
  }
  svg += T(
    995,
    771,
    23,
    "Rust → Rattlec   +" +
      fmt(cap.matchedCU.meanChangePct) +
      "% CU   /   " +
      fmt(cap.budget) +
      "% cap",
    amber,
    600,
  );
  svg +=
    L(64, 806, 1536, 806) +
    T(
      64,
      859,
      22,
      "LiteSVM  ·  Sampled execution  ·  Signature checks disabled",
      light,
    ) +
    T(1536, 859, 23, "usemycelium.tech", paper, 500, "end");
  return svg + "</svg>";
}

function tableGraphic(rows, total) {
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
 <style>*{box-sizing:border-box}body{margin:0 auto;padding:24px 4vw;max-width:1240px;background:#0d0e10;color:#eeeae5;font:16px/1.55 system-ui}header,nav{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}header{padding-bottom:18px;border-bottom:1px solid #353535}h1{font-size:22px;margin:0;letter-spacing:-1px}svg{width:100%;height:auto;display:block}button,a{color:#ff914c;font:inherit;background:none;text-decoration:none;cursor:pointer;border:0;padding:0}button{background:#ff803e;color:#111;font-weight:600;border-radius:8px;padding:8px 16px}h2{letter-spacing:-.04em}summary{cursor:pointer;list-style:none;display:grid;grid-template-columns:1fr 1fr auto;gap:12px;padding:14px 0;align-items:center}summary span:before{content:'+ ';color:#ff803e}details[open]>summary span:before{content:'− '}details{border-top:1px solid #353535}details div{padding:4px 20px 12px;background:#18191c;overflow-wrap:anywhere}details details{margin-top:12px}details details summary{display:block;color:#afaead}b,small,footer{color:#b9b7b5;font-weight:400}em{font:14px monospace;color:#ff914c}pre{white-space:pre-wrap;overflow-wrap:anywhere}details a{margin-right:24px}footer{margin:30px 0;overflow-wrap:anywhere;font-size:14px}#message{color:#ffc391}@media(max-width:640px){summary{grid-template-columns:1fr auto;gap:3px}b{grid-row:2;font-size:14px}svg{display:block}h2{font-size:22px}details div{padding:10px}}</style>
 <header><h1>Mycelium / BehaviorBench</h1><nav>${json("All results", input)}<button id="png">Save PNG ↓</button></nav></header>
 <div role="status" id="message"></div>${svg}
 <h2>Inspect 9 build pairs · ${fmt(total)} paired cases</h2>${cards}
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
