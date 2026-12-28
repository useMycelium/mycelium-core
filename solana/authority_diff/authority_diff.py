"""Compare independent k-of-n authorization policies. Standard library only."""

import argparse
import hashlib
import html
import json
import math
import re
import sys
from pathlib import Path

SCHEMA = "mycelium.authority-policy/1"
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}")
LIMIT = 128
MAX_BYTES = 524288


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique(items):
    obj = {}
    for k, v in items:
        require(k not in obj, "duplicate JSON property")
        obj[k] = v
    return obj


def valid_id(name):
    return type(name) is str and ID.fullmatch(name) is not None


def read_policy(path):
    with Path(path).open("rb") as f:
        raw = f.read(MAX_BYTES + 1)
    require(len(raw) <= MAX_BYTES, "policy exceeds 512 KiB")
    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    require(
        type(data) is dict
        and set(data) == {"schema", "roles"}
        and data["schema"] == SCHEMA,
        "expected schema mycelium.authority-policy/1 and roles only",
    )
    roles = data["roles"]
    require(
        type(roles) is dict and len(roles) <= 64,
        "roles must be an object with at most 64 entries",
    )
    result = {}
    for name, rule in roles.items():
        require(valid_id(name), "invalid role name")
        require(
            type(rule) is dict and set(rule) == {"members", "threshold"},
            f"{name}: expected members and threshold only",
        )
        m, k = rule["members"], rule["threshold"]
        require(
            type(m) is list and 1 <= len(m) <= LIMIT and all(valid_id(x) for x in m),
            f"{name}: invalid members",
        )
        require(len(m) == len(set(m)), f"{name}: duplicate member")
        require(type(k) is int and 1 <= k <= len(m), f"{name}: impossible threshold")
        result[name] = (frozenset(m), k)
    return result, hashlib.sha256(raw).hexdigest()


def keys(policy):
    return {m for members, _ in policy.values() for m in members}


def replace_key(before, old, new):
    require(
        valid_id(old)
        and valid_id(new)
        and old in keys(before)
        and new not in keys(before),
        "replacement needs an existing key and a new key",
    )
    return {
        name: (frozenset(new if x == old else x for x in members), k)
        for name, (members, k) in before.items()
    }


# An absent role denies every request.
DENY = (frozenset(), 1)


def allows(rule, signed):
    return len(rule[0] & signed) >= rule[1]


def distribution(n):
    sums = [0]
    for i in range(n + 1):
        sums.append(sums[-1] + math.comb(n, i))
    return sums


def direction(deny, allow, universe):
    """Count signer sets denied on the left and allowed on the right."""
    left, l = deny
    right, r = allow
    both = left & right
    lost = left - right
    fresh = right - left
    other = universe - (left | right)
    dl = distribution(len(lost))
    dr = distribution(len(fresh))
    count = 0
    for i in range(len(both) + 1):
        below = dl[max(0, min(l - i, len(lost) + 1))]
        above = dr[-1] - dr[max(0, min(r - i, len(fresh) + 1))]
        count += math.comb(len(both), i) * below * above
    count <<= len(other)
    # Take right-only members first. Every accepted set needs at least r signers.
    witness = sorted((sorted(fresh) + sorted(both))[:r])
    reachable = allows(allow, set(witness)) and not allows(deny, set(witness))
    require(reachable == (count > 0), "witness disagrees with count")
    return {"count": str(count), "minimumWitness": witness if reachable else None}


def compare(left, right, universe):
    plus = direction(left, right, universe)
    minus = direction(right, left, universe)
    n = int(plus["count"]) + int(minus["count"])
    out = {
        "membersAdded": sorted(right[0] - left[0]),
        "membersRemoved": sorted(left[0] - right[0]),
        "threshold": [x[1] if x[0] else None for x in (left, right)],
        "gained": plus,
        "lost": minus,
        "changed": str(n),
    }
    if n and len(universe) <= 10:
        labels = sorted(universe)
        rows = []
        for i in range(1 << len(labels)):
            signed = {x for j, x in enumerate(labels) if i >> j & 1}
            a, b = allows(left, signed), allows(right, signed)
            if a != b:
                rows.append({"signers": sorted(signed), "before": a, "after": b})
        require(
            len(rows) == n and sum(x["after"] for x in rows) == int(plus["count"]),
            "enumeration disagrees with count",
        )
        out["allChanges"] = rows
    return out


