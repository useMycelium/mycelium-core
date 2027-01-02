# Two Solana replay studies

These are independent local LiteSVM 1.6.4 studies. Both use deterministic public test identities and synthetic accounts. Never fund these addresses. Neither study contacts a Solana RPC. A sample match cannot prove equivalence. No live deployment or security assessment is implied.

## Reproduce

Run from the Core root with Node 24, npm and Python 3.10 or later. The timelock build also requires curl, tar and bzip2 to download and extract Anza platform-tools. Pick a new output directory each time.

```sh
npm ci --prefix solana --ignore-scripts --no-audit --no-fund
node --test solana/studies/studies.test.mjs
OUT=$(mktemp -d)
node solana/studies/token/study.mjs "$OUT/token"
python3 -I solana/studies/timelock/run.py "$OUT/timelock"
python3 -I solana/studies/report.py "$OUT" token timelock
echo "$OUT/index.html"
```

For a single study omit the other run and its name in the last Python command. Each CLI checks its own reference. References are measured on Linux x86_64. Investigate local differences before sharing. Report files are independent of Studio's single-workload import format.

## Should two payouts use a batch?

Two direct transfers in one transaction used **152 CU** per success. A p-token batch wrapping those transfers used **359 CU**. When the second payment overdrew by one unit, rollback cost **257 vs 453 CU**. Batching increased cost on all 200 comparisons. The custom error stayed at 1, but the top-level failure index changed from 1 to 0 as the transaction now holds one instruction. Keep separate instructions for this workload. [Batching via CPI](https://solana.com/upgrades/p-token) is a different experiment.

A sends to B (same owner) and C (another owner). Each arm starts from identical account state with fresh fee balances. Each new message is signed with local test keys. All comparisons check three token accounts, the mint, both signers, empty return data, fee effects, error codes and instruction indices against an explicit model. The [LiteSVM fixtures](https://github.com/LiteSVM/litesvm/blob/0aea58d7fc714d051f131ea20ebef63783a7a107/crates/litesvm/src/programs/mod.rs) are identified by SHA-256. The historical control runs the same signed transaction at each step on classic SPL Token and p-token for 100 sequences of 15 steps. Both use one common loader and runtime configuration after extraction. State carries forward through approvals, transfers, failures, minting and burning. The [upstream project](https://github.com/solana-program/token) implemented p-token. Historical savings belong to that work.

Outputs include rows.json, top-level.csv and summary.json. No conclusions about logs, CPI, Token-2022, live program bytes or mainnet fees.

## Pinocchio timelock

[Solana Foundation example](https://github.com/solana-foundation/program-examples/tree/dbda10716155e8a00ca2023d8660c32035bf17c4/security/timelock/pinocchio) (MIT). The script retrieves only a pinned archive, checks selected file hashes and keeps the upstream license with the isolated build. The program files are unchanged. The workspace is reduced to one member with the upstream resolver, release settings, overflow checks and shared dependencies. Cargo.lock.pin is the pruned lock with upstream package versions and checksums. Compiler tools v1.57 are used for comparison with Core. Upstream metadata names v1.58. The compiler helper optionally remaps local Cargo paths so they do not become machine-specific strings in the ELF. Compiling Rust dependencies can execute build scripts. Use trusted code and a local development environment.

The study tests proposing a withdrawal, not executing one. Ten profiles target sBPF v3. Each uses the same 1,000 positive amounts including 1 and u64::MAX plus one zero amount (error 4). Core simulations use a fixed fixture and disable signature checks. Each success must return no data and match expected vault, proposal and admin post-state, including all 83 proposal bytes and the admin's prefunding shortfall. The proposal starts empty, System-owned and funded at the zero-length rent minimum. A separate signed check verifies both disallowed destinations, vault and proposal (error 5), including rollback and fees. These duplicate addresses cannot be represented in the regular fixture. The built-in malformed-length diagnostic is excluded.

Any wrong outcome stops the study. A single higher case cost disqualifies a build. Lowest mean success CU wins, then smaller binary size. The default Rust build used 7,769 CU. The chosen fat2 build used 7,759 CU (0.13% lower) with no increase on tested cases. Its settings are opt-level 2, one codegen unit and fat LTO. The compact fatZ build was smallest but cost more in every case. See summary.json, compiler.json, cases.json and each profile's JSON and .so. Do not deploy study binaries.
