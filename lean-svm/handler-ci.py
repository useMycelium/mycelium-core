"""Run the fixed counter proof suite and export a fresh, checked receipt."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
LEAN_COMMIT = "611c117bfaf7b7ae1cfcf246ce6fba31e8f509e9"
UPSTREAM = "f2dc7945dbd2af8a30c18a4a1fa6e33911d49995"
PINNED = {
    "Check.lean": "7f6bcbe3c6fca2bb1a8a26abb447ec575354b3789acfe2720d2b995596aa3fda",
    "lakefile.toml": "416cf0cb9844a0f4bec3ce1f35e560f5455fadcfcc0e13de50c3d94625e5c9a3",
    "lean-toolchain": "582a63f8f9c5128067b688778c1051cf1464c3ca9d57b9325025c051c29b774a",
    "verify.py": "bd1b815705cc158754739c9fafc91f0a0e3fbac8da5ded23c1d88ef666f9afe2"
}
ALLOWED = {"propext", "Classical.choice", "Quot.sound"}


def require(ok, msg):
    if not ok:
        raise SystemExit("Stopped. " + msg)


def digest(p):
    require(p.is_file() and not p.is_symlink(), "Missing or linked file " + p.name)
    return hashlib.sha256(p.read_bytes()).hexdigest()


def inputs():
    for path, expected in PINNED.items():
        require(digest(ROOT / path) == expected, "Review the pin for " + path)
    names = re.findall(r"^#print axioms (\S+)", (ROOT / "Check.lean").read_text(), re.M)
    require(len(set(names)) == len(names) == 18, "Expected 18 unique names")
    return names


def validate(data, names):
    require(data["mode"] == "handler" and data["replay"] is None, "Expected Handler evidence")
    require(data["modelOnly"] is True and data["elfCertified"] is False
            and data["signatureVerification"] is False, "Unexpected scope")
    require(data["leanSVM"] == UPSTREAM and "version 4.36.0," in data["lean"]
            and LEAN_COMMIT in data["lean"], "Unexpected Lean build or upstream commit")
    require(set(data["proofs"]) == set(names), "Unexpected theorem list")
    for name, deps in data["proofs"].items():
        require(isinstance(deps, list) and set(deps) <= ALLOWED, "Axioms for " + name)
    files = ["Check.lean", "ModelCheck.lean", "EffectsCheck.lean", "lakefile.toml",
             "lean-toolchain", "verify.py", "Mycelium/Counter.lean", "Mycelium/Effects.lean",
             "Mycelium/Query.lean", "Mycelium/Model.lean"]
    require(data["sourceHashes"] == {f: digest(ROOT / f) for f in files}, "Source hashes changed")
    fixture = ROOT.parent / "solana" / "testdata" / "v1"
    names = ["amount-1.json", "counter.root", "threshold.root", "counter.so.b64", "threshold.so.b64"]
    require(data["fixtureHashes"] == {f: digest(fixture / f) for f in names}, "Fixture hashes changed")


def main():
    names = inputs()
    before = set((ROOT / "out").glob("handler-*/result.json"))
    subprocess.run([sys.executable, "-I", "verify.py", "handler"], cwd=ROOT, check=True)
    new = set((ROOT / "out").glob("handler-*/result.json")) - before
    require(len(new) == 1, "Expected exactly one new Handler receipt")
    receipt = new.pop()
    require(not receipt.is_symlink() and not receipt.parent.is_symlink(), "Linked receipt")
    data = json.loads(receipt.read_text())
    validate(data, names)
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    require(re.fullmatch("[a-f0-9]{40}", commit) is not None, "Unknown checkout")
    if os.environ.get("GITHUB_ACTIONS") == "true":
        require(os.environ["GITHUB_SHA"] == commit, "Unexpected checkout")
        directory = Path(os.environ["RUNNER_TEMP"]) / "mycelium-handler"
        directory.mkdir()
    else:
        directory = Path(tempfile.mkdtemp(prefix="checked-", dir=ROOT / "out"))
    # The local staged worktree may differ from HEAD. Record exact source hashes too.
    data["checkoutHead"] = commit
    data["runnerSha256"] = digest(Path(__file__).resolve())
    (directory / "result.json").write_text(json.dumps(data, indent=2) + "\n")
    summary = (
        "### Rootbit counter · 18 Lean theorems checked\n\n"
        f"Checkout `{commit}` · Lean 4.36.0 · Lean-SVM `{UPSTREAM[:12]}`\n\n"
        "The two modeled compute results differ exactly at version 2 and amount 1. "
        "The separate Solana behavior job exercises the compiled fixtures. "
        "Binary equivalence and deployment remain outside this proof.\n\n"
        "| Theorem | Reported dependencies |\n|---|---|\n"
        + "".join(f"| `{n}` | {', '.join(data['proofs'][n]) or 'None'} |\n" for n in names)
    )
    (directory / "summary.md").write_text(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            stream.write(summary)
    print("PASS · 18 Handler suite declarations ·", directory)


if __name__ == "__main__":
    main()
