# Two holders and redemption order

A withdrawer asks for a fixed number of assets. One Rootbit fixture rounds the share burn up. A deliberate mutation rounds it down. Both use floor division when redeeming shares. A successful withdrawal is followed by redemption of each remaining positive balance, first in one order and then from the same starting ledger in the opposite order.

## Reproduce from Core

Use Python 3.10+, Node 24 and Lean 4.14.0. Run the following from the repository root.

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
python3 -I solana/two-holder/verify.py
```

The verifier reuses the [vault compiler checks](../vault/verify.py) and pinned Rootbit 4.0.0 sources. Supply --compiler PATH to use a local checkout with rb/. The default output is a new reports/two-holder-* folder. Each run uses ephemeral signing keys, two holder authorities, a separate fee payer and one preinitialized 112-byte program-owned state account. The first 64 bytes are the two public keys. Six little-endian u64 fields hold assets, supply, A and B shares, then A and B cumulative credits. The instruction is holder:u8, mode:u8, amount:u64. The account and action guards are visible in ceil.root. The two programs differ only in withdrawal rounding.

## What changes

Start with 10 units, 6 outstanding shares, A owning 4 and B owning 2. A withdraws 3. Final credits include that withdrawal.

| Order after withdrawal | Ceiling A / B | Floor A / B |
|---|---:|---:|
| A redeems first | 6 / 4 | 7 / 3 |
| B redeems first | 7 / 3 | 8 / 2 |

Two comparisons use different denominators. The grid spans assets 2–10, supply 2–9, every split with both balances positive, every positive withdrawal smaller than the starting assets and both choices of withdrawer. Initial credits are zero. These 3,240 starts include label swaps. Running both orders gives 6,480 paired scenarios across the two builds.

- Compare builds with order fixed. Both builds closed in 2,344 scenarios. The split differed in 988. Only ceiling closed in 832, only floor in 972, and neither in 2,332.
- Compare orders with build fixed. Of 1,522 starts that closed in both orders under ceiling, 496 changed split. Under floor the corresponding counts were 436 of 1,536. In each changed split, redeeming last credited the withdrawer one additional raw unit. The counts describe this grid only.

The last holder receives the remainder. Order.lean proves the arithmetic identity for a positive supply and a valid share count. If a pro-rata amount is fractional, paying the other holder first and taking the remainder pays one more unit than rounding the first holder's own claim down. This statement alone does not establish either order can complete. Zero payouts are rejected. The treatment of residual units is a policy choice.

## Evidence

The Lean run includes 16 existing vault statements, five settlement statements, three explicit two-holder statements and the remainder identity. The two-holder model assumes a Boolean authorization result. Lean also predicts the ledger after each successful call or a rejection marker. LiteSVM checks signatures, custom error codes and byte-level state against a separate integer calculation. The grid makes 24,120 calls. Another 84 cover examples, boundaries and guards including 48 access rejections. A rejected call preserves its input account and ends the path. Earlier successful calls remain committed. Empty balances skip redemption.

Read summary.md and verified.json alongside lean.log, observed.txt and replay.json. Each PAIR row gives assets,supply,A shares,withdrawal,withdrawerIsB,otherFirst followed by ceiling and floor paths. Semicolons separate states. X marks rejection. The checker validates the complete grid, both orders and pinned report and trace digests. Changes to the pinned fixtures or toolchain need an explicit review of reference.json.

The comparison is finite. No production vault, mainnet data, SPL transfers, deposits or compiler equivalence are covered. This workflow is separate from the hosted Solana policy.
