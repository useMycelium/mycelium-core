# Who can still transfer after an owner change?

This study uses six separate Token-2022 mints with zero decimals and 47 signed transactions per runner, including six setup transactions. All keys are public test fixtures. Never fund them. Run on an isolated development host with Node 24, npm, Python 3.10+ and curl. The validator helper supports macOS arm64/x86_64 and Linux x86_64 with io_uring enabled.

From the Core root, run

```sh
set -eu
npm ci --prefix solana --ignore-scripts --no-audit --no-fund
d=solana/runtime/token2022
node --test "$d/check.test.mjs"
work="$(mktemp -d)"
validator="$(python3 -I solana/runtime/validator.py "$HOME/.cache/mycelium-tools")"
node "$d/run.mjs" "$work/full" "$validator"
node "$d/run.mjs" "$work/full" --verify
echo "$work/full"
```

For a local-only check, use `node solana/runtime/token2022/run.mjs ./new-folder --lite`. This writes only lite.json.

| Profile | Signed operation | Expected observation |
| --- | --- | --- |
| Plain | Replace A+B+C (2 of 3) with C+D+E (3 of 3) | The replacement can spend. The original group and key X cannot. |
| Permanent delegate | Repeat with X as mint delegate | X can move seven units after the change. |
| Immutable owner | Try the same rotation | Error 34. The original group retains control. |
| Both extensions | Try rotation and then X | Error 34 on rotation. X still moves seven units. |
| Transfer fees | Charge 250 bps with a three-unit cap | Sending 40, 41 and 200 withholds 1, 2 and 3. Quoting 1 for 41 returns error 32. |
| Transfer hooks | Reject, accept, then disable | The first seven-unit transfer rolls back with error 42. The next two succeed. |

The first four profiles also repeat a signer, test insufficient replacement signatures, and combine rotation with an attempt by the old owner. The failing instruction index distinguishes a blocked rotation from a later spend that reverses the entire transaction.

## What the checker measures

The runner checks the bundled Token-2022 image against its SHA-256 and loads the same image in the local Agave 4.2.0 validator. Two synthetic callbacks return a constant status. LiteSVM checks that each configured callback was invoked. These examples omit extra account resolution and application-specific hook logic.

Each runner signs the same instructions with its own blockhash. The comparison covers the outcome, error type, failing instruction index and the owner, lamports, executable flag and complete data of five accounts before and after each step. In order, those accounts are the mint, original multisig, replacement multisig, source and recipient. Digests cover the JSON serialization of that ordered snapshot. The fee payer is excluded. Withheld units are separate from the recipient's spendable balance.

The checked-in lite.json records LiteSVM 1.6.4 only. A full run produces results.json and receipts.json. Offline verification repeats LiteSVM and reconstructs the fixture signatures from the recorded validator blockhashes. These public keys cannot attest to execution. Reproduce the full run to check Agave. The runners share components, and these samples establish neither a general proof nor mainnet behavior.
