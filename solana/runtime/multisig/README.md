# Who can move these tokens after rotation?

A source token account starts under a 2-of-3 SPL Token multisig (A, B, C).
Its members authorize a SetAuthority instruction to a different 3-of-3 multisig (C, D, E).
The two multisig accounts keep their original members. The token account changes owners.

## Compare two account snapshots

From the Core root with Node 24 and npm, run

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
d=solana/runtime/multisig
node "$d/policy.mjs" "$d/before.json" "$d/after.json"
```

Replace both paths with your own local snapshots. Each file needs the SPL Token program address in
`owner`, `executable` set to false and a 710-character `hex` string for the 355 data bytes.
The first three bytes encode the threshold, member count and initialization flag.
Read only the active slots of the eleven 32-byte public keys. This review tool rejects duplicate
configured keys. A repeated signer in a transaction is tested separately. The CLI reports whether
the **retained set together** meets the new threshold. It does not establish who controls a key
or whether the rotation was approved. Keep private keys out of snapshots.

## Replay the signed cases

Use the [same prerequisites and isolated host precautions](../studies/README.md) as the stateful studies.
This replay uses public synthetic keys. Never fund them. It needs no Rust build.

```sh
set -eu
d=solana/runtime/multisig
node --test "$d/multisig.test.mjs"
work="$(mktemp -d)"
node "$d/run.mjs" "$work/sim" --lite
validator="$(python3 -I solana/runtime/validator.py "$HOME/.cache/mycelium-tools")"
node "$d/run.mjs" "$work/full" "$validator"
node "$d/run.mjs" "$work/full" --verify
echo "$work/full"
```

Each runner executes 12 transactions against each of two pinned Tokenkeg images.
InitializeMultisig2 initializes the real multisig accounts. Transfers cover one signer,
a repeated account, an outsider, a non-signing member, and the exact threshold.
A single member cannot rotate. One transaction changes the owner and then attempts a transfer
with the previous authority. Failure at instruction index 1 must roll the rotation back.
After a successful rotation the old authority and two new members fail in separate cases.
The full new quorum succeeds.

The runner checks raw data, owner program, executable flag and lamports on the two multisigs and
two token accounts after every transaction. A separate payer covers fees. For each build the
runners sign the same instruction sequence using their own blockhashes. The report records
normalized outcomes and SHA-256 of the ordered post-state snapshots. Receipts record signatures
and confirmed validator slots. The offline verifier checks consistency against the pinned fixture.
Re-execute to establish fresh observations. LiteSVM and Agave share Solana components.
These samples do not prove equivalence, cover Token-2022 or audit a live multisig.
