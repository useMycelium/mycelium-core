# Compare two Solana programs

Use two compiled sBPF files and one fixture to see which inputs change account state, return values, or transaction outcomes. The file extension can be `.so` or `.elf`. The CLI runs a local simulation with LiteSVM 1.6.4. It needs no wallet, RPC, or Lean installation.

## Try the fee example

From the Core repository root with Node 24, npm and Bun 1.3.5 installed, run

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
bun run test:solana
bun run demo:solana
bun run demo:10k
```

Both demos create a new local directory under `reports/`. Each prints the path to a self-contained HTML report. The demos expect the rounding regression and check that its first failure reproduces.

The example programs in [programs.json](../examples/solana/programs.json) come from the [SolanaBench v0.1.0 experimental LLVM profile](https://github.com/useMycelium/mycelium-benchmarks/blob/v0.1.0/results/v0.1.0/llvm-10000/build.json). Each binary has a SHA-256 checksum. The baseline is Rattlec fee_floor. The two candidates are Rust fee_floor and Rust fee_ceil. These results apply to those three artifacts. Anza Rust is a separate profile.

| Candidate | Same result on 10,000 inputs | Different | Mean CU on matching successes |
| --- | ---: | ---: | ---: |
| Rust floor | 10,000 | 0 | 62 → 46 |
| Rust ceiling | 19 | 9,981 | 62 → 47 |

On 334 cents at 30 basis points, rounding down charges 1 cent and rounding up charges 2. Both rules charge 3 cents on 1,000 cents. The small example also checks a zero amount that should return custom error 2. The large example uses ten fixed vectors followed by seeded vectors from SolanaBench (seed 20261221), checks the input digest and compares each change verdict with the remainder rule. Rates vary across the large sample.

## Compare your own builds

Use only trusted local programs. The Node subprocess includes native code and provides no security boundary for arbitrary uploads. Never put private keys in a fixture.

```sh
bun src/cli.ts compare-so before.so after.so \
  --fixtures cases.json --out reports/my-change --max-cu-increase 5
```

Choose a new output directory for each run. The optional budget allows a percentage increase per matching success. An increase strictly above the limit fails the check. Use 0 to flag any increase. Differences take precedence over inconclusive cases, which take precedence over the budget.

| Exit | Meaning |
| --- | --- |
| 0 | All observations meet expectations, at least one successful pair matches, and any budget holds. |
| 1 | A behavior difference or budget violation was observed. |
| 2 | Invalid input, worker failure, or inconclusive comparison. Two identical unexpected failures and a suite made only of rejections cannot pass. |

Open `report.html` for a summary. Inspect `report.json` for artifact hashes, runtime, costs and verdicts for every case, plus details for up to 20 exceptions. The original input is saved as `fixtures.json`. Treat all reports as sensitive if the fixtures contain private data. When there is a failing case, retry the same binaries with the generated fixture and the original budget.

```sh
bun src/cli.ts compare-so before.so after.so \
  --fixtures reports/my-change/replay.json --out reports/replay --max-cu-increase 5
```

## Fixture format

Start with [fees.json](../examples/solana/fees.json). Replace its program ID, ordered accounts and instruction data to match your program. The example encodes four unsigned 64-bit words and writes to an eight-byte account. Other programs may need an instruction discriminator and a different account layout.

- `programId` is the address used for both versions. `accounts` contains up to 24 unique accounts in instruction order. The payer and program are reserved.
- Supply `address`, `owner` (a public key or `"program"`), boolean `signer` and `writable`, positive decimal string `lamports` and hex `dataHex` up to 64 KiB. To reference an existing read-only VM account use only `address` and `"builtin": true`.
- Give each of 1–10,000 cases a unique `name` and either `dataHex` without a 0x prefix or `u64le`, an array of decimal strings. Set `expect` to `"success"` (default) or a numeric custom error code. Each serialized transaction must fit 1,232 bytes. Each input file is limited to 4 MiB.

## Interpretation

Two separate VMs simulate the same single-instruction legacy transaction from the same fixture state. Each case starts independently. Signer flags are modeled with signature verification disabled. No transaction is broadcast. The CLI compares success, rejection codes, nonempty return data and the accounts returned by the simulator, including presence, owner, lamports, executable flag and bytes. An eight-byte data change also shows its unsigned little-endian value. Logs, inner call traces, timing, signature validity, multi-transaction histories and live cluster behavior are outside this check.

CU summaries use the paired successful matches only. The JSON reports expected rejections separately. A sampled match applies only to the supplied inputs. Both implementations could share a bug. The separate Lean workflow covers scalar Rust models.
