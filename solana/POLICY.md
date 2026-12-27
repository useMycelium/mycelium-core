# Solana comparison policy

The [base policy](behavior-policy.json) protects four compiled programs. All use a 5% maximum CU increase per matched success. The counter gets 10,000 positive amounts and three guards. Each fee program gets 10,000 valid inputs and eight guards. The policy expects custom error 13 for the Rootbit fee program and 2 for the Rattlec and Rust programs.

## What fails the check

- A changed outcome, error code, return data or account state, including lamports or ownership.
- An unexpected rejection, a runtime error, zero successful matches or a matched call above its compute budget.
- A modified source bound to an unchanged binary. Only the counter source is bound in the default policy.
- A changed .so or .elf path outside the base policy, a missing binary or an unsupported file mode.
- A raised cap, a reduced sample count, a removed program or source binding, or a change to a protected binary path, input profile, custom fixture path or expected error code.
- Removing or changing existing custom cases or their initial state. Adding cases is allowed.

## How changes take effect

The workflow uses the base revision's comparison code and fixtures. The candidate policy is checked separately as data. Stricter budgets, additional bindings and new cases take effect on subsequent PRs. New entries must refer to unchanged binaries already present on the base. New executables and intentional incompatible migrations need a separately reviewed change to this policy mechanism. The runner reads tracked binaries and cannot establish that a build came from the corresponding source.

Review the run summary and the solana-behavior artifact. The artifact includes policy-review.json, summary.json, per-program reports and any available one-case replay fixtures. The [counter example](../examples/behavior/README.md) is a separate controlled test.

## Repository settings

After this workflow lands, run Solana behavior on main. To have GitHub block merges, require the **Solana builds · sampled compatibility** check in the main branch ruleset. Review changes to the workflow, policy and comparison code. Code in a repository cannot enforce GitHub settings by itself.

## Reference data

The live gate reads the policy from the base commit and both sets of program bytes from Git. Unit tests, BehaviorBench and the public tutorial use independent [v1 fixtures](testdata/v1) checked by [reference.mjs](reference.mjs). These fixtures capture the example programs and data from Core commit 114410813123c78c6831b9e11885178ec2b86179. The encoded test data never enters the list of deployable ELF paths. Changing the monitored counter must leave the tutorial reproducible and still fail the live gate when its outcome changes. For new expected behavior, review and add a separate fixture version instead of regenerating v1 from the current checkout.
