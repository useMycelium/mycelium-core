## Mycelium Core v0.1.0

Mycelium compares two small Rust functions on the same inputs. In the fee example, a rewrite changes the fee on 334 cents from 1 cent to 0. The CLI reports that exact input and both results.

### Included

- Compare two scalar functions or check one function against an annotated contract with Lean 4.14.0.
- Report a counterexample, a checked model, an empty domain, an inconclusive result or an error.
- Run the comparison in a pull request using the [GitHub Action](https://github.com/useMycelium/mycelium-core/blob/v0.1.0/README.md#check-a-pull-request).
- Check the source and sBPF artifact hashes for a Rattle Solana build against a trusted record.

### Try it

With Bun and Lean 4.14.0 installed, run the following from the source archive.

```sh
bun run test:lean
bun src/cli.ts compare examples/before.rs examples/refactor.rs
bun src/cli.ts compare examples/before.rs examples/regression.rs
```

The last command intentionally returns exit code 1 when it finds the fee regression.

### Scope

Proofs cover translated scalar models. Secret-flow checks are source-level checks. Rattle samples and hash comparisons are separate from Lean proofs. This release has no wallet or deployment service.

Licensed under Apache-2.0.
