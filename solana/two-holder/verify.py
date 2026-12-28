"""Rebuild both binaries, compare account traces and isolate redemption order."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
CORE = HERE.parents[1]
REFERENCE = json.loads((HERE / "reference.json").read_text())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check(ok, message):
    if not ok:
        raise SystemExit("Stopped. " + message)


def pins():
    for folder, key in ((CORE, "inputPins"), (HERE, "sources")):
        for name, expected in REFERENCE[key].items():
            path = folder / name
            check(path.resolve() == path and sha(path) == expected, "Changed input " + name)


def build(work, local):
    # Reuse the merged v0.19 compiler module checks and fixture rebuild.
    base = runpy.run_path(str(CORE / "solana/vault/verify.py"))
    check(base["REV"] == REFERENCE["rootbit"], "Compiler revision")
    base["inputs"]()
    base["rebuild"](work, local)
    from rb import compiler, ir
    for name, info in REFERENCE["binaries"].items():
        raw = (HERE / (name + ".root")).read_text()
        binary = bytes(compiler.compile_program(ir.encode(raw))[0])
        path = work / (name + ".so")
        path.write_bytes(binary)
        check(sha(path) == info["sha256"] and len(binary) == info["bytes"], name + " rebuild")
        print(name, len(binary), "bytes", sha(path), flush=True)


def report(orders):
    rows = [
        "### Vault exit orders",
        "",
        "Lean checked 25 model statements including 16 from the original vault.",
        "6,480 paired scenarios matched the predicted ledger states and rejection markers.",
        "In 2,344 scenarios both builds closed. Their payouts differed in 988.",
        "",
        "Holding each withdrawal rule fixed, compare both redemption orders.",
        "",
        "Burn rule | Both orders closed | Split changed | Higher credit when last | Largest gap",
        "---|---:|---:|---:|---:",
    ]
    for name, group in orders.items():
        rows.append(f"{name} | {group['both']} | {group['changed']} | {group['higherLast']} | {group['maxGap']}")
    return "\n".join(rows) + "\n\nLocal signed fixtures. No SPL transfers or binary equivalence proof.\n"


def verify(args):
    pins()
    lean = subprocess.check_output(["lean", "--version"], cwd=CORE, text=True).strip()
    node = subprocess.check_output(["node", "-v"], cwd=CORE, text=True).strip()
    check("version 4.14.0," in lean and node.startswith("v24."), "Use Lean 4.14.0 and Node 24")
    if args.output:
        out = args.output.resolve()
        out.mkdir(parents=True)
    else:
        parent = CORE / "reports"
        parent.mkdir(exist_ok=True)
        out = Path(tempfile.mkdtemp(prefix="two-holder-", dir=parent)).resolve()
    print("Reports", out, flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp).resolve()
        build(work, args.compiler)
        (work / "node_modules").symlink_to((CORE / "solana/node_modules").resolve(strict=True), target_is_directory=True)
        shutil.copyfile(HERE / "replay.mjs", work / "replay.mjs")
        suite = work / "Suite.lean"
        files = [CORE / "solana/vault/Vault.lean", HERE / "TwoHolder.lean", HERE / "Sequence.lean", HERE / "Order.lean"]
        suite.write_text("".join(p.read_text() for p in files))
        with (out / "lean.log").open("w") as log:
            subprocess.run(["lean", "--run", str(suite)], cwd=CORE, stdout=log, check=True)
        lines = (out / "lean.log").read_text().splitlines()
        proofs = [v for v in lines if not v.startswith("PAIR ")]
        check(proofs == REFERENCE["proofs"] and len(proofs) == 25, "Review Lean reports in lean.log")
        predicted = [v for v in lines if v.startswith("PAIR ")]
        check(len(predicted) == 6480, "Missing Lean predictions")
        print("25 theorem reports checked. Replaying signed calls.", flush=True)
        observed = out / "observed.txt"
        replay = out / "replay.json"
        subprocess.run(["node", str(work / "replay.mjs"), str(replay), str(out / "lean.log"), str(observed)],
                       cwd=work, check=True)
    pins()
    check(observed.read_text().splitlines() == predicted, "Lean and observed paths differ")
    check(sha(observed) == REFERENCE["summary"]["traceSha256"], "Trace digest changed")
    check(sha(replay) == REFERENCE["reportSha256"], "Replay report changed")
    check(json.loads(replay.read_bytes())["summary"] == REFERENCE["summary"], "Unexpected totals")
    orders = runpy.run_path(str(HERE / "order.py"))["analyze"](predicted)
    check(orders == REFERENCE["orders"], "Unexpected exit order results")
    summary = report(orders)
    (out / "summary.md").write_text(summary)
    receipt = dict(schema="mycelium.two-holder/1", lean=lean, node=node, proofs=proofs,
                   orderComparison=orders, files={p: sha(out / p) for p in
                   ["summary.md", "lean.log", "observed.txt", "replay.json"]},
                   verifier=sha(Path(__file__)), reference=sha(HERE / "reference.json"))
    (out / "verified.json").write_text(json.dumps(receipt, indent=2) + "\n")
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as log:
            log.write(summary)
    print(summary, "PASS", out / "verified.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compiler", type=Path, help="Optional pinned Rootbit checkout")
    parser.add_argument("--output", type=Path, help="Fresh output directory")
    ARGS = parser.parse_args()
    verify(ARGS)
