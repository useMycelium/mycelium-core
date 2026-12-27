# Crust fee replay

Run from the repository root with Node 24. Use the existing pinned Solana packages.

```bash
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
node solana/crust.mjs 10000
```

The demo compares each language's floor fee with a pinned Crust build on the same positive inputs. It checks rejection semantics separately. At 334 cents and 30 basis points the floor program writes 1 cent. The ceiling program writes 2 cents. The 10,000 valid cases contain 9,981 rounding differences. The expected difference is a successful demonstration, whereas comparing the same two files with the CLI below exits 1.

## Build and check your own programs

Use Python 3.10 or newer. The optional compiler helper downloads the [Crust source archive at f9087a7](https://github.com/Solizardking/Crust/tree/f9087a724fdcc89e3e0cd7ee014b336be28b769a), verifies its pinned SHA-256 and loads the Python compiler modules. It requires trusted sources and performs compilation only. Use --archive FILE for an offline tar.gz. Rebuild both examples and compare with the committed test fixtures.

```bash
python3 -I solana/crust_build.py --verify --out reports/crust-build examples/crust/*.crust
node solana/behavior.mjs --profile crust-calc --samples 10000 --budget 5 \
  --before reports/crust-build/fee_floor.so --after reports/crust-build/fee_ceil.so \
  --out reports/crust-diff
```

Use new output directories. Inspect report.html, report.json and replay.json. For a new pair of trusted standalone programs, omit --verify and supply the two source paths with distinct filenames. This profile assumes one writable program-owned signer with 8 data bytes and four little-endian u64 arguments. It expects the seven requirements in exactly the order shown in fee_floor.crust. The eight guards expect 6000, 6002, 6004, 6001, 6003, 6005, 6006 and 6001. A single --code would hide differences between checks and is rejected. Use explicit compare-so fixtures for other layouts or error conventions.

## Scope

The test uses LiteSVM with signature checks off. It does not run Z3 or Lean, prove equivalence or verify a deployed program. The Core demo uses its original Rust test binary. The separate four-language benchmarks use the Anza release binary, which has a different CU cost.

The new profile is available in the CLI and policy parser. The existing Core test job runs the Crust regression. The default live policy and its four tracked ELF paths have not changed. The base policy flags new unregistered binaries for review. Do not add a new ELF to a monitored PR expecting it to approve itself. Separately review onboarding, refresh the hosted engine pins and test a private preview before changing production coverage. Keep the stored test fixtures separate from monitored binaries.
