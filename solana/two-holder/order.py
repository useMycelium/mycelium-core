"""Pair the two exit orders within each rounding policy."""
from collections import Counter
from itertools import product


def analyze(lines):
    groups = {}
    for line in lines:
        tag, key, up, down = line.split()
        a, s, left, amount, who, reverse = key.split(",")
        if tag != "PAIR" or reverse not in ("false", "true"):
            raise ValueError("Unexpected trace key")
        identity = (int(a), int(s), int(left), int(amount), who)
        paths = groups.setdefault(identity, {})
        if reverse in paths:
            raise ValueError("Duplicate trace")
        paths[reverse] = (up, down)
    expected = {(a, s, l, x, w) for a, s, w in product(range(2, 11), range(2, 10), ("false", "true"))
                for l in range(1, s) for x in range(1, a)}
    if set(groups) != expected:
        raise ValueError("Incomplete set of initial conditions")
    result = {}
    for col, variant in enumerate(("ceil", "floor")):
        counts = Counter()
        for key, orders in groups.items():
            if set(orders) != {"false", "true"}:
                raise ValueError("Missing exit order")
            first, last = [orders[x][col].split(";") for x in ("false", "true")]
            if first[0] != last[0]:
                raise ValueError("Withdrawal changed between orders")
            def payout(path):
                if path[-1] == "X":
                    return None
                a, s, l, r, u, v = map(int, path[-1].split(","))
                if (a, s, l, r) != (0, 0, 0, 0) or min(u, v) < 0 or u + v != key[0]:
                    raise ValueError("Invalid terminal state")
                return v if key[-1] == "true" else u
            early, late = payout(first), payout(last)
            if early is None or late is None:
                if early is None and late is None:
                    counts["neither"] += 1
                else:
                    counts["onlyFirst" if late is None else "onlyLast"] += 1
            else:
                counts["both"] += 1
                counts["same" if early == late else "changed"] += 1
                if early != late:
                    counts["higherLast" if late > early else "higherFirst"] += 1
                    counts["maxGap"] = max(counts["maxGap"], abs(late - early))
        result[variant] = {k: counts[k] for k in (
            "both", "same", "changed", "higherLast", "higherFirst", "maxGap",
            "onlyFirst", "onlyLast", "neither")}
    return result
