"""Run local checks from a Mycelium Core checkout. No wallet, RPC or remote job."""

from pathlib import Path
import argparse, hashlib, json, os, re, shutil, subprocess, tempfile

ROOT = Path(__file__).resolve().parent
CORE = ROOT.parent
PIN = "f2dc7945dbd2af8a30c18a4a1fa6e33911d49995"
HASHES = {
    "counter.root": "f36b42f6cb28d08045d4e83546563ca0ba822f9b9cb624c632c6ca707a1822a0",
    "threshold.root": "e99712d99a8562a996a00931257cffce9461e2a2641b28b6cd07e1e1b9143825",
    "counter.so.b64": "cf3a1b8b565a4713a08ad27ae630da18a31006502e846806549a105ee3be0393",
    "threshold.so.b64": "5f9f3265186bee7955781522a76b08270401078001b69a767e796f0004f57157",
    "amount-1.json": "d83864c445735d343ba126aa38fabb7ee98db97f7edc2329ec443aa7e97a2ee4",
}


def require(cond, why):
    if not cond:
        raise SystemExit("Stopped. " + why)


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def run(*args, cwd=ROOT, capture=False):
    kwargs = dict(
        cwd=cwd,
        text=True,
        check=True,
        env={
            k: v
            for k, v in os.environ.items()
            if k
            not in {
                "LEAN_PATH",
                "LEAN_SRC_PATH",
                "LEAN_SYSROOT",
                "GITHUB_STEP_SUMMARY",
                "ELAN_TOOLCHAIN",
            }
        },
    )
    try:
        return subprocess.run(
            args, stdout=subprocess.PIPE if capture else None, **kwargs
        ).stdout
    except FileNotFoundError:
        raise SystemExit("Missing executable " + str(args[0]) + ". See README.md.")
    except subprocess.CalledProcessError as err:
        if err.stdout:
            print(err.stdout)
        raise SystemExit("Stopped. " + args[0] + " failed.")


def fixtures():
    require(
        (CORE / "lean-toolchain").read_text().strip() == "leanprover/lean4:v4.14.0",
        "Unexpected Core Lean pin.",
    )
    for name, value in HASHES.items():
        p = CORE / "solana/testdata/v1" / name
        require(p.is_file() and sha(p) == value, "Fixture missing or changed: " + name)
    print("PASS · 5 pinned counter files · Core Lean 4.14.0 unchanged", flush=True)


def lean_version():
    version = run("lean", "--version", capture=True).strip()
    require("version 4.36.0," in version, "Expected Lean 4.36.0 in lean-svm/.")
    print(version, flush=True)
    return version


def validate(s, check):
    expected = re.findall(r"^#print axioms (\S+)", check.read_text(), re.M)
    require(
        len(expected)
        == {"Check.lean": 18, "EffectsCheck.lean": 13, "ModelCheck.lean": 4}[
            check.name
        ],
        "Unexpected theorem list.",
    )
    deps = {}
    for name in expected:
        m = re.search(
            "'"
            + re.escape(name)
            + "' (?:depends on axioms: \\[([^\\]]*)\\]|does not depend on any axioms)",
            s,
        )
        require(m, "No axiom report for " + name)
        axioms = [a.strip() for a in (m.group(1) or "").split(",") if a.strip()]
        require(
            set(axioms) <= {"propext", "Classical.choice", "Quot.sound"},
            "Unexpected axiom for " + name,
        )
        deps[name] = axioms
    return deps


def model():
    # Import just Std. No Lake or Lean-SVM download is required for this tier.
    s = (ROOT / "Mycelium/Model.lean").read_text()
    check = ROOT / "ModelCheck.lean"
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        f = Path(temp) / "Smoke.lean"
        f.write_text(s + "\n" + check.read_text().split("\n", 1)[1])
        output = run("lean", str(f), capture=True)
    print(output)
    return validate(output, check)


TREE_HASH = "feaf5f310a5e3b449216fb16d86a73379b8e0436328a4a2d2cd821c3691c3720"


def dep_digest(p):
    paths = [
        p / n
        for n in (
            "LICENSE",
            "AUDIT.md",
            "lakefile.toml",
            "lean-toolchain",
            "lake-manifest.json",
            "LeanSVM.lean",
        )
    ]
    paths.extend((p / "LeanSVM").rglob("*.lean"))
    if any(not x.is_file() or x.is_symlink() for x in paths):
        return ""
    hashes = {q.relative_to(p).as_posix(): sha(q) for q in paths}
    return hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()


