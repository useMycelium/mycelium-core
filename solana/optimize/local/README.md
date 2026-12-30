# Compare your own sBPF builds

Use your Rust build as a baseline with one to eight distinct compiled candidates. The command accepts builds for the same instruction and account layout, regardless of source language. Use only programs you trust. LiteSVM runs native code on the local machine and this utility adds no process sandbox. No wallet or RPC access is needed. Package installation needs npm access.

From the Core repository root, use Node 24 and run

    npm ci --prefix solana --ignore-scripts --no-audit --no-fund
    node --test solana/optimize/local/local.test.mjs
    node solana/optimize/local/demo.mjs ./amm-demo
    node solana/optimize/local/select.mjs ./review ./amm-demo/rust.so ./amm-demo/cases.json ./amm-demo/cold.so ./amm-demo/wrong-formula.so ./amm-demo/bounded.so

Replace the example paths with your own. Supply a fresh output directory. If you omit all candidates, automatic rewrites are supported only for an exact match to one of the 48 v0.40 Rust binaries. Unknown builds require precompiled candidates.

## Fixtures

See the generated amm-demo/cases.json and [Core comparison format](../../BEHAVIOR.md). Provide programId, accounts and 2 to 10,000 independent cases. Include at least one success and at least one expected custom error. Set expect to "success" or an integer custom code. Encode each instruction as dataHex or an array of decimal u64le strings, using your program's actual ABI. Include boundary and rejection cases. Never include keys or sensitive production data.

## Decision

Every simulation starts from the fixture state. The selected build must match the Rust results for every supplied case, including account data, ownership, lamports, executable flags, presence and returned data on success, and the exact custom error on rejection. Any increase in compute on any input disqualifies a candidate. Among remaining builds, minimize total success CU, then peak success CU, binary size and finally SHA-256. Ties with the baseline retain the baseline. Invalid baseline outcomes stop the comparison.

Open index.html locally. results.json records hashes, decisions and counts. comparison-N.json contains every pair. case-N.json isolates the first mismatch or cost regression for diagnostic replay with the underlying comparison engine. A single-case witness cannot qualify a build. selected.so appears only on a strict improvement and is a byte-for-byte copy of the selected candidate. Exit 0 means a completed assessment, including a decision to keep the baseline. Check selected.improved in results.json before consuming a build.

LiteSVM signature checks are disabled in this local comparison. Logs, signature validity, CPI traces, sequential state changes and untested inputs are outside the comparison. A matched sample does not establish full program equivalence. No files are uploaded by the runner. Keep local reports private because they can contain fixture inputs and account details.
