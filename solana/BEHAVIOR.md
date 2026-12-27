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
* crust-calc covers the [standalone Crust fixture](../examples/crust/README.md)
  with its own per-guard custom errors. Omit --code. Use matching Crust builds on both sides.
  The profile can also be selected in the comparison policy for eligible binaries already in the base tree.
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

## Offline dashboards

Providing a JSON output path to behavior-bench.mjs also writes a sibling HTML file.
To open a previous run without replaying it, use Node 24 from the Core directory.

```bash
node solana/behavior-report.mjs bench-results.json results.html
open results.html
```

Choose an unused HTML filename. The dashboard reads only the supplied report and needs no
network access. Save PNG exports a 1600 × 900 summary. Expand a row for the detail report and,
where available, a one-case fixture. A dash in the cap column means no cap was configured.
Structural checks and the input digest help identify a report. They do not authenticate its origin.

## Pull request policy

The first PR installs the policy. Its comparison step shows a warning and skips the comparison
because main has no policy yet. The Core tests still exercise the gate with synthetic Git commits.
After merge, run Solana behavior manually on main for a self-comparison. Subsequent pull requests
compare base and head Git blobs for every program listed in the **base** revision of
behavior-policy.json. Each comparison has its own cap on CU increases for matched calls.
The included checks cover the counter and three floor-fee binaries. All four run on each PR.
A changed .so or .elf path outside this policy requires review and fails the job.
For example, to see a failure after installation, replace counter.so with threshold.so in an
isolated test branch. The counter should fail at amount 1. Leave main unchanged.

To use another program, add a unique id, binary path, budget percentage, and profile to the policy.
Use counter-v2 or calc with the matching input layout above. For other layouts, set profile to
custom and point fixture at a committed compare-so JSON fixture. Paths are repository relative.
For example, an entry for an existing tracked binary could look like this.

```json
{"id":"payments","binary":"build/payments.so","profile":"custom","fixture":"cases/payments.json","sources":["src/payments.rs"],"budget":5}
```

Register paths against an existing baseline before changing the binary. If a listed source changes
without a changed binary, the check reports source-only. A trusted build process must produce
and track the binary. This policy does not compile PR code or prove source provenance.
Policy changes apply after merge. Review workflow changes separately and protect the workflow and
policy paths in repository settings. GitHub uploads summaries, reports and failing fixtures for 14 days.
For a local run, check out the trusted base in a clean checkout, fetch both commits, install the
pinned simulator dependencies and run the following with full commit IDs and a new output directory.

```bash
node solana/behavior-ci.mjs "$BASE" "$HEAD_COMMIT" reports-new
```
