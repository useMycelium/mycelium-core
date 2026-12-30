# Signed Rust optimization study

The inputs in baselines.json are the Rust Anza platform-tools v1.57 builds from Mycelium Replay v0.33 for sbpfv3-solana-solana. Their [benchmark sources](https://github.com/useMycelium/mycelium-benchmarks/tree/5492a4824b1701eac63b6e33ed5935806ffade0b/benchmarks/solana/out) and ELFs are identified by SHA-256. The runner reuses the v0.33 arithmetic oracles, input generator, six account and instruction checks, and eight numeric guard checks.

From the repository root with Node 24, run

    npm ci --prefix solana --ignore-scripts --no-audit --no-fund
    node --test solana/optimize/batch/batch.test.mjs
    node solana/optimize/batch/check.mjs

Give the runner a fresh output directory to keep selected binaries. An optional list narrows the replay.

    node solana/optimize/batch/run.mjs ./selected-builds
    node solana/optimize/batch/run.mjs ./one-workload share_floor

All keys are generated in memory. No RPC, on-chain transactions or wallet access are involved. Use the binaries for local replay only.

## Two candidates

The cold pass moves two error assignments to failure exits. The bounded pass also replaces biased range comparisons with direct checks for 1 through 10,000 and tracks bounds through straight-line arithmetic. It removes a mask or paired truncation shifts only where bounds permit. Unknown operations and control flow stop the range analysis. Both passes reject unknown input hashes.

Each workload has three builds, 1,000 successful inputs and 14 invalid inputs per build. The same signed messages are replayed in isolated LiteSVM instances. Transaction history is disabled and the test account is reset before every execution. We check outputs and metadata of the test account, return data, rejected state and exact custom errors. An unexpected baseline stops the study. A candidate with any mismatch or higher individual CU reading is ineligible. A candidate must strictly improve total success CU. Ties between candidates prefer lower peak success CU, then smaller binaries.

## Results

48 × 3 × 1,014 gives 146,016 simulated executions and 97,344 candidate comparisons. Across 48,000 successes, the selected builds used 1,873,207 CU. The originals used 2,125,207 CU. That saves 252,000 CU or 11.86% on this input mix. The archived v0.33 Rust success and rejection totals matched for all 48 workloads.

The Anza fee_floor baseline uses 44 CU. The separate v0.39 study uses another Rust build at 46 CU. The results are sampled evidence with no guarantee of equivalence on other inputs or a reduction in transaction fees.
