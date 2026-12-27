# One input changed the outcome

Two 664-byte Rootbit programs take the same instruction and account layout. A one-character edit raises the minimum accepted increment from 1 to 2.

```diff
- require amount > 0
+ require amount > 1
```

| Input | [Original](../../solana/testdata/v1/counter.root) | [Candidate](../../solana/testdata/v1/threshold.root) |
| --- | --- | --- |
| Amount 1, version 2 | Accepted · 50 CU | Rejected · code 13 · 45 CU |

The candidate stops early. Both versions average **50 CU** across the 9,999 matched successes.

The example and benchmark read [pinned v1 inputs](../../solana/testdata/v1). The replay decodes each base64 binary after checking the file hash. The PR gate reads the actual monitored binaries from the base and candidate commits.

## Replay it locally

From the repository root, use Node 24 and npm. The first command installs pinned dependencies. The remaining commands run offline without a wallet, RPC or private keys.

```bash
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
node solana/public-example.mjs
node solana/public-example.mjs --full
```

The first replay uses the [single input](../../solana/testdata/v1/amount-1.json). The full run tests 10,000 positive amounts and three rejection guards. It checks that exactly one case differs, three guards reject as expected, and the failing case matches the saved input. The example succeeds when it reproduces the expected difference. A real comparison of this change would fail the [PR check](../../solana/POLICY.md).

[Original binary](../../solana/testdata/v1/counter.so.b64) · [Candidate binary](../../solana/testdata/v1/threshold.so.b64) · [Replay code and expected hashes](../../solana/public-example.mjs) · [GitHub Actions runs](https://github.com/useMycelium/mycelium-core/actions/workflows/behavior.yml)

## How it fits into BehaviorBench

![BehaviorBench chart of differing cases and fee calculation costs](behavior.svg)

Nine controlled build pairs, 90,047 paired cases. In the fee comparison, Rootbit and Rust agree on the 10,000 successful calls and differ on eight rejection codes. The right-hand bars show the mean compute units on the same 10,000 successful fee inputs for each build. The cap test compares Rust to Rattlec on those inputs.

To rebuild the full chart, run `node solana/behavior-bench.mjs 10000 benchmark.json` with unused output filenames. Open `benchmark.html` to inspect each result or export a PNG.

These are independent LiteSVM simulations with signature verification disabled. They cover sampled behavior of the supplied binaries. A match does not prove equivalence, signature validity or source-to-binary provenance.
