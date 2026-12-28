# Vault withdrawal and redemption regression

This controlled example models a single asset ledger with one tracked holder and an aggregate balance of other holders. The two Rootbit programs differ only in the rounding direction of the share burn for an exact-asset withdrawal. The floor build is an intentional negative control. Neither program is intended for deployment.

## Reproduce

Use Node 24, Git, Python 3.10+ and the Core root Lean 4.14.0 toolchain. From Core, run

```bash
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
python3 -I solana/vault/verify.py
```

The runner fetches [Rootbit tools 4.0.0](https://github.com/SrMessiSOL/rootbit-tools/tree/bb2e5df926331fbe92cfceb0b6a5cce1630a37fd), copies only the pinned Python modules to a temporary directory, rebuilds both fixtures, and checks their bytes. Supply an already downloaded compiler tree with `--compiler /path/to/rootbit-tools` to skip the fetch. The program reads no wallet or RPC configuration. Each run writes a fresh reports/vault-* directory. The verification script pins the model, interpreter, fixtures and compiler inputs. Review pins, theorem statements, and expected counts together when editing.

## Policy and domain

The 64-byte account holds a 32-byte authority followed by four little-endian u64 fields. In order they represent remaining assets A, outstanding shares S, the holder's shares B and cumulative ledger credit P. The fixture requires writable program-owned state and a signer matching its authority. The nine instruction bytes hold mode u8 and amount u64.

- Mode 0 requests exactly x assets. Burn ceil(x S / A) shares. The comparison program uses floor(x S / A).
- Mode 1 redeems x shares. Both programs credit floor(x A / S) assets.
- Require positive A, S and request, B ≤ S and A + P, S ≤ 2^32 − 1. This deliberate bound keeps the intermediate products and adjusted numerator below 2^64. A zero payment, zero burn, insufficient assets or shares, and closing the last share with assets left are rejected.
- Success subtracts the payment from A, adds it to P and subtracts the burn from S and B. On rejection we test that the vault account remains unchanged. Transaction fees paid by the separate fee payer are outside the ledger.

## Why the second call matters

Start with 10 assets, 6 shares outstanding and 4 shares owned by the caller. Withdraw 3 assets. The exact share charge is 18/10. The reference burns 2 shares, while the changed version burns 1. Both pay 3. Next redeem all shares the caller still owns, using the actual post-withdrawal state in each VM.

| Result | Round up | Round down |
|---|---:|---:|
| Shares left to the caller after withdrawal | 2 | 3 |
| Redemption credit | 3 | 4 |
| Cumulative credit | 6 | 7 |
| Remaining assets backing the other 2 shares | 4 | 3 |

The second instruction is the same intent, with a different share count on each side. This two-step comparison is separate from the 10,029 independent pairs.

## Evidence and limits

Lean checks 16 statements over natural-number accounting. They include the exact fractional-burn condition, maximal integer redemption, conservation, authorization as a Boolean premise, closure, and a cross-multiplied backing inequality for accepted reference transitions. A nonzero remainder changes the proposed burn. Guards can still reject both proposals. The backing inequality has no price interpretation when the final supply is zero, so closure is checked separately.

The Node harness signs local LiteSVM transactions with ephemeral keys, enables signature verification, checks observed account bytes against an independent BigInt calculation and compares custom rejections. Transaction history is disabled to allow repeated fixtures. The fee payer is separate. A missing-authority case has a signed fee payer but omits the required user signer flag.

The corpus has 4,200 small withdrawals and 4,200 small redemptions across A and S from 1 to 20, plus 800 deterministic larger cases of each type, 8 account checks, 13 rejection checks and 8 named boundaries. The totals describe this designed corpus. They do not estimate production failure rates.

This is local accounting only. There are no SPL transfers, deposits, price oracles, CPIs, fees in the accounting model, other users' individual accounts, or mainnet data. The Lean proofs are independent of LiteSVM replay. This package does not include a typed Lean-SVM vault adapter, an account decoder proof or a source-to-ELF certificate. The separate v0.18 Lean-SVM counter suite is unchanged.