def resolve_dependency():
    import tarfile

    directory = ROOT / ".deps"
    require(not directory.is_symlink(), "Unexpected .deps symlink")
    directory.mkdir(exist_ok=True)
    package = directory / "lean-svm"
    require(not package.is_symlink(), "Unexpected dependency symlink")
    if not package.exists():
        with tempfile.TemporaryDirectory(dir=directory) as td:
            archive = Path(td) / "upstream.tar.gz"
            url = "https://codeload.github.com/aeyakovenko/lean-svm/tar.gz/" + PIN
            run(
                "curl",
                "--proto",
                "=https",
                "--proto-redir",
                "=https",
                "--fail",
                "--location",
                "--silent",
                "--show-error",
                "--max-time",
                "180",
                "--retry",
                "2",
                "--output",
                str(archive),
                url,
            )
            unpack = Path(td) / "lean-svm"
            unpack.mkdir()
            with tarfile.open(archive, "r:gz") as tar:
                for member in tar:
                    parts = member.name.split("/")
                    if (
                        not member.isfile()
                        or len(parts) < 2
                        or parts[0] != "lean-svm-" + PIN
                    ):
                        continue
                    relative = "/".join(parts[1:])
                    if relative not in (
                        "LICENSE",
                        "AUDIT.md",
                        "lakefile.toml",
                        "lean-toolchain",
                        "lake-manifest.json",
                        "LeanSVM.lean",
                    ) and not (
                        relative.startswith("LeanSVM/") and relative.endswith(".lean")
                    ):
                        continue
                    require(
                        all(part not in ("", ".", "..") for part in parts),
                        "Invalid source path.",
                    )
                    dest = unpack / relative
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with dest.open("xb") as out, tar.extractfile(member) as inp:
                        shutil.copyfileobj(inp, out)
            require(dep_digest(unpack) == TREE_HASH, "Dependency source mismatch.")
            unpack.rename(package)
    require(
        dep_digest(package) == TREE_HASH,
        "Unrecognized Lean-SVM source tree. Preserve changes and review .deps.",
    )
    print("PASS · Lean-SVM source digest ·", PIN, flush=True)


def handler(full):
    resolve_dependency()
    run("lake", "update")
    check = "Check.lean" if full else "EffectsCheck.lean"
    run("lake", "build", "Mycelium.Counter" if full else "Mycelium.Effects")
    result = run("lake", "env", "lean", check, capture=True)
    print(result)
    return validate(result, ROOT / check)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "mode", choices=["check", "model", "effects", "handler", "replay", "all"]
    )
    mode = parser.parse_args().mode
    fixtures()
    if mode == "check":
        return
    data = {
        "mode": mode,
        "fixtureHashes": HASHES,
        "modelOnly": True,
        "elfCertified": False,
        "signatureVerification": False,
        "proofs": {},
        "replay": None,
        "sourceHashes": {
            str(p.relative_to(ROOT)): sha(p)
            for p in [
                *sorted((ROOT / "Mycelium").glob("*.lean")),
                ROOT / "Check.lean",
                ROOT / "EffectsCheck.lean",
                ROOT / "ModelCheck.lean",
                ROOT / "lakefile.toml",
                ROOT / "lean-toolchain",
                ROOT / "verify.py",
            ]
        },
    }
    if mode in ("model", "effects", "handler", "all"):
        data["lean"] = lean_version()
        data["proofs"] = model()
        if mode != "model":
            data["proofs"] = handler(mode == "handler")
            data["leanSVM"] = PIN
    if mode in ("all", "replay"):
        require(
            run(
                "node", "-p", 'process.versions.node.split(".")[0]', capture=True
            ).strip()
            == "24",
            "Use Node 24.",
        )
        summary = run(
            "node", "solana/public-example.mjs", "--full", cwd=CORE, capture=True
        )
        print(summary)
        require(
            "10,003 cases · 9,999 matched successes · 3 expected rejections · 1 difference."
            in summary,
            "Unexpected Core replay outcome.",
        )
        data["replay"] = {
            "cases": 10003,
            "matched": 9999,
            "expectedRejections": 3,
            "differences": 1,
            "witness": {"amount": 1, "version": 2, "candidateError": 13},
        }
    base = ROOT / "out"
    base.mkdir(exist_ok=True)
    directory = Path(tempfile.mkdtemp(dir=base, prefix=mode + "-"))
    (directory / "result.json").write_text(json.dumps(data, indent=2) + "\n")
    print(
        "PASS ·",
        mode,
        "·",
        len(data["proofs"]),
        "checked theorem(s) ·",
        directory / "result.json",
    )
    print("No Rootbit binary equivalence or deployment claim.")


if __name__ == "__main__":
    main()
