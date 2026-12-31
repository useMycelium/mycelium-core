## Mycelium Core v0.45.0

Run `npm ci --prefix solana --ignore-scripts --no-audit --no-fund` followed by `npm run quickstart` with Node 24. The Rust fee example generates and compares three sBPF candidates. The selected build reduces mean success cost from 46 to 43 CU on 1,000 successes and matches all 14 expected errors without increasing any sampled cost.

- Open the local HTML report or import `studio.json` into [Studio](https://usemycelium.tech/studio?tool=optimize).
- Try automatic rewrites for supported compiled programs, compare supplied candidates, or test six compiler profiles on trusted Rust source.
- Inspect the signed replay of 48 Rust workloads and the separate Rust, Rootbit, Rattle and Crust fee comparisons.
- Use `useMycelium/mycelium-core@v0.45.0` for the scalar Rust GitHub Action. It uses fixed Lean tactics on the supported model.

The quickstart uses local LiteSVM simulation with signatures disabled. Sampled compatibility is limited to the cases tested. Model-guided proof search remains private research.

## Mycelium Core v0.2.0

Compare two compiled Solana programs locally with `compare-so`. A change from rounding down to rounding up takes a 30-basis-point fee on 334 cents from 1 cent to 2. The CLI saves the input that reveals it.

- Inspect state changes, return data, custom errors, and compute units in offline HTML and JSON.
- Replay one failing input or set a per-case compute budget for CI.
- Run the included fee examples against three pinned SolanaBench binaries.

### Try it

Use Node 24, npm and Bun from the repository root.

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
bun run test:solana
bun run demo:10k
```

See the [Solana comparison guide](https://github.com/useMycelium/mycelium-core/blob/v0.2.0/solana/README.md) for fixture and replay commands. Use trusted binaries only. The simulation checks selected cases with signature verification disabled. Lean proofs remain scoped to the separate scalar Rust models.

Previous release · [v0.1.0](https://github.com/useMycelium/mycelium-core/releases/tag/v0.1.0)
