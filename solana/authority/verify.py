"""Check Lean predictions, rebuild three pinned programs and replay local signed transactions."""

import argparse, ast, hashlib, json, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parents[1]
REV = "bb2e5df926331fbe92cfceb0b6a5cce1630a37fd"
NAMES = "rotation_iff single_approval_rejected cannot_rotate_twice old_vote_removed old_spender_removed unrelated_spender_kept stale_votes_match stale_exact_gap lowered_exact_gap rollback commit_pair witness".split()
MODES = ["rotated", "stale", "lowered"]


def check(ok, msg):
    if not ok:
        raise SystemExit("Stopped. " + msg)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(tmp, local, out):
    source = local or tmp / "checkout"
    if not local:
        source.mkdir()

        def git(*args):
            return subprocess.check_output(
                ["git", *args], cwd=source, text=True
            ).strip()

        git("init", "-q")
        git(
            "fetch", "--depth=1", "https://github.com/SrMessiSOL/rootbit-tools.git", REV
        )
        check(git("rev-parse", "FETCH_HEAD") == REV, "Compiler revision changed")
        git("checkout", "-q", "--detach", "FETCH_HEAD")
    # Reuse the existing compiler pins without executing the vault test.
    tree = ast.parse((HERE.parent / "vault/verify.py").read_text())
    (pins,) = [
        ast.literal_eval(n.value)
        for n in tree.body
        if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", None) == "COMPILER"
    ]
    target = tmp / "pinned/rb"
    target.mkdir(parents=True)
    for name, pin in pins.items():
        check(Path(name).name == name, "Invalid module name")
        raw = (source / "rb" / name).read_bytes()
        check(hashlib.sha256(raw).hexdigest() == pin, "Compiler mismatch " + name)
        (target / name).write_bytes(raw)
    sys.path.insert(0, str(target.parent))
    from rb import compiler, ir

    src = (HERE / "rotation.root").read_text()
    for name, old, new in [
        ("rotated", "policy.rotated = 1", "policy.rotated = 1"),
        ("stale", "policy.replaced = 1", "policy.replaced = 0"),
        ("lowered", "policy.threshold = 2", "policy.threshold = 1"),
    ]:
        check(src.count(old) == 1, "Fixture changed")
        variant = src.replace(old, new)
        (out / (name + ".root")).write_text(variant)
        p = out / (name + ".so")
        p.write_bytes(bytes(compiler.compile_program(ir.encode(variant))[0]))
        print(name, p.stat().st_size, "B", sha(p), flush=True)


def prove(out):
    version = subprocess.check_output(
        ["lean", "--version"], cwd=CORE, text=True
    ).strip()
    check("version 4.14.0," in version, "Use Core Lean 4.14.0")
    r = subprocess.run(
        ["lean", "solana/authority/Authority.lean"],
        cwd=CORE,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    (out / "lean.log").write_text(r.stdout)
    if r.returncode:
        sys.exit(r.stdout)
    table, end = json.JSONDecoder().raw_decode(r.stdout)
    rows = r.stdout[end:].strip().splitlines()
    check(len(rows) == len(NAMES), "Unexpected Lean output")
    for line, name in zip(rows, NAMES):
        check(
            line
            in (
                f"'Mycelium.Authority.{name}' depends on axioms: [propext]",
                f"'Mycelium.Authority.{name}' does not depend on any axioms",
            ),
            line,
        )
    check(
        len(table) == 3
        and all(
            len(t) == 16
            and all(
                len(row) == 5 and all(type(x) is int and x in (0, 1) for x in row)
                for row in t
            )
            for t in table
        ),
        "Prediction table",
    )
    (out / "predictions.json").write_text(json.dumps(dict(zip(MODES, table))))
    print(version, "·", len(rows), "theorems", flush=True)
    return version


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--compiler", type=Path, help="Local rootbit-tools checkout")
    parser.add_argument(
        "--rounds", type=int, default=1, choices=range(1, 101), metavar="1..100"
    )
    parser.add_argument("--output", type=Path)
    parser.add_argument(
        "--modal",
        action="store_true",
        help="Also replay the compiled fixtures on Modal",
    )
    args = parser.parse_args()
    if args.output:
        out = args.output.resolve()
        out.mkdir(parents=True, exist_ok=False)
    else:
        (CORE / "reports").mkdir(exist_ok=True)
        out = Path(tempfile.mkdtemp(prefix="authority-", dir=CORE / "reports"))
    print("Evidence", out, flush=True)
    check(
        subprocess.check_output(["node", "--version"], text=True).startswith("v24."),
        "Use Node 24",
    )
    version = prove(out)
    with tempfile.TemporaryDirectory() as tmp:
        build(Path(tmp), args.compiler, out)
    pins = json.loads((HERE / "reference.json").read_text())
    for name in MODES:
        check(sha(out / (name + ".so")) == pins[name], "Unexpected ELF " + name)
    subprocess.run(
        ["node", str(HERE / "replay.mjs"), str(out), str(args.rounds)], check=True
    )
    report = json.loads((out / "report.json").read_text())
    check(
        report["transactions"] == len(report["rows"]) == 270 * args.rounds,
        "Incomplete replay",
    )
    check([r["name"] for r in report["summaries"]] == MODES, "Unexpected modes")
    for r, ok, rb in zip(report["summaries"], (49, 50, 56), (3, 2, 2)):
        check(
            r["success"] == ok * args.rounds
            and r["rollbacks"] == rb * args.rounds
            and r["sha256"] == pins[r["name"]],
            "Unexpected result",
        )
    if args.modal:
        subprocess.run(
            [
                sys.executable,
                "-m",
                "modal",
                "run",
                "solana/authority/modal_run.py",
                "--evidence",
                str(out),
                "--rounds",
                str(args.rounds),
            ],
            cwd=CORE,
            check=True,
        )
    files = [
        HERE / p
        for p in [
            "rotation.root",
            "Authority.lean",
            "replay.mjs",
            "verify.py",
            "reference.json",
            "modal_run.py",
        ]
    ] + [HERE.parent / "package-lock.json", HERE.parent / "vault/verify.py"]
    receipt = {
        "schema": "mycelium.authority/1",
        "lean": version,
        "theorems": NAMES,
        "rootbit": REV,
        "sources": {str(p.relative_to(CORE)): sha(p) for p in files},
        "evidence": {p.name: sha(p) for p in sorted(out.iterdir()) if p.is_file()},
    }
    (out / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print("PASS · AuthorityBench · synthetic policies only ·", out)


if __name__ == "__main__":
    main()
