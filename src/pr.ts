import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { lowerComparison } from "./verifier";
import { verify } from "./run";

export function readVersion(workspace: string, rev: string, path: string) {
  if (!/^[a-f0-9]{40}$/.test(rev))
    throw Error(
      "Provide two full Git commit SHAs. Use fetch-depth 0 in checkout.",
    );
  if (
    path.length > 512 ||
    !/^[a-zA-Z0-9_][a-zA-Z0-9._/-]*\.rs$/.test(path) ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw Error("Expected a relative Rust source path.");
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["--no-replace-objects", "--literal-pathspecs", "-C", workspace, ...args],
      {
        encoding: "utf8",
        maxBuffer: 20000,
        timeout: 10000,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  // Read committed blobs directly. Never follow a symlink or execute the PR's files.
  const entry = git("ls-tree", "-z", rev, "--", path);
  const oid = entry.match(/^100(?:644|755) blob ([a-f0-9]{40})\t/)?.[1];
  if (!oid)
    throw Error("The watched file must be a regular file in both revisions.");
  if (Number(git("cat-file", "-s", oid)) > 16000)
    throw Error("File exceeds the scalar input limit.");
  return git("cat-file", "blob", oid);
}
export function compareRevisions(
  workspace: string,
  base: string,
  head: string,
  path: string,
) {
  const before = readVersion(workspace, base, path);
  const after = readVersion(workspace, head, path);
  return verify(lowerComparison(before, after));
}

if (import.meta.main) {
  const env = process.env;
  let outcome: { status: string; detail: string };
  try {
    outcome = compareRevisions(
      env.GITHUB_WORKSPACE || process.cwd(),
      env.MYC_BASE || "",
      env.MYC_HEAD || "",
      env.MYC_PATH || "",
    );
  } catch (e) {
    outcome = {
      status: "error",
      detail:
        e instanceof Error && !("stderr" in e)
          ? e.message
          : "Unable to read Git objects. Check the path, SHAs and checkout depth.",
    };
  }
  const ok = outcome.status === "proved-model";
  const detail = outcome.detail
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .slice(0, 500);
  if (env.GITHUB_OUTPUT)
    appendFileSync(env.GITHUB_OUTPUT, "result=" + outcome.status + "\n");
  if (env.GITHUB_STEP_SUMMARY) {
    const clean = detail
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("`", "&#96;");
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      "## Mycelium · " +
        outcome.status +
        "\n\n<pre>" +
        clean +
        "</pre>\n\nOnly the selected scalar models are compared.\n",
    );
  }
  const msg =
    "Mycelium · " + outcome.status + " · " + detail.replaceAll("%", "%25");
  console.log(ok ? msg : "::error title=Mycelium::" + msg);
  process.exitCode = ok ? 0 : outcome.status === "counterexample" ? 1 : 2;
}
