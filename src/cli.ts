import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { lowerComparison, lowerRustToLean } from "./verifier";
import { verify } from "./run";
import { matchReceipt } from "./receipt";

const usage = `Mycelium Core
  bun src/cli.ts emit file.rs [after.rs]
  bun src/cli.ts check file.rs
  bun src/cli.ts compare before.rs after.rs
  bun src/cli.ts compare-so before.so after.so --fixtures cases.json --out NEW_DIR [--max-cu-increase PERCENT]
  bun src/cli.ts receipt expected.json source.rt program.so|record.myc`;
const text = (path: string) => readFileSync(path, "utf8");
async function main([cmd, ...args]: string[]) {
  if (!cmd || cmd === "--help") {
    console.log(usage);
    return 0;
  }
  if (cmd === "compare-so") {
    const runner = fileURLToPath(new URL("../solana/run.mjs", import.meta.url));
    const child = spawnSync("node", [runner, ...args], {
      encoding: "utf8",
      timeout: 180_000,
      killSignal: "SIGKILL",
      maxBuffer: 256 * 1024,
      env: { PATH: process.env.PATH },
    });
    if (
      child.error ||
      child.signal ||
      ![0, 1, 2].includes(child.status ?? -1)
    ) {
      throw Error(
        child.error?.message ??
          "Solana comparison worker terminated unexpectedly",
      );
    }
    if (!child.stdout) {
      if (child.status === 2 && child.stderr.startsWith("{")) {
        console.error(child.stderr.trim());
        return 2;
      }
      throw Error(
        "Solana worker unavailable. Use Node 24 and run npm ci --prefix solana --ignore-scripts.",
      );
    }
    const result = JSON.parse(child.stdout);
    const expected = {
      "sampled-match": 0,
      different: 1,
      "over-budget": 1,
      inconclusive: 2,
    };
    if (
      !Object.hasOwn(expected, result.status) ||
      expected[result.status as keyof typeof expected] !== child.status
    ) {
      throw Error("Invalid Solana worker result");
    }
    console.log(JSON.stringify(result));
    return child.status;
  }
  if (cmd === "receipt" && args.length === 3) {
    const result = await matchReceipt(
      JSON.parse(text(args[0]!)),
      readFileSync(args[1]!),
      readFileSync(args[2]!),
    );
    console.log(JSON.stringify(result));
    return 0;
  }
  const single = args.length === 1 && (cmd === "check" || cmd === "emit");
  const pair = args.length === 2 && (cmd === "compare" || cmd === "emit");
  if (!single && !pair) throw Error(usage);
  const model = single
    ? lowerRustToLean(text(args[0]!))
    : lowerComparison(text(args[0]!), text(args[1]!));
  if (cmd === "emit") {
    console.log(model.leanTheorem);
    return 0;
  }
  const outcome = verify(model);
  console.log(JSON.stringify(outcome));
  return outcome.status === "proved-model"
    ? 0
    : outcome.status === "counterexample"
      ? 1
      : 2;
}
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(
    JSON.stringify({
      status: "error",
      detail: error instanceof Error ? error.message : "Invalid input",
    }),
  );
  process.exitCode = 2;
}
