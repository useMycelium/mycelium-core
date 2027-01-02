# Mycelium Core

Compare Solana builds, find inputs that change behavior and measure compute units before shipping a rewrite.

[Studio](https://usemycelium.tech/studio?tool=optimize) · [Benchmarks](https://usemycelium.tech/benchmarks) · [Release notes](RELEASES.md)

## Quickstart

Use Node 24 and npm. Run these commands in a fresh checkout.

```sh
git clone --branch v0.53.0 --depth 1 https://github.com/useMycelium/mycelium-core.git
cd mycelium-core
npm ci --prefix solana --ignore-scripts --no-audit --no-fund
npm run quickstart
```

The included Rust fee example generates three candidates. The selected build uses **43 instead of 46 mean compute units per success**. It matches 1,000 successful inputs and 14 custom errors with no individual cost increase. Open the printed HTML report or load the single `studio.json` file in Studio under **Optimize → My builds → Open results**.

LiteSVM simulates these inputs with signature checks disabled. This result applies to the sampled cases. Review and replay your own fixtures before adopting a build.

### Compare Rust compiler settings

To run the six-profile study, follow the [compiler setup](solana/optimize/source/README.md) and run `node solana/optimize/source/demo.mjs ./tiered-demo` from this checkout. Open `tiered-demo/review/studio.json` in [Studio](https://usemycelium.tech/studio?tool=optimize) under **My builds → Open results**. Expand **Build and fixture provenance** to inspect compiler versions, profile settings and the fixture hash.

The tiered-fee demo selects a build that saves 57 CU per successful call on average. A cheaper profile raises the cost of eight rejected inputs, so the runner rules it out. [Read the results](https://usemycelium.tech/docs#rust-profiles).

### Compare compute, local speed and binary size

Run `node solana/optimize/perf/run.mjs languages ./performance` after the npm install above. [Explore the recorded performance report](https://usemycelium.tech/performance). Open `performance/performance.html` to compare Rust, Rootbit, Rattle, Crust and a specialized Rust build. [Try nine Rust profiles on a trusted project](solana/optimize/perf/README.md).

## Choose your next check

- [Replay Token-2022 owner changes, withheld fees and transfer hooks](solana/runtime/token2022/README.md) in LiteSVM and local Agave.
- [Review SPL multisig snapshots and replay signed owner rotations](solana/runtime/multisig/README.md) across classic SPL Token and p-token.
- [Check signed token payouts and timelock proposals](solana/runtime/studies/README.md) in LiteSVM and a local Agave validator.
- [Reproduce five intentional changes](solana/optimize/evidence/README.md) and see why matching builds can still compute the wrong fee.
- [Replay the token payout and Pinocchio timelock studies](solana/studies/README.md) to inspect rollback, custom errors and compiler costs.
- [Compare or rewrite a compiled program](solana/optimize/local/README.md) with Node 24. Automatic generation supports selected compact sBPF v3 layouts. You can also supply compiled candidates.
- [Compare Rust build profiles](solana/optimize/source/README.md) with Anza platform-tools v1.57 on trusted source. The runner writes one `studio.json` for Studio with provenance and a rejection reason per candidate.
- [Review the Solana policy](solana/POLICY.md) to understand which builds a pull request checks.

Bun and Lean are needed for the scalar proof workflow below. The public verifier uses fixed tactics. Model-guided proof search is private research. The scalar checker accepts one supported function per file, up to 80 lines and 4,000 characters. The optional lean-svm and Rattle workflows have their own toolchains.

## Try a one-input regression

[See the failing input, both programs and the replay steps](examples/behavior/README.md).
Two 664-byte Solana programs disagree on one of 10,003 tested cases. The candidate rejects an increment of 1 in the counter example.

[Review the Solana comparison policy](solana/POLICY.md) · [View Actions runs](https://github.com/useMycelium/mycelium-core/actions/workflows/behavior.yml)

## Compare Solana binaries

With Node 24, npm and Bun installed, run the fee demo from the repository root.

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
bun run demo:solana
```

Open the printed HTML report to see a rounding change from 1 cent to 2. The [Solana guide](solana/README.md) covers custom fixtures, compute budgets and replay. Use trusted programs only. LiteSVM checks sampled inputs with signature verification disabled.

## Crust, Rootbit, Rattlec and Rust

Run `node solana/crust.mjs 10000` after installing the Solana dependencies.
[Compare four fee programs](examples/crust/README.md) and reproduce a Crust
rounding regression. The standalone Crust profile checks each rejection code.

[Run Rust shadow replay](solana/SHADOW.md) to check JavaScript and native Rust agreement across all four languages and reproduce two intentional regressions.

## Rust fee example

A 30-basis-point fee on 334 cents rounds down to 1 cent. Moving division ahead of multiplication drops that fee to 0. Both versions return 3 cents on 1,000 cents, so a test with that round number misses the regression.

| Amount in cents | Original · (amount × 3) ÷ 1000 | Changed · (amount ÷ 1000) × 3 |
| ---: | ---: | ---: |
| 333 | 0 | 0 |
| 334 | 1 | 0 |
| 1000 | 3 | 3 |

## Optional scalar checks with Bun

Tested with Bun 1.3.5. The Rust commands have no package dependencies. Run these commands at the repository root.

```sh
bun test
bun run demo
```

The first command runs local unit tests and skips five Lean integration tests. The second prints the Lean theorem generated for the fee comparison. Printing the theorem makes no claim about whether it holds.

## Compare two Rust functions

Install [Elan](https://github.com/leanprover/elan) and run `elan toolchain install leanprover/lean4:v4.14.0`, or point `MYCELIUM_LEAN` at an existing Lean 4.14.0 binary. The included `lean-toolchain` file selects the pinned release when using Elan.

```sh
bun run test:lean
bun src/cli.ts compare examples/before.rs examples/refactor.rs
bun src/cli.ts check examples/identity.rs
```

The next command intentionally returns exit code 1.

```sh
bun src/cli.ts compare examples/before.rs examples/regression.rs
```

```json
{"status":"counterexample","detail":"COUNTEREXAMPLE amount=334 -> result=before=1, after=0"}
```

Use `emit` with the same one or two files to inspect a theorem before running Lean. The tool parses a small Rust subset directly. It does not run rustc. Each file contains one function of at most 80 lines and 4,000 characters. Use unsigned integers of 8, 16, 32 or 64 bits, 64-bit `usize`, or `bool`. The model uses wrapping arithmetic. `usize` and `u64` remain distinct Rust types.

For a comparison, match parameter names, order, types, return type, preconditions and secret declarations. For one function, declare at least one `/// @ensures` clause. Both modes accept `/// @requires` and `/// @secret`.

| Outcome | What it means | Exit |
| --- | --- | ---: |
| `proved-model` | Lean checked the translated theorem. The result includes its axiom dependencies. | 0 |
| `counterexample` | A sampled input violates the translated claim. | 1 |
| `empty-domain` | Lean showed that the preconditions cannot hold together. | 2 |
| `unknown` | The checks lacked enough evidence to accept the claim. | 2 |
| `error` | Parsing, policy, toolchain or artifact checks failed. | 2 |

The proof concerns the generated model. The translation itself is a trust assumption. The checker allows standard Lean foundations and the Lean 4.14 compiler bridge used by `bv_decide`. A source-level secret-flow check cannot establish machine-level timing, cache or speculative-execution properties.

## Reproduce a Rattle fee build

The optional runner uses [RattleSolana/rattlec](https://github.com/RattleSolana/rattlec/tree/109dccc01e11351735b1d96b33fba8f4c6960118). The build fetches the pinned upstream commit and checks its compiler source manifest. This repository contains the adapter and manifest. It does not redistribute the compiler.

With Docker running, build the runner once, then run the fee example without network access.

```sh
docker build -t mycelium-core-rattle ./rattle
docker run --rm -i --network none --read-only --memory 512m --cpus 1 --pids-limit 64 mycelium-core-rattle floor < examples/fee.rt > fee.myc
bun src/cli.ts receipt examples/fee.expected.json examples/fee.rt fee.myc
```

The expected result is `hash-match` for 2,408 bytes with SHA-256 `cc48259911fc9da0678670efc506ca5bbb9327a6fcd89310dc64c669eecee4f5`. The runner checks nine inputs using the compiler's interpreter. The example includes 333, 334 and the largest unsigned 64-bit integer. Try `ceil` instead of `floor` as a negative control. The sample should fail on input 1. The `build` mode skips sample checks.

If you already have the exact source, a downloaded binary and a Mycelium deployment receipt, use them directly.

```sh
bun src/cli.ts receipt mycelium-devnet.json source.rt program.so
```

The receipt command checks the source and artifact hashes against the supplied record, the expected compiler ID and the basic sBPF header. For a runner record it also compares the compiler ID and mode encoded by the runner. A raw binary alone cannot establish the compiler or mode. Supply an independently trusted record. Matching hashes cannot authenticate a receipt, prove program correctness or establish what is currently deployed on-chain.

## Scope

This is a local research preview. Use trusted inputs in an isolated environment. Running Lean locally does not create a sandbox. The CLI needs no wallet, hosted account or API key. It does not deploy programs or submit transactions.

[Mycelium](https://usemycelium.tech) · [Organization](https://github.com/useMycelium)

## Check a pull request

Save this workflow in `.github/workflows/mycelium.yml` in your project. Replace `src/fee.rs` with the path to one supported scalar function in both commits. This example uses the pull request's base and head revisions and reads them from Git. It assumes the watched file has no `@ensures` clauses.

```yaml
name: Check fee behavior
on: pull_request
permissions:
  contents: read
jobs:
  compare:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: useMycelium/mycelium-core@v0.53.0
        with:
          path: src/fee.rs
```

[View the Action definition](./action.yml) and use the repository reference above in your workflow. The Action sets up Bun and Lean 4.14.0 on x64 Linux. It succeeds only for `proved-model`. A difference fails the check and reports an input and both results in the job summary. Missing inputs, mismatched contracts, unsupported syntax, empty domains and inconclusive checks also fail. Require the check in your repository's branch rules if you want it to block merging.

Use one step per watched file. The Action also accepts full commit SHAs as `base` and `head`. The `result` output contains the outcome. For a fixed dependency, replace the release tag with its full commit SHA. Keep this job on an ephemeral GitHub-hosted runner without secrets.

## License

[Apache-2.0](LICENSE). The optional Rattle runner fetches a third-party compiler under its own license.

### Solana behavior

[Compare compiled programs, replay the 48-workload corpus and export an offline dashboard and check four compiled programs on PRs](solana/BEHAVIOR.md).

[Counter runtime evidence](solana/runtime) compares Lean predictions with signed LiteSVM and Agave executions, including overflow and changed guards.
