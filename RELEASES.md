## Mycelium Core v0.47.0

Optimize an external Rust program and open the result in Studio as one file.

- **One-file Studio export.** `node solana/optimize/source/source.mjs NEW_DIR Cargo.toml CASES.json` now writes `studio.json` with schema `mycelium.studio/47`. It carries the recorded summary, every comparison pair, the selected binary only when one qualified, and additive provenance: compiler, fixture hash and counts, and each profile's settings. Each candidate records a concrete rejection reason. Identical builds still produce a baseline-only document with no candidate and no binary.
- **Clearer diagnostics.** Missing platform tools, a missing manifest, a virtual workspace manifest, an uncached dependency and a failed profile build now stop with a short message instead of a raw Cargo exit.
- **Same selection rules.** A candidate must match every observed outcome and custom code, cost no more on any tested input including rejection paths, and reduce total success CU. Ties use peak success CU, binary size and then hash. Rust stays the baseline; Rootbit, Rattle and Crust support is unchanged.

The tiered-fee example still selects `level1.so` at 105.398 mean success CU against 162.398 for Rust, and still rejects `size.so` at 77.398 because eight rejections cost more. The Pinocchio timelock program selects `speed.so` at 7,759 CU against 7,769. Both are local LiteSVM simulations with signature checks disabled.

## Mycelium Core v0.45.0

Run `npm ci --prefix solana --ignore-scripts --no-audit --no-fund` followed by `npm run quickstart` with Node 24. The Rust fee example generates and compares three sBPF candidates. The selected build reduces mean success cost from 46 to 43 CU on 1,000 successes and matches all 14 expected errors without increasing any sampled cost.

- Open the local HTML report or import `studio.json` into [Studio](https://usemycelium.tech/studio?tool=optimize).
- Try automatic rewrites for supported compiled programs, compare supplied candidates, or test six compiler profiles on trusted Rust source.
- Inspect the signed replay of 48 Rust workloads and the separate Rust, Rootbit, Rattle and Crust fee comparisons.
- Use `useMycelium/mycelium-core@v0.45.0` for the scalar Rust GitHub Action. It uses fixed Lean tactics on the supported model.

The quickstart uses local LiteSVM simulation with signatures disabled. Sampled compatibility is limited to the cases tested. Model-guided proof search remains private research.

### Changelog · v0.44.0 → v0.45.0

#### v0.44.0 · Hosted GitHub bot

The bot started explaining why a cheaper build can still be a poor choice. In the tiered fee example, the size profile averaged 77.398 CU per success but made eight rejections more expensive. The bot recommended `opt-level = 1` with `codegen-units = 1` instead. Mean success cost fell from 162.398 to 105.398 CU (35.1%) with no increase on any of the 1,014 sampled inputs.

The bot replays pinned builds for that example and can suggest generated candidates for supported Rust binaries. Recommendations stay separate from the policy verdict. [See a bot review](https://github.com/useMycelium/mycelium-core/pull/20#issuecomment-8240627876).

#### v0.45.0 · Core and Studio

- **Reproduce a result locally.** The new Node 24 CI job runs the same `npm run quickstart` command you can run locally after installing the Solana dependencies. It checks the 6.52% reduction in mean success CU on the Rust fee example, including all 14 expected error cases in the compatibility check.
- **Open one file in Studio.** In [Optimize → My builds](https://usemycelium.tech/studio?tool=optimize), choose a Rust `.so`, test cases and an optional candidate. Run the downloaded script locally, then open `studio.json`. Older reports still work with `results.json` and all matching `comparison-N.json` files.
- **Compare four languages.** [Benchmarks](https://usemycelium.tech/benchmarks) now includes Crust alongside Rust, Rootbit and Rattle in the table, chart and CSV. With the default Rust baseline, Crust had the lowest mean success CU on 47 of 48 workloads. Rootbit led on `residual`. Cost rankings alone do not establish matching behavior or error codes.
- **Find developer tools faster.** The homepage leads with Studio and benchmarks. Watch is available under **More**.
- **Pin the Action.** The README now uses `useMycelium/mycelium-core@v0.45.0` and documents the public verifier’s fixed Lean tactics and single-function Rust limits.

v0.44.0 identifies the hosted bot milestone. The previous published Core tag was [v0.2.0](https://github.com/useMycelium/mycelium-core/releases/tag/v0.2.0). [Review the Core changes](https://github.com/useMycelium/mycelium-core/pull/20).

## Mycelium Core v0.2.0

Compare two compiled Solana programs locally with `compare-so`. A change from rounding down to rounding up takes a 30-basis-point fee on 334 cents from 1 cent to 2. The CLI saves the input that reveals it.

- Inspect state changes, return data, custom errors, and compute units in offline HTML and JSON.
- Replay one failing input or set a per-case compute budget for CI.
- Run the included fee examples against three pinned SolanaBench binaries.

### Try it

Use Node 24, npm and Bun from the repository root.

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
bun run test:solana
bun run demo:10k
```

See the [Solana comparison guide](https://github.com/useMycelium/mycelium-core/blob/v0.2.0/solana/README.md) for fixture and replay commands. Use trusted binaries only. The simulation checks selected cases with signature verification disabled. Lean proofs remain scoped to the separate scalar Rust models.

Previous release · [v0.1.0](https://github.com/useMycelium/mycelium-core/releases/tag/v0.1.0)
