"""Optional billable CPU runner. Use python3 -m modal run modal_shadow.py."""

import json
import os
from pathlib import Path
import tempfile
import modal

app = modal.App("mycelium-shadow-v016")
root = Path(__file__).resolve().parent
image = modal.Image.from_registry("node:24.24.0-bookworm", add_python="3.12")
image = image.run_commands(
    "curl -fsSL https://static.rust-lang.org/rustup/archive/1.29.4/x86_64-unknown-linux-gnu/rustup-init -o /tmp/rustup-init && echo 'dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13  /tmp/rustup-init' | sha256sum -c - && chmod +x /tmp/rustup-init && /tmp/rustup-init -y --profile minimal --default-toolchain 1.101.0 --no-modify-path",
    "mkdir -p /core/solana/native/src /core/solana/runs",
)
image = image.env(
    {
        "PATH": "/root/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    }
)
for path in (
    "package.json",
    "package-lock.json",
    "native/Cargo.lock",
    "native/Cargo.toml",
    "native/src/main.rs",
):
    image = image.add_local_file(root / path, "/core/solana/" + path, copy=True)
image = image.run_commands(
    "cd /core/solana && npm ci --ignore-scripts --no-audit --no-fund && cargo build --locked --release --manifest-path native/Cargo.toml -j 2"
)
# Explicit allowlist. No checkout directories, secrets or local toolchain artifacts.
for name in ("shadow.mjs", "shadow-engine.mjs", "behavior.mjs", "behavior-ci.mjs",
             "behavior-policy.mjs", "fixtures.mjs", "compare.mjs", "crust.mjs", "reference.mjs"):
    image = image.add_local_file(root / name, "/core/solana/" + name, copy=True)
for name in ("counter", "threshold", "floor-rs", "floor-root", "floor-rt"):
    rel = "testdata/v1/" + name + ".so.b64"
    image = image.add_local_file(root / rel, "/core/solana/" + rel, copy=True)
for name in ("fee_floor", "fee_ceil"):
    for ext in (".crust", ".so.b64"):
        rel = "examples/crust/" + name + ext
        image = image.add_local_file(root.parent / rel, "/core/" + rel, copy=True)
image = image.add_local_file(root / "modal_shadow.py", "/root/modal_shadow.py", copy=True)

@app.function(image=image, include_source=False, cpu=2, memory=4096, timeout=1200,
              block_network=True, restrict_modal_access=True, allow_pickle=False, max_containers=1)
def replay(samples: int) -> str:
    import subprocess
    if not 4 <= samples <= 10000:
        raise ValueError("Use 4..10000 samples")
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "shadow.json"
        subprocess.run(["node", "solana/shadow.mjs", "demo", "--samples", str(samples),
                        "--out", str(out)], cwd="/core", timeout=1100, check=True)
        return out.read_text()

@app.local_entrypoint()
def main(samples: int = 10000):
    if not 4 <= samples <= 10000:
        raise ValueError("Use 4..10000 samples")
    data = json.loads(replay.remote(samples))
    if data["parity"] is not True or data["cases"] != 6 * samples + 43:
        raise RuntimeError("Incomplete shadow result")
    directory = root.parent / "reports"
    directory.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="modal-shadow-", dir=directory)) / "report.json"
    out.write_text(json.dumps(data, indent=2) + "\n")
    print("Engines agree across", data["cases"], "pairs. Check individual behavior outcomes.")
    print(out)
