# Rust fee specialization

This is a reproducible experiment for the exact `examples/behavior/floor-rs.so` in Core commit `a6bd8203a9611f78e2d32f943802e4181708e5f0`. The benchmark keeps the original Rust, Rootbit, Rattle and Crust binaries unchanged. It creates a fifth build in memory by specializing one Rust sBPF ELF. It never installs it on a chain. Other inputs are refused.

From the repository root with Node 24 and npm installed, run

    npm ci --prefix solana --ignore-scripts --no-audit --no-fund
    node --test solana/optimize/fee.test.mjs
    node solana/optimize/study.mjs fee-study.json

Use a fresh path for each report. Omit the output argument to print only the summary.

## Why this can save compute

For the pinned ABI, the first nine branches validate the single account, signer and write flags, lengths and owner. We retain the checks and redirect all nine failures to the same error 1. We check v first, then x, y and z. Out-of-range values return error 2. The valid domain is 1 through 10,000 for x, y and z and 0 through 10,000 for v. On that domain, x times y fits in 32 bits. Dropping the two truncation shifts preserves the product. We divide by 10,000 after multiplying and store the result at the same offset. Moving error assignments onto failure paths avoids paying for them on successful inputs.

## Scope and evidence

The main suite uses 10,000 valid inputs and eight invalid inputs for each of the four comparisons with Rust. The specialized build also runs a Cartesian grid of 4,096 input combinations, seven account variations and five invalid instruction lengths. These counts include cases repeated across suites. LiteSVM runs with signature verification off. The result is sampled evidence, with no claim of equivalence for every execution environment.

The comparator checks accounts and return data on success and exact program error codes on rejection. Each successful result must also equal an independent BigInt fee calculation. Candidate acceptance requires a lower mean on successful cases, no individual CU increase, no changed outcome and no missing suite. Fees, latency and compute usage are separate quantities. This study is independent of the PR policy.
