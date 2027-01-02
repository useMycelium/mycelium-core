# Compare Solana Rust build profiles

Use a trusted Rust program crate with one cdylib target and a workspace Cargo.lock. This runner uses Cargo from Anza platform-tools v1.57 and builds sBPF v3 with the crate's default features. It does not edit Rust source or use a wallet. Cargo runs frozen, so dependency sources must already be cached. Build scripts, local Cargo configuration and procedural macros execute on your machine. There is no sandbox or network isolation. Only use projects and dependencies you trust.

## Run the example

Use Node 24 and Python 3 on macOS or Linux, with curl, tar and bzip2 available. From the repository root run

    npm ci --prefix solana --ignore-scripts --no-audit --no-fund
    MYCELIUM_PLATFORM_TOOLS="$(python3 -I solana/optimize/source/tools.py "$HOME/.cache/mycelium-tools" | tail -n 1)"
    export MYCELIUM_PLATFORM_TOOLS
    node --test solana/optimize/source/source.test.mjs
    node solana/optimize/source/demo.mjs ./tiered-demo

The helper downloads the matching Anza release archive into a private cache on first use and verifies its SHA-256 before extraction. You can also set MYCELIUM_PLATFORM_TOOLS to an existing trusted v1.57 platform-tools directory containing rust and llvm.

Open tiered-demo/review/index.html. The tiered fee demo computes a reference answer independently for every successful baseline call. Input units above 5,000 pay half the rate. The discount and cap apply before returning the result. The example is for local use only.

## Try an existing program

    node solana/optimize/source/source.mjs ./review ./my-program/Cargo.toml ./cases.json

Select the member crate's manifest in a workspace. The output directory must be new. Provide your own [replay fixtures](../local/README.md) for the program's instruction and account layout. Include at least one success and one expected custom error. The demo fixtures only describe the example program. Real programs can require built-ins or dependencies that the local simulator cannot provide. This command does not fetch missing state or build arbitrary Anchor workspaces. An unsupported build, invalid baseline or missing dependency stops the run.

The baseline is a fresh release build for this target, which may differ from a previously deployed program. Five alternatives use Cargo release profile overrides. Speed requests level 3 with fat LTO and one codegen unit. Balanced, Level 1, Size and Compact request levels 2, 1, s and z respectively with one codegen unit. Other project settings remain in effect. Cargo overrides for individual packages can affect the final flags. Identical stripped binaries are compared once. Builds use separate temporary target directories.

The selection rule requires a reduction in total successful CU with no increase on any tested input, matching observed outcomes and matching custom errors. Among eligible candidates, ties use peak success CU, binary size and then binary hash. A smaller file alone does not qualify. The report records the compiler, requested overrides and hashes. The workspace fingerprint covers workspace member Rust sources, manifests and lockfile, not every possible build input. Keep local dependencies and configuration stable.

Open review/index.html. The builds directory contains the distinct compiled artifacts. Only a strict improvement produces report/selected.so. To review in Studio, open Optimize → My builds and choose review/studio.json. It is one file with schema `mycelium.studio/47` that carries the recorded summary, every comparison pair, the selected binary when one qualified, and additive provenance: compiler, fixture hash and counts, and each profile's settings. Each candidate also records a concrete rejection reason. If all profiles are identical, the runner records a baseline replay and still writes a baseline-only `studio.json` with no candidate and no binary. Older reports still import as `results.json` plus every `report/comparison-N.json`, up to 64 MiB.

The simulator checks supplied cases independently and disables signature verification. For user projects it compares to the Rust baseline, without an independent functional oracle. Coverage excludes untested inputs and full transaction sequences. Keep private inputs and reports local. No deployment is performed.
