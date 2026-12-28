# Mycelium Authority Diff

Compare independent threshold roles across two JSON policies. Supply the intended change separately to detect permissions that should have disappeared. The only dependency for comparison is Python 3.10 or newer.

## Example from this directory

```bash
python3 -I authority_diff.py examples/before.json examples/stale.json \
  --replace A D --signers A --out /tmp/mycelium-review-v024 --report-only
```

The example rotates A to D on a 2-of-3 vote. Spending still uses A or C. The spending policy changed in zero combinations compared with the old file, yet four combinations differ from the intended C or D. A alone and A+B still pass. D alone and B+D are denied. B is counted because voting and spending share a signer universe.

## Bring your own policy

```json
{
  "schema": "mycelium.authority-policy/1",
  "roles": {
    "vote": {"members": ["A", "B", "C"], "threshold": 2},
    "spend": {"members": ["A", "C"], "threshold": 1}
  }
}
```

Use public IDs or stable aliases. Never put secret keys in these files. Choose the same identifier for each signer across all three inputs. IDs are case-sensitive and begin with an ASCII letter or digit, followed by up to 63 ASCII letters, digits, underscores, dots, colons or hyphens. Each role is an independent unweighted k-of-n rule. Omitted roles deny everyone. Up to 64 roles per file, 128 distinct signer IDs across inputs, 512 KiB per file. Duplicate keys or members, unknown fields, empty member lists and invalid thresholds are rejected. Empty roles objects represent a policy granting nothing.

- By default, any change from the original requires review.
- Use `--replace A D` to replace one existing signer with a fresh ID across every role, preserving thresholds. Use `--expected intended.json` instead for selective or multiple changes. Keep intent under independent review.
- Use `--signers A B` to show specific decisions. A role can have changed membership even when the chosen subset behaves the same.
- Use `--out NEW_DIRECTORY` to create index.html and report.json. The tool preserves existing directories. Reports contain signer IDs, source file digests and the requested intent.
- Exit 0 means match, 1 means review, 2 means invalid input or an IO problem. The report is written before returning 1. Use `--report-only` only for manual review. Never use it to gate a merge.

## How to read the output

Actual compares the original to the candidate. Drift compares intent to the candidate. Gained means deny became allow. Lost means allow became deny. Added or retained members may require co-signers. The smallest example is a complete signer set. Each role uses the union of signer IDs from all inputs. Counts are strings of decimal digits for lossless JSON interchange. Each role is counted independently. The same signer set may change multiple roles.

With at most ten signer IDs, the report includes every changed signer set. Larger groups get exact counts and a smallest witness in each changed direction. The tool groups signers by membership in both, either or neither rule. For each possible shared signer count, it multiplies the number of choices below one threshold by those meeting the other, weighting by the shared choices and all subsets of unrelated signers. It runs the calculation in both directions. To minimize the signer set that becomes allowed, fill the new threshold with new-only keys first and use common keys for the remaining places. If that already meets the old threshold, there is no gain.

## Testing and scope

```bash
python3 -I test_diff.py
lean Witness.lean
```

The tests exhaustively compare all 33 × 33 threshold rule pairs over four IDs including absence, and check input validation, exit codes and 128-key cases. Lean 4.14.0 checks four arithmetic statements about the existence and minimum size of witnesses in the abstract model. The implementation and total counts are tested separately. This workflow tests the tool itself. It does not gate arbitrary user policies automatically.

The CLI reads supplied policies only. It does not decode Squads accounts, verify key ownership, execute programs, model time locks or infer actual access from live balances. A matching policy may still describe an unsafe rule. No claim is made about deployed software.
