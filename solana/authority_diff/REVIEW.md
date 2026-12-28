# Reviewing authorization changes in pull requests

This workflow compares independent threshold policies. It reads Git blobs without checking out the proposed merge. The review job uses the base revision of review.py and authority_diff.py. The proposed merge must have the event's base and head as parents. A fetch race stops the job. Refresh the PR and run checks against its current revisions.

## Enroll a policy

1. Merge the reviewer first. On its installation PR there is no trusted copy yet. With no .mycelium tree on either side, the workflow records that status and skips comparison. A main push runs the local integration suite.
2. Add a reviewed policy as `.mycelium/authority.json` in its own PR using the format in [README](README.md). This file is a declaration. Maintain it alongside your actual authorization configuration. Use public signer identifiers or consistent aliases. Never submit secrets.
3. Review all permissions at enrollment. Without a baseline the tool cannot determine whether initial access is intended. With no policy, the job reports inactive.
4. To rotate a key, first add a complete target policy at `.mycelium/authority-next.json` in a separate PR. Leave the existing policy byte-for-byte unchanged. The report shows the proposed permissions. An authorized maintainer must review this PR. Merging the plan grants permission for a later transition to that target, until it is canceled or consumed.
5. In the implementation PR, update authority.json to the target and delete authority-next.json. The existing plan on the base is authoritative. A PR that edits the policy and adds or replaces the plan cannot authorize itself. Cancel a plan by deleting it without changing the current policy. Keep unrelated edits out of plan PRs.

Without a plan, the intended permissions are the baseline permissions. Unauthorized changes, stale plan consumption, deletion and clearing require review. Malformed policies, symlinks, executable files and oversized inputs fail validation. When only a plan changes, the diff is a preview of the planned transition. When the policy changes, actual counts compare the baseline with the candidate and unexpected counts compare the target with the candidate.

## Run locally from the repository root

```bash
python3 -IB solana/authority_diff/test_review.py
python3 -IB solana/authority_diff/review.py origin/main HEAD --out reports/my-review
```

Use the trusted base version of the tool. The second command compares the two supplied commits. To reproduce CI, pass the exact base and synthetic merge commits from the summary. A new output directory is required. Exit 1 requests review, 2 reports invalid policy data. Enrollment, proposals, cancellations, unchanged, inactive and matching outcomes return 0. A zero exit status does not constitute approval. Read summary.md and report.json. Where applicable, comparison.html shows the changes side by side. All signer IDs and reports are visible to readers with artifact access.

## Operating limits

This is an advisory workflow. Require independent review for enrollment, plans, the workflow and checker files. Protect the base branch, restrict direct pushes, require current checks and review all plan approvals. A PR can propose changes to the workflow itself. Use an independently enforced workflow or trusted GitHub App before relying on this for merge enforcement. This kit does not configure branch protection, post bot comments or modify repository settings. Changes on the base alone may require refreshing an existing PR.

Only the declared roles are compared. The tool does not verify production configuration, signatures, multisig account state, compiled binaries, key ownership or deployments. A plan is a standing approval until removed. It has no automatic expiration or binding to a specific PR.
