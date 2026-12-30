# Compare your own sBPF builds

Use your Rust build as a baseline with one to eight distinct compiled candidates. The command accepts builds for the same instruction and account layout, regardless of source language. Use only programs you trust. LiteSVM runs native code on the local machine and this utility adds no process sandbox. No wallet or RPC access is needed. Package installation needs npm access.

From the Core repository root, use Node 24 and run

    npm ci --prefix solana --ignore-scripts --no-audit --no-fund
    node --test solana/optimize/local/local.test.mjs
    node solana/optimize/local/demo.mjs ./amm-demo
    node solana/optimize/local/select.mjs ./review ./amm-demo/rust.so ./amm-demo/cases.json ./amm-demo/cold.so ./amm-demo/wrong-formula.so ./amm-demo/bounded.so

Replace the example paths with your own. Supply a fresh output directory. By default, omitting the candidates requires an exact match to one of the 48 v0.40 Rust binaries. See the optional --generate mode below for other supported builds.

## Fixtures

See the generated amm-demo/cases.json and [Core comparison format](../../BEHAVIOR.md). Provide programId, accounts and 2 to 10,000 independent cases. Include at least one success and at least one expected custom error. Set expect to "success" or an integer custom code. Encode each instruction as dataHex or an array of decimal u64le strings, using your program's actual ABI. Include boundary and rejection cases. Never include keys or sensitive production data.

## Decision

Every simulation starts from the fixture state. The selected build must match the Rust results for every supplied case, including account data, ownership, lamports, executable flags, presence and returned data on success, and the exact custom error on rejection. Any increase in compute on any input disqualifies a candidate. Among remaining builds, minimize total success CU, then peak success CU, binary size and finally SHA-256. Ties with the baseline retain the baseline. Invalid baseline outcomes stop the comparison.

Open index.html locally. results.json records hashes, decisions and counts. comparison-N.json contains every pair. case-N.json isolates the first mismatch or cost regression for diagnostic replay with the underlying comparison engine. A single-case witness cannot qualify a build. selected.so appears only on a strict improvement and is a byte-for-byte copy of the selected candidate. Exit 0 means a completed assessment, including a decision to keep the baseline. Check selected.improved in results.json before consuming a build.

LiteSVM signature checks are disabled in this local comparison. Logs, signature validity, CPI traces, sequential state changes and untested inputs are outside the comparison. A matched sample does not establish full program equivalence. No files are uploaded by the runner. Keep local reports private because they can contain fixture inputs and account details.

## Generate candidates for a compiled program

To try the two Rust examples from outside the 48-build benchmark manifest, run from the repository root

    node solana/optimize/local/generate-demo.mjs ./fee-demo
    node solana/optimize/local/select.mjs --generate ./review ./examples/behavior/floor-rs.so ./fee-demo/cases.json

For your own build, substitute your own trusted program and matching fixture file. The example inputs apply to the example ABI only. This command reads the existing .so and creates a new directory. No source compiler, network service or signing key is involved.

    node solana/optimize/local/select.mjs --generate ./my-report ./my-rust.so ./my-cases.json

For exact benchmark binaries this keeps the specialized passes described above. Otherwise the opt-in generator accepts two compact sBPF v3 ELF layouts with executable code at file offset 120 or 240, up to 16,384 instructions, and a restricted set of single-slot instructions. Programs with calls, relocations or other layouts are unsupported. For those, use the ordinary comparison command with your own candidates. Unsupported generation stops without creating a report. The generator does not infer the source language.

The direct-exit pass replaces unconditional jumps to an exit with an exit at the jump site. The deferred-error pass moves an immediate assignment to the return register onto failure paths when the success path overwrites it before use. The tool also tries the combination when both apply. Read the original instruction indices in the report and check the size tradeoff. A cheaper build can be larger. The simulator measures the supplied cases with signature verification disabled. Keep all generated builds local for review.

Open index.html or choose My builds in Studio Optimize and select results.json with all comparison-N.json files from a single report directory. The Studio importer checks up to 64 MiB of combined JSON. When selected.so exists you can compare its hash in Studio. Clear the report after review.
