"""Optional CPU replay. The caller checks Lean and compiles locally."""

import json, subprocess, tempfile
from pathlib import Path
import modal

app = modal.App("mycelium-authoritybench-v023")
here = Path(__file__).resolve().parent
image = modal.Image.from_registry("node:24.24.0-bookworm", add_python="3.12")
for name in ("package.json", "package-lock.json"):
    image = image.add_local_file(here.parent / name, "/bench/" + name, copy=True)
image = image.run_commands("cd /bench && npm ci --ignore-scripts --no-audit --no-fund")
image = image.add_local_file(here / "replay.mjs", "/bench/replay.mjs", copy=True)
inputs = ("rotated.so", "stale.so", "lowered.so", "predictions.json")


@app.function(image=image, cpu=2, memory=2048, timeout=900, retries=0)
def replay(payload: dict, rounds: int):
    if set(payload) != set(inputs) or not 1 <= rounds <= 100:
        raise ValueError("Invalid input")
    with tempfile.TemporaryDirectory() as td:
        for name in inputs:
            (Path(td) / name).write_bytes(payload[name])
        subprocess.run(["node", "/bench/replay.mjs", td, str(rounds)], check=True)
        return (Path(td) / "report.json").read_bytes()


def compare(local, remote):
    for key in ("schema", "rounds", "transactions", "summaries", "totalFeeLamports"):
        if local[key] != remote[key]:
            raise ValueError("Remote mismatch in " + key)
    for report in (local, remote):
        if len(report["rows"]) != report["transactions"]:
            raise ValueError("Incomplete replay")
    for i, (a, b) in enumerate(zip(local["rows"], remote["rows"])):
        for key in (
            "round",
            "name",
            "label",
            "ops",
            "mask",
            "error",
            "fee",
            "beforeHex",
            "afterHex",
            "cu",
        ):
            if a[key] != b[key]:
                raise ValueError(f"Remote mismatch at row {i} in {key}")


@app.local_entrypoint()
def main(evidence: str, rounds: int = 1):
    out = Path(evidence)
    local = json.loads((out / "report.json").read_text())
    if rounds != local["rounds"]:
        raise ValueError("Wrong round count")
    raw = replay.remote({name: (out / name).read_bytes() for name in inputs}, rounds)
    remote = json.loads(raw)
    compare(local, remote)
    with (out / "modal.json").open("xb") as f:
        f.write(raw)
    print(
        "Modal parity passed",
        remote["transactions"],
        "transactions",
        remote["sendUs"],
        "µs",
    )
