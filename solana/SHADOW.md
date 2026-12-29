# Rust shadow replay

Run the current JavaScript comparator and a native Rust implementation against the same pair of Solana binaries. The existing JavaScript policy still decides pull requests. This diagnostic asks whether both implementations observed the same thing on each input.

## Reproduce the demo

Use Node 24, npm, Git and Rust with rustup. From the repository root on macOS or Linux, run

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
rustup toolchain install 1.101.0 --profile minimal
cargo +1.101.0 build --locked --release --manifest-path solana/native/Cargo.toml --target-dir solana/native/target -j 2
node --test solana/shadow-checks.mjs
mkdir -p reports
node solana/shadow.mjs demo --samples 10000 --out reports/demo.json
```

Use a fresh file for each run. A short smoke run can use 32 samples. The full demo has 60,043 paired cases across six comparisons, including expected rejections. Each engine simulates both programs for each case.

| Comparison | Cases | Expected behavior differences |
| --- | ---: | ---: |
| Counter → threshold | 10,003 | 1 |
| Rootbit fee → same | 10,008 | 0 |
| Rattlec fee → same | 10,008 | 0 |
| Rust fee → same | 10,008 | 0 |
| Crust fee → same | 10,008 | 0 |
| Crust floor → ceiling | 10,008 | 9,981 |

The [counter example](../examples/behavior/README.md) changes amount 1 from success to custom error 13. See [PR #5](https://github.com/useMycelium/mycelium-core/pull/5). The Crust change raises the fee on 334 cents at 30 basis points from 1 cent to 2. Both differences should be visible even when parity passes.

## Use a pair or two Git commits

```sh
node solana/shadow.mjs pair examples/behavior/counter.so examples/behavior/threshold.so examples/behavior/amount-1.json --budget 5
node solana/shadow.mjs revisions "$(git rev-parse HEAD)" "$(git rev-parse HEAD)" --out reports/self.json
```

The pair command reads the existing [fixture format](README.md). A budget of 5 allows a 5% CU increase per matched successful case. Revision mode uses full commit IDs from the local Git repository, the base policy and base fixtures. It reads only the selected candidate binary blobs as data. When the base includes the Crust fee fixture and the policy does not already select it, a fifth shadow-only comparison uses a 5% budget. On v0.15 this gives 50,035 cases. The historical PR #5 base has four programs and 40,027 cases.

## Read the report

- Exit 0 means the engines agreed and any demo assertions passed. Always read each program's behavior field separately. A matching pair of reviewers can both flag the same regression.
- Exit 2 means disagreement, incomplete execution, input error or failed demo assertion. Missing binaries, failed simulation outside supported custom rejections and missing rows cannot earn parity. Treat any nonzero exit as a failed diagnostic.
- Each side uses separate VM instances for the old and new programs. Both runners use LiteSVM, the same normalized fixture inputs and disabled signature verification. They check each case from its starting state. There is no RPC, wallet or network transaction.
- Case digests bind position, input bytes, expectation, outcomes, custom errors, CU, classification and budget flag. Successful outcomes include return data and post-account addresses, owners, balances, executable flags and data digests. The report includes the first behavior issue and, on a row mismatch, the first differing index and replay fixture. Reports can contain fixture data. Review before sharing.
- The timers have different boundaries. JavaScript includes fixture parsing inside compare. Native time starts after request decoding and includes VM setup. Wall time includes process coordination. Both engines compete for CPU. Use [EngineBench](https://github.com/useMycelium/mycelium-benchmarks/releases/tag/v0.15.0) for performance comparisons.

## Rollout

The diagnostic workflow uses the base checkout on pull requests. The first installation records that the base has no runner. After merging, run Replay engine parity manually on main to exercise both self-comparison and the regression demo. Inspect the JSON artifact. Keep the existing policy check enabled. This diagnostic does not check source provenance, policy weakening, or every possible input. Engine agreement is sampled evidence and shares simulator and fixture-parser limitations.

Run reviewed fixtures locally. Isolate untrusted inputs in a disposable runner without secrets. The optional Modal CPU job runs only the six packaged comparisons and can use credits. From the solana directory with the Modal SDK activated, run

```sh
python3 -m modal run modal_shadow.py --samples 10000
```

It copies selected files during image construction, disables network during replay and writes the returned report below reports on your computer. No webhook or deployed application is changed.
