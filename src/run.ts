import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditProof, evaluation, type Check } from "./verifier";

export function verify(
  model: Check,
  lean = process.env.MYCELIUM_LEAN || "lean",
) {
  const v = spawnSync(lean, ["--version"], {
    encoding: "utf8",
    timeout: 30000,
  });
  const version = v.stdout?.trim() || "";
  if (v.status !== 0 || !/^Lean \(version 4\.14\.0[,)]/.test(version)) {
    throw Error(
      "Lean 4.14.0 required. Install it or set MYCELIUM_LEAN to its executable.",
    );
  }
  const dir = mkdtempSync(join(tmpdir(), "mycelium-"));
  function run(source: string, asProgram = false) {
    const file = join(dir, asProgram ? "Examples.lean" : "Proof.lean");
    writeFileSync(file, source, { mode: 0o600 });
    const child = spawnSync(lean, asProgram ? ["--run", file] : [file], {
      encoding: "utf8",
      timeout: 45000,
      maxBuffer: 1024 * 1024,
    });
    if (child.error || child.status === null)
      throw Error("Lean did not finish normally.");
    return {
      exitCode: child.status,
      result: [version, child.stdout, child.stderr].join("\n"),
    };
  }
  try {
    const sample = evaluation(run(model.leanEval, true), model);
    if (sample.kind === "false")
      return { status: "counterexample", detail: sample.detail } as const;
    if (sample.kind === "empty") {
      const deps =
        model.leanVacuityTheorem &&
        auditProof(run(model.leanVacuityTheorem), "emptyDomain");
      return deps
        ? ({ status: "empty-domain", detail: deps } as const)
        : ({
            status: "unknown",
            detail: "No sampled input met the preconditions.",
          } as const);
    }
    const deps = auditProof(run(model.leanTheorem), "verifiedSpec");
    return deps
      ? ({ status: "proved-model", detail: deps } as const)
      : ({
          status: "unknown",
          detail: "No accepted proof. " + sample.detail,
        } as const);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
