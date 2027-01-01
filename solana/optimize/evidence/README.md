# When both builds are wrong

Run the same deliberately incorrect Rust binary on both sides of a comparison. All 1,014 outcomes match, including 14 expected errors. A separate integer calculation disagrees on 40 of the 1,000 successful outputs. The first discrepancy occurs at the original tier boundary. For an amount of 5,000, a rate of 8,000, a cap of 9,999 and a discount of 125, the reference gives 3,950 and the altered binary returns 3,949.

## Reproduce the controls

Use a trusted checkout containing this directory, Node 24, npm and Python 3. The [compiler setup](../source/README.md) explains the pinned Anza v1.57 download and local build requirements. From the repository root run the following commands with a new output directory.

```sh
npm ci --prefix solana --ignore-scripts --no-fund --no-audit
export MYCELIUM_PLATFORM_TOOLS="$(python3 -I solana/optimize/source/tools.py "$HOME/.cache/mycelium-tools" | tail -n 1)"
export MYCELIUM_EVIDENCE_DIR="$PWD/controls"
node solana/optimize/evidence/run.mjs demo "$MYCELIUM_EVIDENCE_DIR"
node --test solana/optimize/evidence/checks.mjs
node solana/optimize/evidence/run.mjs verify "$MYCELIUM_EVIDENCE_DIR"
```

Open `controls/index.html`. Each card includes the first relevant case as a downloadable fixture. The fixture describes inputs and accounts. Reproducing it also requires the corresponding binaries. The report records full comparison rows in `results.json`. Its SHA-256 covers the exact downloaded bytes. Verification rebuilds and replays the suite, then compares all eight expected files byte for byte. Use the same host and toolchain because the report includes compiler host information.

## What the suite checks

Each example first replays an unchanged program against itself. The shared-error control uses the original Rust build. The altered build changes a single boundary from 5,000 to 4,999 in a temporary copy.

| Example | Expected finding |
| --- | --- |
| Counter | Amount 1 changes from success to error 13, the only behavior difference in 10,003 cases. |
| Crust fee | Rounding up instead of down changes the recorded value from 1 to 2 on 334 cents. |
| Rust and Rootbit | Eight invalid inputs reject on both sides, but their custom code changes from 2 to 13. |
| Size profile | All outcomes match, while eight rejections cost more. The first rises from 31 to 55 CU. |
| Shared fee error | Identical binary hashes and matching outcomes conceal 40 incorrect successful outputs. |

The Rust source profile replay job writes `review.md` to its Actions summary after verification. A passing run means the suite detected its intentional examples and all unchanged controls matched. This is a check of the comparison tools. It does not assess arbitrary changes in a pull request or change the hosted bot's verdict.

LiteSVM runs with signature checks disabled. Only successful tiered-fee outputs receive the separate integer check. The suite provides no Lean proof, independent runtime comparison or production audit.
