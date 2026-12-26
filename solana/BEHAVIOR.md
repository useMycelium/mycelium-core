# Behavioral comparison for Solana builds

Use Node 24 and run from the Core checkout. The examples use compiled programs.
No wallet, RPC, funds or remote job is needed. Use trusted binaries or an isolated runner.

```bash
npm ci --prefix solana --ignore-scripts
node solana/behavior-bench.mjs 128
node solana/behavior-bench.mjs 10000 bench-results.json
node solana/behavior.mjs --before examples/behavior/counter.so --after examples/behavior/threshold.so --profile counter-v2 --samples 10000 --budget 5 --out threshold-run
```

The last command should exit 1. Open threshold-run/report.html or inspect report.json and replay.json.
Use a fresh output path. Only sampled matches exit 0. Failure also covers input and runtime errors.
Each input starts with fresh account state, with signature verification off. Fields compared include outcome,
custom error, return data, account bytes, owner, executable flag and lamports. A CU cap applies per
matched success. Rejections are reported separately. State comparisons use LiteSVM post-accounts.
A sampled match establishes neither general equivalence nor on-chain safety. Both builds may share a bug.

## Profiles

* counter-v2 uses an eight-byte zero state and a separate reviewer, both signers. Amount is a little-endian
  u64 followed by version 2. The 10,000 positive amounts include 1 and the u64 maximum.
  Three additional tests expect error 13 for zero and version 3 and error 8 for a short instruction.
* calc uses the SolanaBench four-u64 layout, one signer and the published input sequence for seed 20261221.
  Eight domain checks expect the baseline error code. Use --code 13 for the included Rootbit fee build
  and --code 2 for Rattlec and Rust. The two languages can agree on payouts and differ on rejections.
  Only use these presets for programs matching their account and instruction formats.
* To test arbitrary layouts, use Core's compare-so command with explicit JSON fixtures.
  The reducer tries smaller domain values for up to 80 extra comparisons and retains the same outcome,
  error codes and changed fields. It leaves rejection guards intact. No global minimum is claimed.

## Reproduce the broader benchmark

```bash
python3 solana/replay-corpus.py "$HOME/Mycelium-SolanaBench/benchmarks/solana" replay.csv
```

Supply a restored LLVM kit from useMycelium/mycelium-benchmarks at d02fb48c52324bcb1117da4df01ad3aaf433ea6c.
For a clean checkout, follow that release's asset instructions and run python3 verify.py --restore there first.
The driver checks the runner and build manifest, then checks all source and ELF digests.
It selects one operation per Node process, with up to two parallel processes. Use --workers 1 on small machines.
The 48 operations each check 10,000 accepted inputs and 14 guard cases per implementation.
The published runner checks rejection versus acceptance without requiring identical rejection codes.
The complete CSV must match the published LLVM digest. This is a different test from the nine labeled pairs.

## Fixtures and policy

Counter sources and binaries use Rootbit 4.0.0 bb2e5df926331fbe92cfceb0b6a5cce1630a37fd.
The compiler invocation is bytes(compiler.compile_program(ir.encode(source))[0]) from rb.
The four fee binaries are byte copies from the LLVM release above, under fee_floor and fee_ceil in out.
The suffixes root, rt and rs refer to Rootbit 8092811, Rattlec 109dccc and experimental LLVM Rust.
The tests compare the supplied binaries. Source-to-binary provenance requires separate review.

On installation the new CI gate warns that no base policy exists. After merge it reads the PR's
examples/behavior/counter.so as a Git blob and applies the base checkout's simulator and policy.
The summary lists hashes and the first witness. This gate covers this single tracked sample only.
Changing the source alone fails. Run the workflow manually to compare a revision to itself.
