## Mycelium Core v0.53.0

[Reproduce the six Token-2022 profiles](https://github.com/useMycelium/mycelium-core/tree/v0.53.0/solana/runtime/token2022).

- Replay 47 signed transactions per runner on LiteSVM 1.6.4 and local Agave 4.2.0. The earlier classic SPL Token and p-token studies remain available.
- Compare a 2-of-3 to 3-of-3 owner change with and without ImmutableOwner and PermanentDelegate. Check duplicate signers and atomic rollback.
- Track spendable and withheld units through rounding, a fee cap and a wrong quote. Exercise two synthetic transfer hooks and a disabled control.
- Check exact errors, instruction indices and five account snapshots. Tag publication requires the stateful job.

These fixtures use public keys and shared runtime components. They cover sampled behavior only. [Compare releases](https://github.com/useMycelium/mycelium-core/compare/v0.52.0...v0.53.0).

## Mycelium Core v0.52.0

[Compare SPL Token multisig accounts and replay owner rotation](https://github.com/useMycelium/mycelium-core/tree/v0.52.0/solana/runtime/multisig).

- Parse 355-byte snapshots, compare thresholds and list added, removed and retained members.
- Check 12 signed transactions per token build on LiteSVM and a local Agave validator. Verify the failed rotation, rollback and the first successful transfer under the new owner.
- Gate publishing on the version tag, package, release notes and stateful replay. Label recorded performance results and document bzip2 for the timelock build.

The local runners share components. The cases use public synthetic identities and do not audit a live treasury.

Pin the scalar Rust Action to `useMycelium/mycelium-core@v0.52.0`. [Compare releases](https://github.com/useMycelium/mycelium-core/compare/v0.51.0...v0.52.0).

## Mycelium Core v0.51.0

[Replay token payouts and timelock proposals](https://github.com/useMycelium/mycelium-core/tree/v0.51.0/solana/runtime/studies) in LiteSVM and a separate local Agave validator.

- Run 42 signed transactions per runner across classic SPL Token, p-token and two Rust builds of the Pinocchio timelock.
- Inspect a failed payout that leaves balances unchanged. Direct and batched instructions report the same custom error at different instruction positions.
- Check proposal creation, a one-hour delay, maximum u64 amounts, invalid destinations and a malformed instruction. Compare account data, owners, balances and executable flags, with a checked time adjustment for the proposal.
- Download deterministic results and per-run receipts from the Stateful runtime evidence workflow.

Both runners share Solana code. These are sampled local checks. The existing Lean counter theorem does not cover these programs.

Pin the scalar Rust Action to `useMycelium/mycelium-core@v0.51.0`. [Compare releases](https://github.com/useMycelium/mycelium-core/compare/v0.50.0...v0.51.0).

## Mycelium Core v0.50.0

[Replay the counter](https://github.com/useMycelium/mycelium-core/tree/v0.50.0/solana/runtime) against the original wrapping Lean model, a checked-add hypothesis, LiteSVM and a separate local Agave validator.

- Inspect the overflow input where the original model wraps to 1 and the compiled counter returns custom error 11.
- Compare six inputs across two builds. The amount-1 change returns custom error 13 under the new guard. A malformed System Program instruction tests a built-in error separately.
- Compare state and reviewer data, owners, balances and executable flags after signed transactions. Download results and generated counterexamples from the Counter runtime evidence workflow.

The Lean theorem covers a concrete model example. The replay samples two binaries and shares Solana runtime components. It does not establish binary equivalence or mainnet behavior.

Pin the scalar Rust Action to `useMycelium/mycelium-core@v0.50.0`. [Compare releases](https://github.com/useMycelium/mycelium-core/compare/v0.49.0...v0.50.0).

## Mycelium Core v0.49.0

[Open Evidence Explorer](https://usemycelium.tech/studio?tool=optimize#evidence) to inspect five intentional changes alongside five unchanged controls. Download the first flagged input for each example or review the full replay.

### What the checks caught

- Two copies of the same altered Rust binary agreed on all 1,014 cases. A separate integer calculation disagreed with 40 of 1,000 successful fees. At the tier boundary the expected fee was 3,950 and the build returned 3,949.
- Eight rejections cost more under the size profile. The first rose from 31 to 55 compute units.
- Eight invalid inputs produced different custom error codes in Rust and Rootbit.
- Crust rounding changed one result from 1 to 2. A counter guard rejected amount 1 in one of 10,003 cases.

### Reproduce the results

Follow the [replay instructions](https://github.com/useMycelium/mycelium-core/tree/v0.49.0/solana/optimize/evidence) to rebuild temporary Rust programs and verify the eight output files. The report digest covers the exact bytes of `results.json`. Changes to reference fixtures now trigger the optimization workflow.

These controlled LiteSVM replays disabled signature checks. The separate calculation covers successful tiered fees only. No runtime independence, formal proof or production audit is claimed.

Pin the scalar Rust Action to `useMycelium/mycelium-core@v0.49.0`. [Compare releases](https://github.com/useMycelium/mycelium-core/compare/v0.48.0...v0.49.0).

## Mycelium Core v0.48.0

Compare compute use, local simulation speed and binary size separately. [Open the recorded performance report](https://usemycelium.tech/performance) or [run the benchmark](https://github.com/useMycelium/mycelium-core/tree/v0.48.0/solana/optimize/perf) on your machine.

### Try it with Node 24

From a checkout of this release, run the following commands and open `fee-floor/performance.html`.

```sh
npm ci --prefix solana --ignore-scripts --no-audit --no-fund
node solana/optimize/perf/run.mjs languages ./fee-floor
```

- Replay Rust, Rootbit, Rattle, Crust and a specialized Mycelium sBPF build on the same fee-floor cases.
- Use the optional nine-profile runner for a trusted Rust program. The existing six-profile command remains available.
- Inspect median and p95 simulation times for successes and expected errors, individual CU increases and program sizes. A changed result, a different custom code or any individual CU increase excludes a candidate from all three recommendations.
- Review the raw timing CSV, performance JSON and Markdown summary. Studio accepts the existing compute selection through `studio.json`. The HTML report includes speed and size.
- The Rust optimization workflow adds a job summary for the tiered example. Timing is advisory and does not block a merge.

In the recorded tiered example, the compute choice reduced mean success CU from 162.398 to 105.398 across 1,000 successes. All 14 expected errors matched. A different build reduced binary size from 1,888 to 1,512 bytes. No candidate met the speed rule. LiteSVM used local simulations with signature checks disabled. Sampled matches cannot establish equivalence or predict transaction fees or network confirmation times.

Pin the scalar Rust Action to `useMycelium/mycelium-core@v0.48.0`. [Compare the releases](https://github.com/useMycelium/mycelium-core/compare/v0.47.0...v0.48.0).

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
