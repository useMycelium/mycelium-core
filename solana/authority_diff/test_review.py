"""Exercise the installed reviewer on local Git trees with synthetic policies."""

from pathlib import Path
import json, subprocess, tempfile, sys, os, argparse, shutil

HERE = Path(__file__).resolve().parent
EX = HERE / "examples"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=Path)
    args = p.parse_args()
    with tempfile.TemporaryDirectory() as td:
        repo = Path(td) / "test"
        repo.mkdir()
        root = args.out.resolve() if args.out else Path(td) / "results"
        root.mkdir(parents=True, exist_ok=False)
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull)

        def git(*cmd):
            return subprocess.check_output(
                [
                    "git",
                    "-c",
                    "user.name=Fixture",
                    "-c",
                    "user.email=fixture@example.invalid",
                    *cmd,
                ],
                cwd=repo,
                env=env,
                text=True,
            ).strip()

        git("init", "-q", "-b", "main")
        store = repo / ".mycelium"

        def snapshot(policy, plan=None):
            if store.exists():
                shutil.rmtree(store)
            store.mkdir()
            for name, source in [("authority", policy), ("authority-next", plan)]:
                if source is None:
                    continue
                dst = store / (name + ".json")
                if source == "link":
                    dst.symlink_to("../outside")
                elif source == "broken":
                    dst.write_text('{"roles":{},"roles":{}}')
                elif source == "empty":
                    dst.write_text(
                        '{"schema":"mycelium.authority-policy/1","roles":{}}'
                    )
                elif source == "oversize":
                    dst.write_bytes(b" " * 524289)
                elif source == "executable":
                    shutil.copyfile(EX / "before.json", dst)
                    dst.chmod(0o755)
                else:
                    shutil.copyfile(EX / (source + ".json"), dst)
            git("add", "-A")
            git("commit", "--allow-empty", "-qm", "fixture")
            return git("rev-parse", "HEAD")

        a = snapshot(None)
        b = snapshot("before")
        plan = snapshot("before", "rotated")
        examples = [
            ("unconfigured", a, a, "inactive"),
            ("first-policy", a, b, "enrollment"),
            ("unchanged", b, b, "unchanged"),
            ("plan-only", b, plan, "proposal"),
            ("cancel-plan", plan, b, "cancel"),
            ("approved", plan, snapshot("rotated"), "match"),
            ("stale-spender", plan, snapshot("stale"), "review"),
            ("lowered-threshold", plan, snapshot("lowered"), "review"),
            ("both", plan, snapshot("both"), "review"),
            ("unplanned", b, snapshot("rotated"), "review"),
            ("self-approval", b, snapshot("rotated", "rotated"), "review"),
            ("plan-swap", plan, snapshot("stale", "stale"), "review"),
            ("plan-retained", plan, snapshot("rotated", "rotated"), "review"),
            ("deleted", b, a, "review"),
            ("cleared", b, snapshot("empty"), "review"),
            ("duplicate", b, snapshot("broken"), "invalid"),
            ("symlink", b, snapshot("link"), "invalid"),
            ("executable", b, snapshot("executable"), "invalid"),
            ("large", b, snapshot("oversize"), "invalid"),
            ("bad-plan", b, snapshot("before", "broken"), "invalid"),
        ]
        rows = []
        for name, old, new, status in examples:
            out = root / name
            cp = subprocess.run(
                [
                    sys.executable,
                    "-IB",
                    str(HERE / "review.py"),
                    old,
                    new,
                    "--out",
                    str(out),
                ],
                cwd=repo,
                capture_output=True,
                text=True,
                env=env,
            )
            if cp.returncode != {"review": 1, "invalid": 2}.get(status, 0):
                raise ValueError((name, status, cp.returncode, cp.stdout, cp.stderr))
            data = json.loads((out / "report.json").read_text())
            if (
                data["status"] != status
                or data["base"] != old
                or data["candidate"] != new
            ):
                raise ValueError(name)
            if "comparison" in data and not (out / "comparison.html").is_file():
                raise ValueError("missing comparison")
            changed = {
                v["role"]: int(v["drift"]["changed"])
                for v in data.get("comparison", {}).get("roles", [])
            }
            if name in ["approved", "stale-spender", "lowered-threshold", "both"]:
                if changed != {
                    "vote": 6 if name in ("both", "lowered-threshold") else 0,
                    "spend": 4 if name in ("both", "stale-spender") else 0,
                }:
                    raise ValueError(name)
            rows.append(
                dict(name=name, status=status, exit=cp.returncode, drift=changed)
            )
            print(name, status, flush=True)
        (root / "cases.json").write_text(json.dumps(rows, indent=2) + "\n")
        print("PASS ·", len(rows), "local Git comparisons")
        if args.out:
            print(root)


if __name__ == "__main__":
    main()
