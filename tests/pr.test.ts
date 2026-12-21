import { test, expect, afterAll } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readVersion, compareRevisions } from "../src/pr";
const root = mkdtempSync(join(tmpdir(), "mycelium-pr-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const git = (...a: string[]) =>
  execFileSync(
    "git",
    [
      "-C",
      root,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      ...a,
    ],
    { encoding: "utf8" },
  ).trim();
git("init", "-q");
function commit(body: string) {
  writeFileSync(
    join(root, "fee.rs"),
    "fn fee(amount:u64)->u64 { " + body + " }",
  );
  git("add", ".");
  git("commit", "-qm", "fixture");
  return git("rev-parse", "HEAD");
}
const before = commit("(amount * 3) / 1000");
const after = commit("(amount / 1000) * 3");
test("reads immutable Git snapshots", () => {
  expect(readVersion(root, before, "fee.rs")).toContain("amount * 3");
  expect(readVersion(root, after, "fee.rs")).toContain("amount / 1000");
});
test("rejects unsafe paths, missing files and non-SHA refs", () => {
  for (const p of [
    "/file.rs",
    "../secret.rs",
    "./fee.rs",
    "*.rs",
    "missing.rs",
    "fee.rs\n::notice::x.rs",
  ])
    expect(() => readVersion(root, before, p)).toThrow();
  expect(() => readVersion(root, "main", "fee.rs")).toThrow();
});
test("rejects symlinks in Git", () => {
  symlinkSync("fee.rs", join(root, "alias.rs"));
  const link = commit("amount");
  expect(() => readVersion(root, link, "alias.rs")).toThrow(/regular/);
});
const integration =
  process.env.MYCELIUM_REQUIRE_LEAN === "1" ? test : test.skip;
integration(
  "reports the changed result for two commits",
  () => {
    const actual = compareRevisions(root, before, after, "fee.rs");
    expect(actual.status).toBe("counterexample");
    expect(actual.detail).toContain("amount=334 -> result=before=1, after=0");
  },
  100000,
);