def analyze(before, candidate, expected, signed=None):
    u = keys(before) | keys(candidate) | keys(expected)
    require(len(u) <= LIMIT, "more than 128 distinct signer IDs across policies")
    if signed is not None:
        require(
            len(signed) == len(set(signed)) and set(signed) <= u,
            "unknown or duplicate signer",
        )
    rows = []
    for name in sorted(before.keys() | candidate.keys() | expected.keys()):
        a, b, e = (p.get(name, DENY) for p in (before, candidate, expected))
        row = {
            "role": name,
            "actual": compare(a, b, u),
            "drift": compare(e, b, u),
            "unexpectedRetentions": sorted((a[0] - e[0]) & b[0]),
            "missingReplacements": sorted((e[0] - a[0]) - b[0]),
        }
        if signed is not None:
            row["decision"] = {
                k: allows(v, set(signed))
                for k, v in [("before", a), ("expected", e), ("candidate", b)]
            }
        rows.append(row)
    return {
        "schema": "mycelium.authority-diff/1",
        "status": (
            "review" if any(x["drift"]["changed"] != "0" for x in rows) else "match"
        ),
        "universe": sorted(u),
        "setsPerRole": str(1 << len(u)),
        "signers": signed,
        "roles": rows,
    }


def summarize(r):
    def label(x):
        return "absent" if x is None else str(x)

    def names(xs):
        return ", ".join(xs) or "none"

    lines = [
        f"Mycelium  /  {r['status'].upper()}  /  {r['setsPerRole']} signer sets per role",
        "Actual compares before with candidate. Drift compares the intended policy with candidate.",
    ]
    for x in r["roles"]:
        lines.append("")
        lines.append(
            f"{x['role']}    actual {x['actual']['changed']} changed    drift {x['drift']['changed']} changed"
        )
        for field in ("actual", "drift"):
            d = x[field]
            if d["changed"] == "0":
                continue
            lines.append(
                f"  {field}   threshold {' → '.join(map(label,d['threshold']))}    added {names(d['membersAdded'])}    removed {names(d['membersRemoved'])}"
            )
            for k in ("gained", "lost"):
                if d[k]["minimumWitness"]:
                    lines.append(
                        f"    {k} {d[k]['count']}    smallest example   {' + '.join(d[k]['minimumWitness'])}"
                    )
        if x["unexpectedRetentions"]:
            lines.append(
                "  Unexpectedly retained   " + names(x["unexpectedRetentions"])
            )
        if x["missingReplacements"]:
            lines.append(
                "  Missing intended members   " + names(x["missingReplacements"])
            )
        if "decision" in x:
            lines.append(
                "  "
                + names(r["signers"])
                + "    "
                + "    ".join(
                    k + " " + ("allow" if v else "deny")
                    for k, v in x["decision"].items()
                )
            )
    return "\n".join(lines)


