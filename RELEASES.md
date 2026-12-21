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
