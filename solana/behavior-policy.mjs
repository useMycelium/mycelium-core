import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { parseFixture } from "./fixtures.mjs";

export const policyPath = "solana/behavior-policy.json";
export const validPath = (p) =>
  typeof p === "string" &&
  /^[\w.-]+(?:\/[\w.-]+)*$/.test(p) &&
  !p.split("/").some((s) => s === "." || s === "..");
function fields(x, list) {
  assert.ok(x && typeof x === "object" && !Array.isArray(x));
  assert.ok(Object.keys(x).every((k) => list.includes(k)));
}
export function validatePolicy(policy) {
  fields(policy, ["programs", "samples"]);
  assert.ok(
    Number.isInteger(policy.samples) &&
      policy.samples >= 10 &&
      policy.samples <= 10000,
  );
  assert.ok(
    Array.isArray(policy.programs) &&
      policy.programs.length > 0 &&
      policy.programs.length <= 20,
  );
  const ids = new Set(),
    files = new Set();
  for (const p of policy.programs) {
    fields(p, [
      "id",
      "binary",
      "profile",
      "budget",
      "sources",
      "code",
      "fixture",
    ]);
    assert.ok(
      typeof p.id === "string" &&
        /^[a-z][a-z0-9_-]{0,40}$/.test(p.id) &&
        !ids.has(p.id),
    );
    assert.ok(validPath(p.binary) && !files.has(p.binary));
    assert.ok(Number.isFinite(p.budget) && p.budget >= 0 && p.budget <= 1000);
    assert.ok(
      ["counter-v2", "calc", "crust-calc", "custom"].includes(p.profile),
    );
    if (p.sources !== undefined)
      assert.ok(
        Array.isArray(p.sources) &&
          p.sources.length <= 64 &&
          p.sources.every(validPath) &&
          new Set(p.sources).size === p.sources.length,
      );
    if (p.code !== undefined)
      assert.ok(
        p.profile === "calc" &&
          Number.isInteger(p.code) &&
          p.code >= 0 &&
          p.code <= 4294967295,
      );
    if (p.profile === "custom") assert.ok(validPath(p.fixture));
    else assert.equal(p.fixture, undefined);
    ids.add(p.id);
    files.add(p.binary);
  }
  return policy;
}
// Only the base policy controls execution. Review the candidate as data for future runs.
export function reviewPolicy(base, candidate, read) {
  const blocked = [],
    changes = [];
  try {
    const next = validatePolicy(candidate());
    if (next.samples < base.samples)
      blocked.push(
        "Reduced samples from " + base.samples + " to " + next.samples,
      );
    if (next.samples > base.samples)
      changes.push("Raised samples to " + next.samples);
    for (const p of base.programs) {
      const q = next.programs.find((r) => r.id === p.id);
      if (!q) {
        blocked.push(p.id + " removed from policy");
        continue;
      }
      if (q.budget > p.budget)
        blocked.push(
          p.id + " raised CU cap from " + p.budget + "% to " + q.budget + "%",
        );
      if (q.budget < p.budget)
        changes.push(p.id + " tightened CU cap to " + q.budget + "%");
      if (
        p.profile !== q.profile ||
        p.binary !== q.binary ||
        p.fixture !== q.fixture ||
        (p.code ?? 2) !== (q.code ?? 2)
      )
        blocked.push(
          p.id +
            " changed the binary path, profile, fixture path or expected code",
        );
      if ((p.sources ?? []).some((s) => !q.sources?.includes(s)))
        blocked.push(p.id + " removed a source binding");
      if (p.profile === "custom" && p.fixture === q.fixture) {
        const a = JSON.parse(read("base", p.fixture)),
          b = JSON.parse(read("head", p.fixture));
        parseFixture(b);
        const { cases: old, ...before } = a,
          { cases: updated, ...after } = b;
        const index = new Map(updated.map((c) => [c.name, c]));
        if (
          !isDeepStrictEqual(before, after) ||
          old.some((c) => !isDeepStrictEqual(c, index.get(c.name)))
        )
          blocked.push(
            p.id +
              " changed initial state or removed or altered an existing case",
          );
        else if (updated.length > old.length)
          changes.push(
            p.id + " added " + (updated.length - old.length) + " cases",
          );
      }
    }
    for (const q of next.programs) {
      const p = base.programs.find((r) => r.id === q.id);
      for (const path of q.sources ?? [])
        if (!p?.sources?.includes(path)) {
          read("head", path);
          changes.push(q.id + " added a source binding");
        }
      if (p) continue;
      const a = read("base", q.binary),
        b = read("head", q.binary);
      assert.ok(
        a.length >= 64 &&
          a.length <= 524288 &&
          a.subarray(0, 6).toString("hex") === "7f454c460201" &&
          [247, 263].includes(a.readUInt16LE(18)) &&
          a.equals(b),
      );
      if (q.profile === "custom")
        parseFixture(JSON.parse(read("head", q.fixture)));
      changes.push(q.id + " registered for subsequent comparisons");
    }
  } catch {
    blocked.push("Policy, fixture or referenced file is missing or invalid");
  }
  return { blocked, changes };
}
