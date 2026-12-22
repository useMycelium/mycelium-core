# Mycelium Proof · v0.8 pilot

Would a user see a different withdrawal amount even when both calls succeed? These three small rules let a reviewer check that question on compiled instructions. Each rule has a Rootbit source and a RattleSolana rattlec source.

## What reviewers can verify

| Pair | Claim for every four-u64 input under the model |
| --- | --- |
| limits | Accept iff 0 < debit ≤ cap and 0 < minimum ≤ credit. On success write credit. |
| partial | For a valid request, write the smaller of request and available. |
| whole | For a valid request, write the request when liquid, otherwise zero. |

A request is valid iff 0 < request ≤ balance and paused = 0. Rejection returns 200 with no write. Success returns 0 and writes one u64. Each pair agrees across both languages. The two withdrawal policies differ **iff paused = 0 and 0 < available < request ≤ balance**. Both succeed throughout that region. At (2,1,2,0), V1 writes 1 and V2 writes 0. At zero available they agree. This is a synthetic model of immediate payout, with no actual transfers.

## Run from Core

Use Python 3.10+ and the repository's Lean 4.14.0. Choose a fresh output path each run. Set MYCELIUM_TEST_LEAN to an absolute binary path if needed. With elan, export ELAN_TOOLCHAIN=leanprover/lean4:v4.14.0 before running from a separate temporary directory.

~~~bash
evidence="$(mktemp -d)"
python3 -I -B proofs/solana/check.py --out "$evidence/local"
lean -s 65536 "$evidence/local/Verified.lean"
# Also require rebuilding from source. Requires Rust, Git and network access.
python3 -I -B proofs/solana/check.py --rebuild --out "$evidence/rebuilt"
# Substitute the Watch checkout's limits pair. The withdrawal rules remain Core fixtures.
python3 -I -B proofs/solana/check.py --web ../Mycelium-web --rebuild --out "$evidence/watch"
~~~

The default checks packaged bytes. Only --rebuild binds those bytes to the source through a fresh compilation. The compiler inputs come from [Rootbit](https://github.com/SrMessiSOL/rootbit/tree/8092811ec5bd1f22700fc9d43f4455c65f3aeee0) and [rattlec](https://github.com/RattleSolana/rattlec/tree/109dccc01e11351735b1d96b33fba8f4c6960118). The download checks are in rebuild.py. For offline builds use MYCELIUM_ROOTBIT_ZIP and MYCELIUM_RATTLE_SRC pointing to the same pinned files. Rebuilds use the host rustc. The pinned sources must yield exactly the submitted bytes.

## Demonstrate a rejected change

~~~bash
npm ci --prefix solana --ignore-scripts --no-audit --no-fund
node proofs/solana/replay.mjs solana
python3 -I -B proofs/solana/regression.py solana
~~~

The regression demo copies the fixtures to a temporary directory, changes credit < floor to credit <= floor, builds a new ELF, updates its checksum and expects the proof to fail. It then replays the discrepancy in LiteSVM. With cap, debit, minimum and credit all 1, Rootbit accepts and the edited Rattle rule rejects. The demo succeeds only if the specific discrepancy is reproduced. These replays are independent observations.

## What the proof checks

The Python reader extracts the entry segment of a restricted little-endian sBPF v3 ELF into 64-bit slots. Machine.lean models selected unsigned loads, stores, moves and forward control flow. It assumes the standard fixture input layout with a single signed writable program-owned account, eight data bytes, and 32 instruction bytes. The initial memory offsets, input base, stack and owner equality are assumptions. It observes the return code and one optional u64 write. Unsupported reachable instructions and exhausted 128-step runs fail the check.

Lean computes a candidate branch tree for each entry point. Six definitional equalities recheck the trees by rfl. Six correctness theorems then connect the instruction model to the policies. Claims.lean adds three pair equivalences, two exact change conditions, a joint success result and one concrete example. The check requires all 13 dependency reports and allows only propext, Classical.choice and Quot.sound. The generated Verified.lean can be checked independently. Verify the ELF hashes and extraction separately.

The parser, compiled bytes, ABI, restricted semantics and agreement with the real VM are trust boundaries. This proves no compiler theorem, complete runtime fidelity, compute-unit bound, side-channel property, Kamino behavior, account validation for malformed inputs or mainnet outcome. Unproved can mean an unsupported instruction, timeout, build error or policy violation. Only a concrete discrepancy shows changed behavior.

## Pull requests

The check reads the six registered Core fixtures only. Updating a source without its new matching artifact fails CI. Run a source rebuild before submitting a refactor. The workflow checks the PR head against the base branch policy after the first installation. Bootstrap uses the proposed policy and requires manual review. Changes to policy code need separate review and a rerun on main. Protect the workflow and policy files with repository review rules. After a successful run, choose **Rootbit and Rattle rule proofs** as a required check if desired.

Download the proof artifact for the candidate and policy commit IDs, receipts, dependency reports and Lean file. A green result means the declared behavior holds, including the intentional withdrawal difference. The existing comparison workflow remains separate. Changes elsewhere in Core, Web or an arbitrary on-chain program are outside this check.
