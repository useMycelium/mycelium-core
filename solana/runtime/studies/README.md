# What survives a failed payout?

The second transfer fails after the first has run. Check both the failing instruction and every tracked balance. Then check a withdrawal proposal that creates an account through a System Program call.

## Run from the repository root

Use Node 24, npm, Python 3.10+, curl, tar and bzip2 on a disposable macOS or supported Linux host. The timelock build uses `tar -xjf` to unpack Anza platform-tools. On Debian or Ubuntu, install a missing decompressor with `sudo apt-get install bzip2`. Linux requires io_uring. Use a trusted network or isolated host because some validator services may listen beyond loopback. All keys are public synthetic test keys. Never fund them.

```sh
set -eu
npm ci --prefix solana --ignore-scripts --no-audit --no-fund
node --test solana/runtime/studies/cases.test.mjs
work="$(mktemp -d)"
python3 -I solana/studies/timelock/run.py "$work/builds"
node solana/runtime/studies/run.mjs "$work/builds" "$work/sim" --lite
validator="$(python3 -I solana/runtime/validator.py "$HOME/.cache/mycelium-tools")"
node solana/runtime/studies/run.mjs "$work/builds" "$work/full" "$validator"
node solana/runtime/studies/verify.mjs "$work/full"
echo "$work/full"
```

The build helper fetches the pinned upstream example and Anza tools v1.57. It checks ten profiles against the earlier study. The runtime suite uses the Rust baseline and fat2. Each fresh Agave 4.2.0 ledger loads a pinned LiteSVM 1.6.4 token image at Tokenkeg and checks the bytes over RPC.

## Read the 42 transactions per runner

- Two 15-step sequences use classic SPL Token and Pinocchio p-token. Sequence 10 includes a balance above the safe JavaScript integer range. Check approval, delegated transfer, revocation, decimals, overdraft, rollback, payouts, burn, mint, self-transfer and zero amount. Six accounts carry state across each sequence.
- Two additional p-token transactions replay the paired payouts from the same pre-rollback balances on a fresh ledger. The failed direct transfer reports custom error 1 at instruction index 1. The batch reports it at index 0. Neither should move funds. The successful variants must reach identical balances.
- Each timelock build receives four invalid calls before one valid proposal. Zero returns 4, vault and proposal aliases return 5, and a truncated instruction returns the built-in InvalidInstructionData. All four accounts must remain unchanged. The success uses the maximum u64 amount, advances the vault index and initializes an 83-byte proposal. It proposes a withdrawal without executing it. The proposal address starts with 3,000,000 lamports to cover rent.

## Evidence and limits

Compare fixture expectations before and after each transaction for owner, executable flag, lamports and data bytes. Only the successful proposal's ETA at offset 34 is normalized. First check the raw value against the LiteSVM clock or confirmed Agave slot time plus 3,600 seconds, then store the delay in that field. A separate payer covers transaction fees.

`results.json` contains instructions, ordered snapshots and each runner's outcome, failing index and SHA-256 of the normalized post-state array serialized by JSON.stringify. `receipts.json` includes signatures, slots, and successful Agave proposal bytes and times. Compare results across runs. The verifier checks internal consistency. Re-execution is needed for new observations. A LiteSVM-only run produces lite.json and cannot pass the full verifier.

These builds are sampled locally. LiteSVM and Agave share Solana components. This suite does not establish equivalence, mainnet behavior, or savings in fees or latency. The counter's Lean model does not cover these programs.
