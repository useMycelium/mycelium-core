"""Compare policy blobs from two Git revisions, without checking out the candidate."""

import argparse, hashlib, json, subprocess, sys, tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import authority_diff as ad

POLICY = ".mycelium/authority.json"
PLAN = ".mycelium/authority-next.json"


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args])


def revision(name):
    return (
        git("rev-parse", "--verify", "--end-of-options", name + "^{commit}")
        .decode()
        .strip()
    )


def read_blob(rev, path):
    raw = git("ls-tree", "-z", rev, "--", path)
    if not raw:
        return None
    header, filename = raw.rstrip(b"\0").split(b"\t", 1)
    mode, kind, oid = header.split()
    ad.require(
        filename == path.encode() and mode == b"100644" and kind == b"blob",
        path + " must be a regular, non-executable blob",
    )
    ad.require(
        int(git("cat-file", "-s", oid)) <= ad.MAX_BYTES, path + " exceeds 512 KiB"
    )
    return git("cat-file", "blob", oid)


def inputs(rev):
    # A non-directory parent must not make a policy silently disappear.
    parent = git("ls-tree", "-z", rev, "--", ".mycelium")
    ad.require(
        not parent or parent.startswith(b"040000 tree "),
        ".mycelium must be a directory",
    )
    return read_blob(rev, POLICY), read_blob(rev, PLAN)


def decode(data):
    if data is None:
        return None
    with tempfile.TemporaryDirectory() as td:
        p = Path(td) / "data.json"
        p.write_bytes(data)
        return ad.read_policy(p)[0]


def evaluate(base, candidate):
    old, plan = inputs(base)
    new, request = inputs(candidate)
    a, e, b, q = map(decode, (old, plan, new, request))
    info = {
        "schema": "mycelium.authority-review/1",
        "base": base,
        "candidate": candidate,
        "inputsSHA256": {
            k: hashlib.sha256(v).hexdigest() if v is not None else None
            for k, v in zip(
                ("base", "approved", "candidate", "proposed"), (old, plan, new, request)
            )
        },
    }

    def done(status, reason):
        return dict(info, status=status, reason=reason)

    def diff(x, y, z, intent):
        data = ad.analyze(x, y, z)
        data["intent"] = intent
        info["comparison"] = data
        return data["status"]

    if a is None:
        ad.require(e is None and q is None, "a plan requires a pre-existing policy")
        if b is None:
            return done(
                "inactive",
                "No policy is enrolled. No authorization decision was checked.",
            )
        ad.require(bool(b), "cannot enroll an empty policy")
        diff({}, b, {}, "First enrollment. Manually review every role.")
        return done(
            "enrollment",
            "First policy. A maintainer must review the starting permissions.",
        )
    ad.require(bool(a), "empty baseline is unsupported")
    if b is None or not b:
        diff(a, {}, a, "Keep the policy installed")
        return done("review", "Policy deletion or clearing requires review.")
    if a == b and old == new:
        if plan == request:
            return done("unchanged", "Policy and plan blobs are unchanged.")
        if q is None:
            return done(
                "cancel",
                "Pending plan removed without a policy change. Review the cancellation.",
            )
        ad.require(bool(q) and q != a, "plan must specify a different nonempty target")
        diff(a, q, a, "Proposed change only. No approval inferred.")
        return done(
            "proposal",
            "Review these future permissions separately. Merging the plan authorizes the target for a later PR.",
        )
    expected = e if e is not None else a
    result = diff(
        a,
        b,
        expected,
        (
            "Use only the target already on the base branch"
            if e is not None
            else "Keep base permissions"
        ),
    )
    if q is not None and plan != request:
        return done(
            "review", "A policy edit cannot add or replace its own approval plan."
        )
    if result != "match":
        return done("review", "Candidate decisions differ from the trusted target.")
    if e is not None and request is not None:
        return done("review", "Remove the consumed plan in the same change.")
    return done("match", "All modeled decisions match the trusted target.")


def markdown(info):
    lines = [
        "## Mycelium · Authority review · " + info["status"].upper(),
        "",
        "Base `" + info["base"] + "`  ",
        "Candidate `" + info["candidate"] + "`",
        "",
        info["reason"],
        "",
    ]
    if "comparison" in info:
        data = info["comparison"]
        lines += [
            "Each role covers "
            + data["setsPerRole"]
            + " possible signer sets. Gains and losses compare the proposal with the base, or the candidate with the approved target.",
            "",
            "Role | Actual changes | Unexpected gains | Unexpected losses | Smallest examples",
            "---|---:|---:|---:|---",
        ]
        for row in data["roles"]:
            d = row["drift"]
            examples = []
            for k in ("gained", "lost"):
                s = d[k]["minimumWitness"]
                if s:
                    shown = " + ".join(s[:3]) + (" + …" if len(s) > 3 else "")
                    examples.append(k + " `" + shown + "`")
            lines.append(
                f"`{row['role']}` | {row['actual']['changed']} | {d['gained']['count']} | {d['lost']['count']} | "
                + (" / ".join(examples) or "—")
            )
        lines += [
            "",
            "The JSON artifact contains complete witnesses and membership changes.",
        ]
    return "\n".join(
        lines + ["", "Independent threshold roles only. No on-chain verification.", ""]
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base")
    parser.add_argument("candidate")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    base = revision(args.base)
    candidate = revision(args.candidate)
    try:
        info = evaluate(base, candidate)
    except (ValueError, RecursionError, subprocess.CalledProcessError, OSError) as err:
        info = dict(
            schema="mycelium.authority-review/1",
            base=base,
            candidate=candidate,
            status="invalid",
            reason="Invalid or unreadable policy input. Review file types, size, JSON schema and duplicate keys.",
        )
        print("Validation failed:", ascii(str(err))[:240], file=sys.stderr)
    summary = markdown(info)
    print(summary)
    (args.out / "summary.md").write_text(summary, encoding="utf-8")
    (args.out / "report.json").write_text(
        json.dumps(info, indent=2) + "\n", encoding="utf-8"
    )
    if "comparison" in info:
        (args.out / "comparison.html").write_text(
            ad.render(info["comparison"]), encoding="utf-8"
        )
    return 2 if info["status"] == "invalid" else int(info["status"] == "review")


if __name__ == "__main__":
    sys.exit(main())