def render(r):
    esc = html.escape
    h = [
        """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mycelium · Authority Diff</title>
<style>body{background:#111113;color:#f1f0e9;font:16px/1.5 system-ui;margin:5% auto;max-width:1000px;padding:0 5%}h1{font-size:clamp(28px,6vw,56px);margin:.4em 0}b,summary{color:#ff8848}aside{color:#84dada}article{border-top:1px solid #484747;margin-top:28px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(315px,100%),1fr));gap:12px}div{background:#1c1c1f;border-radius:10px;padding:16px;overflow-wrap:anywhere}h3{margin-top:0}summary{cursor:pointer}td,th{text-align:left;padding:6px;border-bottom:1px solid #444}table{width:100%}p{overflow-wrap:anywhere}small{color:#bababa}h2{overflow-wrap:anywhere}</style>
<body><b>MYCELIUM &nbsp; / &nbsp; AUTHORITY DIFF &nbsp; / &nbsp; v0.24</b>"""
    ]
    h.append(
        f"<h1>{'Review required' if r['status']=='review' else 'Matches intended policy'}</h1><aside>{r['setsPerRole']} possible signer sets per role · {len(r['universe'])} signer IDs</aside>"
    )
    h.append("<p>Intent &nbsp; " + esc(r["intent"]) + "</p>")
    for x in r["roles"]:
        h.append("<article><h2>" + esc(x["role"]) + "</h2>")
        for k, t in [
            ("unexpectedRetentions", "Unexpectedly retained"),
            ("missingReplacements", "Missing intended members"),
        ]:
            if x[k]:
                h.append("<p><b>" + t + "</b> &nbsp; " + esc(", ".join(x[k])) + "</p>")
        if "decision" in x:
            h.append(
                "<p>"
                + esc(" + ".join(r["signers"]) or "No signers")
                + " &nbsp; "
                + " · ".join(
                    k + " " + ("allow" if v else "deny")
                    for k, v in x["decision"].items()
                )
                + "</p>"
            )
        h.append("<section>")
        for k, title in [
            ("actual", "Before → Candidate"),
            ("drift", "Intended → Candidate"),
        ]:
            d = x[k]
            h.append(
                f"<div><h3>{title}</h3><aside>{d['changed']} changed decisions</aside><p>Threshold &nbsp; "
                + " → ".join(str(v or "absent") for v in d["threshold"])
                + "</p>"
            )
            for f, t in [("membersAdded", "Added"), ("membersRemoved", "Removed")]:
                if d[f]:
                    h.append("<p>" + t + " &nbsp; " + esc(", ".join(d[f])) + "</p>")
            for f in ["gained", "lost"]:
                v = d[f]
                if v["minimumWitness"]:
                    h.append(
                        f"<p>{v['count']} {f} · smallest example &nbsp; <b>"
                        + esc(" + ".join(v["minimumWitness"]))
                        + "</b></p>"
                    )
            if "allChanges" in d:
                h.append(
                    "<details><summary>Every changed signer set</summary><table><tr><th>Signers</th><th>Decision</th></tr>"
                )
                for z in d["allChanges"]:
                    h.append(
                        "<tr><td>"
                        + esc(" + ".join(z["signers"]))
                        + "</td><td>"
                        + ("Deny → Allow" if z["after"] else "Allow → Deny")
                        + "</td></tr>"
                    )
                h.append("</table></details>")
            h.append("</div>")
        h.append("</section></article>")
    h.append(
        "<p><small>Independent threshold rules only. Counts use all named signers. Full lists appear for up to 10 signer IDs. No chain data, signatures, or execution checked.</small></p></body></html>"
    )
    return "".join(h)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("before", type=Path)
    p.add_argument("candidate", type=Path)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--expected", type=Path)
    g.add_argument("--replace", nargs=2, metavar=("OLD", "NEW"))
    p.add_argument("--signers", nargs="*", help="show these signers for each role")
    p.add_argument("--out", type=Path, help="new directory for JSON and HTML reports")
    p.add_argument(
        "--report-only",
        action="store_true",
        help="return 0 even when review is required",
    )
    args = p.parse_args(argv)
    try:
        before, h1 = read_policy(args.before)
        candidate, h2 = read_policy(args.candidate)
        hashes = {"before": h1, "candidate": h2}
        if args.expected:
            expected, hashes["expected"] = read_policy(args.expected)
            intent = "Provided expected policy"
        elif args.replace:
            expected = replace_key(before, *args.replace)
            intent = (
                "Replace "
                + " → ".join(args.replace)
                + " in every role, keeping thresholds"
            )
        else:
            expected = before
            intent = "Keep the original policy"
        r = analyze(before, candidate, expected, args.signers)
        r.update(inputsSHA256=hashes, intent=intent)
        if args.out:
            page = render(r)
            args.out.mkdir(exist_ok=False, parents=True)
            (args.out / "report.json").write_text(
                json.dumps(r, indent=2) + "\n", encoding="utf-8"
            )
            (args.out / "index.html").write_text(page, encoding="utf-8")
        print(summarize(r))
        return int(r["status"] == "review" and not args.report_only)
    except (ValueError, OSError, RecursionError) as e:
        p.error(str(e))


if __name__ == "__main__":
    sys.exit(main())
