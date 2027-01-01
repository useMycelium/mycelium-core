# Compare build performance

Use Node 24 from the repository root. Start with the fixed fee-floor builds (Rust, Rootbit, Rattle, Crust and a Mycelium specialization of the same Rust binary).

    npm ci --prefix solana --ignore-scripts --no-audit --no-fund
    node solana/optimize/perf/run.mjs languages ./fee-floor

For Rust, [set up the pinned compiler](../source/README.md) and export MYCELIUM_PLATFORM_TOOLS. The demo compiles a tiered fee program and checks the Rust baseline against an independent integer calculation. To try your own trusted program, supply its directory or Cargo.toml and a [fixture](../local/README.md). Use one cdylib with a lockfile and cached dependencies. Cargo build scripts, macros and local configuration can run code with your permissions. Never run untrusted PRs through this command.

    node solana/optimize/perf/run.mjs demo ./tiered
    node solana/optimize/perf/run.mjs optimize ./my-review 11 /path/to/program /path/to/cases.json

Choose a fresh output directory each time. Supply at least one success and one expected custom error. All cases share the same initial accounts and run independently. The source experiment adds thin LTO at level 3, fat LTO at level 2 and fat LTO at level s to the usual six profiles. Duplicate binaries share results.

Open performance.html. Each candidate is compared to the Rust baseline. A mismatch in observed behavior (including error codes, return data or successful account state) or any individual CU increase excludes it from every goal.

- Compute minimizes mean success CU. Ties with Rust keep the original. Candidate ties favor lower peak success CU, fewer bytes, then digest.
- Size minimizes binary bytes. A profile name like speed or size describes a setting, not its rank.
- Speed screens successful simulated calls by p95 and reports rejection latency separately. With at least 200 distinct successful instruction payloads and nine rounds, require at least 5% lower median round p95, no higher median round p50 and a lower p95 in at least 80% of rounds. Take the lowest qualifying p95 or keep Rust. This heuristic does not establish significance. Repeat on a quiet machine.

LiteSVM runs with signature checks disabled. A full warm-up pass precedes 11 measured rounds by default (1–31 allowed). Seeded shuffles vary case order, rotating build order per case. Each path repeats to a minimum of 64 calls per round for timing only. The timer covers simulateTransaction, including JS/native overhead. It excludes transaction construction, compilation, decoding, fingerprint checks and network activity. The report uses the median across rounds of nearest-rank percentiles. Shared CI machines can be noisy. No CI threshold depends on timing.

The output includes performance.json, raw samples.csv (one-based round, zero-based case index in cases.json, build index in rows, order within the case, and nanoseconds) and review.md. The Rust profile run also emits builds and a Studio v0.47 studio.json for the **compute** choice. Speed and size are local recommendations. Review settings manually and re-run your own tests. There is no automatic source edit, PR comment, wallet action or deployment. Keep reports private if they contain sensitive inputs or environment details.

The optional GitHub Actions summary covers the bundled tiered example only. A successful run neither proves equivalence on unseen inputs nor predicts mainnet confirmation time or transaction fees.
