# Mycelium Core · Lean-SVM counter preview

This isolated Lake package uses Lean 4.36.0. Core's root toolchain stays at 4.14.0. The input fixtures are from useMycelium/mycelium-core at 4802c75a52e20a66f8fcc0e01007ed806cdff1f1. The root project requires no new runtime dependency for its existing checks.

## Run from Core

```sh
python3 -I lean-svm/verify.py check
python3 -I lean-svm/verify.py model
python3 -I lean-svm/verify.py effects
```

The model requires Lean 4.36.0. Use Elan to select it by directory. The first effects run needs curl and internet access for the Lean-SVM source. The verifier checks a content digest covering upstream source, license and build inputs, then builds the required modules under .deps/ and .lake/. Preserve the cache for later runs. If the digest changes, stop and inspect the dependency. Use a clean environment for untrusted inputs.

For the independent LiteSVM fixture run, install Node 24 and execute from Core.

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
python3 -I lean-svm/verify.py replay
python3 -I lean-svm/verify.py all
```

| Mode | Evidence required to succeed |
|---|---|
| check | Root Lean pin and five pinned fixture hashes |
| model | Four checked theorems on decoded unsigned inputs |
| effects | Thirteen total checked theorems through Lean-SVM Query, Scalar and Writes |
| replay | The Core example reproduces the controlled difference and expected counts |
| all | The standard 13-theorem effects tier plus the independent replay |
| handler | Optional extended build of Mycelium.Counter with five extra theorem checks, no replay |

The optional handler has a larger dependency graph and an independent result. It is outside the default build. Inspect the emitted axiom reports. Each run writes its own out/<mode>-*/result.json after all requested steps pass. A receipt is local evidence, unsigned and only meaningful with the matching source.

## Read the propositions

The state is a UInt64. The nine-byte instruction consists of a little-endian UInt64 amount followed by version 2. The old rule requires a positive amount. The new rule requires an amount greater than 1. Both compute a wrapping UInt64 sum. The changed decision occurs exactly at amount 1 and version 2.

- Model.lean defines permit, outcome and postValue. The rejection branch in postValue preserves the reference state by construction.
- Query.lean uses Lean-SVM read descriptors and scalar computation. inputBounded assumes the instruction has at least nine bytes and a valid eight-byte range in account zero. decoding and decodedDifference require exactly nine instruction bytes.
- Effects.lean defines authorization and a proposed write list. It requires two distinct signers, writable program-owned state of exactly eight bytes, and the exact instruction length. The two named slots are indexed by Fin 2. Signer flags are supplied by the caller. Missing signers and modeled rejection yield no planned write. A successful authorized call produces one word at offset zero on slot zero. planDifference assumes authorization. It covers the planned writes only.
- Counter.lean uses the upstream Handler form. Its additional checks concern Safe, Bounded, compute and the declared word write. These statements do not certify an executable or connect arbitrary program traces to plan.

The example compares two pinned Rootbit binaries in LiteSVM with signature checks disabled. Tests include 10,000 successful-baseline amounts from a zero state and three expected guard rejections. Do not infer the behavior of overflow cases in those binaries from the Lean model. Source-to-binary correspondence, runtime account selection, signer authentication, actual ledger commits, fees, timing and side channels are outside the proof. Neither binary has a CertifiedElf theorem here.

Upstream is https://github.com/aeyakovenko/lean-svm/tree/f2dc7945dbd2af8a30c18a4a1fa6e33911d49995. Review the pinned AUDIT.md and LICENSE inside the dependency. Upstream marks this technology as research software.
