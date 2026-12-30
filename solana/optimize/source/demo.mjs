import { inputs } from "../local/generate-demo.mjs";
import { optimize } from "./source.mjs";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

export function example(n) {
  const sample = inputs(n);
  for (const [i, x] of [4999, 5000, 5001].entries())
    sample.cases[9 + i].u64le = [String(x), "8000", "9999", "125"];
  return sample;
}
// Calculate fees independently with integer arithmetic. The total weight
// equals the amount plus up to 5000 full-rate units.
export function oracle(i, c, before) {
  if (c.expected !== "success") return;
  const [amount, rate, cap, discount] = [0, 8, 16, 24].map((off) => c.data.readBigUInt64LE(off));
  const weight = amount + (amount > 5000n ? 5000n : amount);
  const charge = (weight * rate * (10000n - discount)) / 200000000n;
  const output = before.accounts.find(
    (a) => a.address === "3qbR1eZRqXUWroWKKYhbDmR3FfqTHfqSU8zZSxtANzYh",
  );
  assert.equal(output.data.length, 8);
  assert.equal(output.data.readBigUInt64LE(), charge < cap ? charge : cap, "Incorrect fee at " + c.name);
}
export function demo(dir, n = 1000) {
  mkdirSync(dir, { mode: 0o700 });
  const fixture = join(dir, "tiered-fee.json");
  writeFileSync(fixture, JSON.stringify(example(n), null, 2) + "\n", { mode: 0o600, flag: "wx" });
  const s = optimize(
    join(dir, "review"),
    fileURLToPath(new URL("./example/Cargo.toml", import.meta.url)),
    fixture,
    oracle,
  );
  assert.equal(s.success, n);
  assert.equal(s.errors, 14);
  assert(s.selection && s.selection.builds.every((b) => b.changed === 0));
  console.log("PASS · Rust baseline matched the independent fee calculation.");
  return s;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  demo(process.argv[2]);
