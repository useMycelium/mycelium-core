# Where the counter model stops

The [original Lean counter](../../lean-svm/Mycelium/Model.lean) deliberately specifies wrapping addition. On the input 18,446,744,073,709,551,615 plus 2, it predicts success and a new value of 1. Both pinned Rootbit binaries return custom error 11 in LiteSVM and keep the old state. The model's README already excluded overflow behavior of compiled programs from its claims.

[Predict.lean](Predict.lean) runs that model unchanged and adds a separate checked-add hypothesis for the binaries. Lean checks one concrete theorem about the two definitions. The checked version was written after observing the overflow case. Agreement on these fixtures is sampled evidence, not a proof about a binary.

## Reproduce

Use Node 24, Python 3, curl and the Lean toolchain from lean-svm/lean-toolchain (4.36.0, commit 611c117). Start in the Core root. Use new output folders.

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
node --test solana/runtime/check.test.mjs
node solana/runtime/run.mjs reports-lite --lite
cmp reports-lite/lite.json solana/runtime/lite.json
```

The checked-in baseline contains only Lean predictions and signed LiteSVM results. The tests use a synthetic second column to exercise comparison failures. The next command starts a separate Agave 4.2.0 test validator. Use a disposable, isolated host or trusted network. Some validator services can listen on all interfaces even with the validator bind address set to loopback. The runner uses synthetic public test keys, a fresh ledger and local RPC. Never fund these keys. Linux requires io_uring support. CI uses an Apple Silicon runner.

```sh
validator="$(python3 -I solana/runtime/validator.py "$HOME/.cache/mycelium-tools")"
node solana/runtime/run.mjs reports/runtime "$validator"
node solana/runtime/verify.mjs reports/runtime
```

The helper checks the platform archive digest before extracting the validator. The transaction signatures and blockhashes differ between environments. Each call has its own account pair. The runner confirms each transaction, including failures, and reads back both accounts. It compares outcome and custom code or built-in error, state bytes, owner, balance and executable flag for state and reviewer. Payer, fees, timestamps, slot, timing and compute are excluded. The model predicts the result and numeric state. The fixture specifies unchanged metadata and reviewer. The malformed System Program instruction is a separate built-in error control outside the counter model.

## Read the evidence

Six cases per build cover amount 1, zero, amount 2, wrong version, the largest valid amount from zero and an overflowing sum. A successful full run requires exactly two original model differences, one intentional threshold change at amount 1 and no discrepancies between the checked prediction and either runtime. The System control must return InvalidInstructionData. An unsupported binary, missing row, stale result or unconfirmed transaction fails the run.

The GitHub Actions artifact includes results.json and counterexamples.json. The latter records original model differences, changed build behavior and any comparison failures reached after execution. Find an input by its ID and run the command above to replay the fixed suite. The verifier checks report consistency. Re-execution supplies the runtime observations. LiteSVM and Agave share Solana code. This is a separate validator run, not an independent implementation or a mainnet test.
