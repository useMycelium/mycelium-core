## Mycelium Core v0.47.0

Compare six Rust build profiles for a Solana program, then review the results in [Studio](https://usemycelium.tech/studio?tool=optimize) with a single file.

### Try the Rust profile runner

Follow the [compiler setup](https://github.com/useMycelium/mycelium-core/tree/v0.47.0/solana/optimize/source) for Node 24 and Anza platform-tools v1.57. From the repository root, run `node solana/optimize/source/demo.mjs ./tiered-demo`. Choose **My builds → Open results** and select `tiered-demo/review/studio.json`.

- The new `mycelium.studio/47` export includes compiler settings, fixture counts and hashes, all recorded comparisons and the selected binary when a build qualifies. Identical profiles produce a baseline-only export.
- Studio checks the recorded evidence for consistency and shows why each build qualified or failed. Older single-file and multi-file imports still work.
- The runner reports missing tools, incorrect manifest paths, workspace-only manifests, uncached dependencies and compiler failures.

### Why the lowest average lost

In the tiered-fee example, six profiles produced four distinct binaries. The selected `level1.so` reduced mean compute per successful call from **162.398 to 105.398 CU (35.1%)**. All 1,000 successes and 14 expected custom errors matched. No sampled input cost more. The `size.so` build averaged 77.398 CU per success but increased the cost of eight rejections.

These are local LiteSVM simulations with signature checks disabled. Matching these samples does not prove equivalence on untested inputs. Use trusted code and review the evidence before deploying.

### Also included since v0.45.0

The [Solana studies](https://usemycelium.tech/solana-studies) compare two token payouts and a Pinocchio timelock. The ten-profile timelock study selected `fat2` at 7,759 CU, down from 7,769. Three builds tied on success CU and binary size broke the tie.

Pin the scalar Rust GitHub Action to `useMycelium/mycelium-core@v0.47.0`. [Compare the releases](https://github.com/useMycelium/mycelium-core/compare/v0.45.0...v0.47.0).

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
