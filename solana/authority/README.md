# AuthorityBench

Can an update remove a voter but accidentally leave their spending permission in place? This controlled example tests one transition. A, B and C start with a 2-of-3 voting rule. A or C can record a spending claim. Rotation replaces A with D in both roles. A claim increments a counter. It moves no funds.

| Program | Voters after | Claim permission after | Vote changes vs intended | Claim changes vs intended |
| --- | --- | --- | ---: | ---: |
| rotated | 2 of B C D | C or D | 0/16 | 0/16 |
| stale | 2 of B C D | A or C | 0/16 | 4/16 |
| lowered | 1 of B C D | C or D | 6/16 | 0/16 |

Both regressions are intentional. A stale spending list allows A alone and A+B, while denying D alone and B+D. C still works. The lower threshold allows exactly one of B, C and D to approve, whether or not A also signs.

## Running from Core

Use Node 24, Python 3.10 or newer, Git and Lean 4.14.0.

```bash
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
python3 -I solana/authority/verify.py
```

Use --rounds 40 to repeat the 270 cases for timing. Specify --compiler /path/to/rootbit-tools to reuse a checkout, otherwise the verifier fetches the pinned revision. It checks the modules against Core's vault compiler hashes before importing them. The reference source is compiled unchanged and with two single-assignment mutations. All three ELF digests must match reference.json.

For an optional billable CPU run, use an authenticated Modal Python environment and add --modal. Only replay runs remotely. It uses the pinned package lock, replay script, three compiled fixtures and Lean predictions. The comparison checks every outcome, error index and code, CU, fees and policy state suffix. Timings may differ. All keys are ephemeral and generated independently. No production keys or RPC are used.

## Coverage

Each round runs three programs, with 90 signed local transactions per program. Every transaction has an independent fee payer. The bits of the signer mask from low to high represent A, B, C and D. Mask zero still has the fee payer signature.

- 80 transactions per program cover 16 subsets times five operations. Vote and claim before rotation, authorize rotation, then vote and claim on a snapshot produced by a successful rotation. Each test starts from its designated state. The harness checks both Lean's table and an independent JS membership calculation.
- Six guards check duplicate account, non-member substitution, read-only state, foreign ownership, unknown operation and repeated rotation.
- Four atomic pairs exercise rotate then approve with B+C, rotate twice with B+C, rotate then approve with A+B and rotate then claim with A+B. Each pair shares one transaction and signer set. A rollback needs a successful first invocation, the expected second-instruction error and unchanged policy data. Account owner, executable bit and lamports are checked separately. Transaction fees are charged to the payer.
- A separate nonce makes each transaction message unique. Repeated rounds measure the same logical cases. The model covers only four predeclared keys, preinitialized state and one replacement. It does not model arbitrary multisig proposals, key recovery, real token transfers, or a deployed Squads program.

## Evidence

Each invocation creates a new reports/authority-* directory. receipt.json binds the sources and output files by SHA-256. lean.log includes all 12 axiom reports and the prediction table. The proofs cover the abstract policy and its modeled atomic semantics. The replay separately tests the compiled examples in LiteSVM. No theorem links ELF execution to Lean, and no mainnet security claim follows.

report.json contains all signed replay observations. A null error means success. Each rejection records the zero-based instruction index and custom error. The first 128 account bytes are fresh key slots, compared locally but omitted from state hex for repeatability. Remaining bytes are voter switch, spender switch, threshold and three little-endian u64 counters for approvals, claims and an unchanged audit marker.

sendUs measures the synchronous LiteSVM sendTransaction call including signature verification and excluding signing, compilation, RPC and finality. Percentiles use nearest rank across both accepted and rejected calls without discarding warmups. elapsedMs also includes VM setup, message preparation, signing and assertions. CU averages separate successes and rejections. Different outcomes imply different work, so avoid ranking these variants by speed.
