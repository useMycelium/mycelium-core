"""Run directly with python3 -I test_diff.py, including outside the checkout."""

import contextlib, io, itertools, json, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import authority_diff as ad

EX = HERE / "examples"


def read(n):
    return ad.read_policy(EX / (n + ".json"))[0]


def subsets(u):
    for size in range(len(u) + 1):
        for ss in itertools.combinations(sorted(u), size):
            yield frozenset(ss)


class Tests(unittest.TestCase):
    def test_all_four_key_rules(self):
        u = set("ABCD")
        ss = list(subsets(u))
        rules = [ad.DENY] + [(s, k) for s in ss for k in range(1, len(s) + 1)]
        self.assertEqual(len(rules), 33)
        for a, b in itertools.product(rules, repeat=2):
            actual = ad.compare(a, b, u)
            gained = []
            lost = []
            for s in ss:
                x = sum(m in s for m in a[0]) >= a[1]
                y = sum(m in s for m in b[0]) >= b[1]
                if y and not x:
                    gained.append(s)
                if x and not y:
                    lost.append(s)
            for k, oracle in [("gained", gained), ("lost", lost)]:
                self.assertEqual(int(actual[k]["count"]), len(oracle))
                w = actual[k]["minimumWitness"]
                if oracle:
                    self.assertIn(frozenset(w), oracle)
                    self.assertEqual(len(w), len(oracle[0]))
                else:
                    self.assertIsNone(w)
                self.assertEqual(
                    {
                        frozenset(z["signers"])
                        for z in actual.get("allChanges", [])
                        if z["after"] == (k == "gained")
                    },
                    set(oracle),
                )

    def test_rotation(self):
        a = read("before")
        intent = ad.replace_key(a, "A", "D")
        self.assertEqual(intent, read("rotated"))
        for n, spend, vote in [
            ("rotated", 0, 0),
            ("stale", 4, 0),
            ("lowered", 0, 6),
            ("both", 4, 6),
        ]:
            r = ad.analyze(a, read(n), intent)
            self.assertEqual(
                [int(x["drift"]["changed"]) for x in r["roles"]], [spend, vote]
            )
            self.assertEqual(r["status"], "review" if spend + vote else "match")
        stale = ad.analyze(a, read("stale"), intent, ["A"])["roles"][0]
        self.assertEqual(stale["actual"]["changed"], "0")
        self.assertEqual(stale["unexpectedRetentions"], ["A"])
        self.assertEqual(stale["missingReplacements"], ["D"])
        self.assertEqual(
            stale["decision"], dict(before=True, expected=False, candidate=True)
        )

    def test_roles_created_removed(self):
        a = {"a": (frozenset("AB"), 2)}
        b = {"b": (frozenset("B"), 1)}
        r = ad.analyze(a, b, a)
        self.assertEqual([x["drift"]["changed"] for x in r["roles"]], ["1", "2"])
        self.assertEqual(ad.analyze({}, {}, {})["setsPerRole"], "1")

    def test_large(self):
        u = frozenset(str(i) for i in range(128))
        r = ad.compare((u, 65), (u, 64), u)
        self.assertEqual(int(r["gained"]["count"]), ad.math.comb(128, 64))
        self.assertEqual(len(r["gained"]["minimumWitness"]), 64)
        self.assertNotIn("allChanges", r)
        self.assertEqual(ad.direction(ad.DENY, (u, 1), u)["count"], str(2**128 - 1))
        with self.assertRaises(ValueError):
            ad.analyze({"a": (u, 2)}, {"b": (frozenset(["other"]), 1)}, {})

    def test_invalid_input(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "in"
            for m, t in [
                (["A", "A"], 1),
                (["A"], 0),
                (["A"], 2),
                (["A"], True),
                (["A"], 1.0),
                ([], 1),
                (["<p>"], 1),
                ([{}], 1),
            ]:
                p.write_text(
                    json.dumps(
                        dict(
                            schema=ad.SCHEMA,
                            roles={"vote": dict(members=m, threshold=t)},
                        )
                    )
                )
                with self.assertRaises(ValueError):
                    ad.read_policy(p)
            for raw in [
                '{"schema":"mycelium.authority-policy/1","roles":{},"roles":{}}',
                "{}",
                "null",
                "[]",
                '{"schema":"mycelium.authority-policy/1","roles":{},"extra":true}',
                " " * 524289,
            ]:
                p.write_text(raw)
                with self.assertRaises(ValueError):
                    ad.read_policy(p)

    def test_ids(self):
        a = read("before")
        for old, new in [("A", "A"), ("A", "C"), ("Z", "A"), ("A", "<")]:
            with self.assertRaises(ValueError):
                ad.replace_key(a, old, new)
        for bad in [["C", "C"], ["z"]]:
            with self.assertRaises(ValueError):
                ad.analyze(a, a, a, bad)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(
            io.StringIO()
        ), contextlib.redirect_stderr(io.StringIO()):
            out = Path(d) / "report"
            args = [str(EX / "before.json"), str(EX / "stale.json")]
            self.assertEqual(ad.main(args), 1)
            self.assertEqual(ad.main(args + ["--expected", args[1]]), 0)
            self.assertEqual(ad.main(args + ["--report-only"]), 0)
            self.assertEqual(
                ad.main(args + ["--replace", "A", "D", "--out", str(out)]), 1
            )
            self.assertTrue((out / "index.html").is_file())
            self.assertEqual(
                json.loads((out / "report.json").read_text())["status"], "review"
            )
            with self.assertRaises(SystemExit) as ctx:
                ad.main(args + ["--out", str(out)])
            self.assertEqual(ctx.exception.code, 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
