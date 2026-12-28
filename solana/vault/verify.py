"""Run from the Core checkout. No wallet, RPC, live program or deployment."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import tempfile

HERE = Path(__file__).resolve().parent
CORE = HERE.parents[1]
REV = "bb2e5df926331fbe92cfceb0b6a5cce1630a37fd"
COMPILER = {
    "__init__.py": "4906ba0a2d7b0ce4661978bfc24396f693e55288c5faab631fa355d5639386c5",
    "activity.py": "9c12a753c0ce0cac9b655a7f990b65f02837d893ca390ced3deb477133f6f154",
    "adaptive.py": "d1b373cfd2fc05171d41b5e7eb3bd77a16dd9ce4839dffd3850de5551578dfa4",
    "balanced37.py": "e70c51a516bf6b38dd4b3ea8c05504106c97761ab187f4bbfd0a4feebe852535",
    "blockproof.py": "1be08ce6dc6b917cfeed0fa845fc14a8b52150da600d38e3182c52b94c024b94",
    "blocks40.py": "128a03ecac44b4560b06daf6107bb83df9ddf79135ccd01982115879c0e8e4d9",
    "bounded.py": "f20c74eeeab531a72764626aa6261d2073aa86c02669a809d00a128c063d4c01",
    "bounded37.py": "f553c5c94b0f45e0729a3403e8be2a105c7b2d2b95965042a0d7eafc13077574",
    "branches.py": "00815f10bfd243f5cb1aa3ca3c1c5936a3e573707de3088e38411db99fdd18c5",
    "checked36.py": "52641a9e3841e4ecef65604c9190e4845d170c73747c26c3a259f6cc148a02e3",
    "client.py": "b288b03a5ba320c61f9e19c77437f2a8dfe5288f23d27f16a90b89a12c377c20",
    "codec.py": "23db4228b16ee081e53e8a3a31844f599ae8c425479409f1fff6d7e81a6d6d7a",
    "compact.py": "684cb563aea4d4de78d26aa62a28bf85294130f59b448833cb1d227c5ab34736",
    "compact37.py": "d662700fe76a04bad8f6991ce972e63b01c7834119038ad96976223652a95f36",
    "compiler.py": "823ba2442e29bfb4c60dad6edec7c1f697408a51a7e07160a42e9ca5a6f54b11",
    "cutproof.py": "cdf2c25aab03c41313f5e1b9810884bbed2f80072cbb01b2b8a42f59b3d933da",
    "dense.py": "5b4b6efad4af453aff4e90d6e41da3d5685633d34ab8a5796d2127f7359cbd86",
    "dev.py": "d3c5d4d3126a72b79f87e256a830188e886e0694ccdb947439efb7e1292b4df2",
    "diagnostics.py": "61c7637bbf7cdf410e9604f5d59f613df393282d02e235d410216ad2d5202938",
    "digits37.py": "56cdc170aa5f7e31ab8b6409f9aa01355b42d98aeb60bed6b662298164a2160c",
    "division.py": "d5f7d5396e55747aa4139b631bbbfa920501139fc7475148b1e605b3d3afb090",
    "entry.py": "1b4ad4308410aa5b6a6edeb6161b7f40cd0a52a2ba9ff1161b08ee7d49f058aa",
    "epoch39.py": "a1bef06096fd7c5f34d000f38e76a209df9460c293f5f5b0405a9b518bdb4c85",
    "epoch40.py": "e54d64144d3e4a21cf925d8417c7aab8ca485f2f47aa99af863f36dd2dbe17b1",
    "equiv.py": "c740c519bc7d7a13367841f280f3ae1817781270aac4ac2607c8a31ec48f4bec",
    "evaluation.py": "d401d3394399a4c5e48036543cd9148fb47b87a97f1a3dadcc36bcdb145f8036",
    "features.py": "79228b2d4d37bc365d878cca7e060ae7726fd9b230c3742181940eb662af8d43",
    "final36.py": "1cf2134b14b6354edc665507073fa6698d00162fa4e3881baee20091998ca440",
    "finance36.py": "5331cc26660edc357c03ede5574eab5751b6bafae37458cc6fbcf2c70b0bd85f",
    "finance38.py": "a5c747775aa0f6da8ac06ae373ddc6cdb974292ef101faa9908141f0cb89736e",
    "finance39.py": "7688e7880d14fe103ff284747ebe65c5c4f30974e6211cc7dd6d433650410ed3",
    "finance40.py": "febd6aeacadb4908eeb9887099e2eeb68c560686181ccc0849153a82a76add62",
    "financecheck.py": "f08011816ffcd641f75710f3d0a32be12ba194f382fd9686fd6bf4aa5bf2da54",
    "fixture.py": "0dcc1e7003a27a68aaa36e3cd8c24fb24752135773352df6dd30f95c5ef95e0b",
    "flow.py": "d0e4f56239bea777eee11607136dcc488befbd01a01d27a1caaac371f77ef022",
    "flow40.py": "cba26f80aa3e25e107ecfc79f733a14b4af17a7312c3615829a988ba5ea97e44",
    "frontend.py": "4f08b8b2854efc41c13b28827cf3f92d19e82b7ea2b7e5e0df5741d62c85995b",
    "goals37.py": "3b3235fd158690b1c07d91067c25869da599a6cdcb08b4fe31488a443c471c78",
    "helperproof.py": "4ab706deecb90619615705377f32a54b5b0ec8ccc13927b5b7a528c0ae872ffb",
    "ir.py": "9890b8e5738b373e32af4a827b430d7334e7e251f4103d4bc52f022ea7f592e8",
    "language.py": "8976a45e707ddb659bde6f53239b85fa62f1d7db07d04ff8938af299474bb2c8",
    "layouts.py": "423c60b53b517b1e7269316c6df51f1083ba958b5b6eb8778b63fc0fca6b6e83",
    "lean37.py": "937bc835179149660df5b7d03191d6c5994dfa2eda7cc1348fd02dd558909874",
    "legacy.py": "70dfc2f234cf7cf269dffda940626f77f8ebd88ea7142f448f4c14515a416d76",
    "localopt.py": "1c48d79dab8c31d340190e81bd63b50de548cd60322e187893105e9d5baf96bf",
    "lsp.py": "9d5852cac810403536cec971095ba28f6e1e44f8527e775ea45c2316ae34fa97",
    "observatory.py": "91e0b98bb8dafb8b16866d62f1327aa37f0ac22166bc3ee2d95a3f9df5820720",
    "opt.py": "92aba9257816e78adf9aa81b736e259bdff851cf80be0698f3111b80980936a8",
    "paired.py": "9a13f8de7da2a8879370dd615d0db48ab4876bac087f36e44bd43d771fbc19ee",
    "paired40.py": "afbff4734c613e4f53eae4a86f68670f50eb64600144dffff4d04e86f20932d0",
    "pairproof.py": "ddfce8e57871d294b701ad2fa4cc34bc1b7a618c72514f68d4efab81f1ab28c8",
    "play.py": "d195210ebe0108cfd01b90dc5c125b9c0c8b25433bbac984b151fa48466928ce",
    "precision.py": "d76a173c878c4bb965f17e3df2c867d30f2741ef56bba175295247096fb0b7d5",
    "profile.py": "403eb4d13364f073a10d4cfcf7aaec63dd8b678a2649b3adcb09ffa08e2f3a91",
    "profiles40.py": "0263e5740db365f43209eb91ec55a640abb1dc3b17e191feb19ccfac6a6492b6",
    "project.py": "d338c8e0184d4e14d48d0151384a3c86448996495ef8d7653898d0bb808f65da",
    "proof35.py": "6413fbecf41d8e83ad44d639f05c56b9bb0fd7c47ceb2da4664daaef5ed790b9",
    "range40.py": "c7fdad5607d7e319e9a4554faa13db58a5fd9de4c687ea3e454cacab70561532",
    "ranges35.py": "48d32957edd7a351c295ecca2cd3797addbee1497a6d178d3a7882cee8ac022d",
    "ratio.py": "f0fb911e39faf2da00ca26d313797fe216625f004722df85fcc09427213823fd",
    "refinement.py": "c9aa34212da9c4af599a3d40bb0e0e2c756cb76d096c9aed245d9e36f285eb35",
    "registry.py": "6209df6b0a8bcb538124ef861fa670096e2751eba3914df3561fa09c6fcea55c",
    "sbpf.py": "6e75a500c49ca459b1e491767742051d19085dcc69bbde0c66ad3385963eb095",
    "scale40.py": "8030ada6a54ee3749138c245ed187ddb98de5abd5af88bb7e899d34f8d68e8c7",
    "scaleproof40.py": "56adf555cc84737b2099f6486b34b258180ee8fbb0050cf75c095b4169baa95f",
    "schedule.py": "afee0639e3fef271be5e8ba61ce0754d364de159c0cab3fbdee1e2b573624174",
    "shared37.py": "b54f42324d4a5967cb11a02e99c7e8b10f05434e8f65f4fc3abdeecbdc9b82b0",
    "solana.py": "f964042b38a0dc42cd0d7c57ef0eaaeac4662b362f1e95c8b8b0f05e387ba2be",
    "style.py": "86b52fbc704fda703092fec1809baa9667d8cb11ff82b72e860005763ca5a69f",
    "suffix37.py": "dd375e81748253b11cb84a974663b821e2aa5efa804763c85b08fe90d3335aeb",
    "terminal.py": "df9781137b18e8b546d705dd6764a18a43cf78590ac02e5f645b41f8a52b58a0",
    "tlv.py": "40253e132f947245bd8fa10078cd6672e3db943312e7b682aee0b2485d3ea92b",
    "translation40.py": "d9b9924aa247a2520e3393b3acd8f38ad57f12461b6600083c97690edf43f249",
    "trim36.py": "d3990100b0483e31d71e9ef41228c1fd8036b9d93bb6a047932f4748d40902f2",
    "tuned.py": "a5ab338be91c22797724c864b87b2347bf4df6e89ab0328c59eb2857c6900dd3",
    "vault38.py": "25aaa1d4a57fd3d6b7c1e0894b231764d7b627bf204fe0b3a145a8f5c140424e",
    "verify.py": "8868bf0cf2420fefee5df73a9b85274d5baeff7f48289b62a2b4f45fcb4d0877",
    "wide.py": "12b8c20bdc607c910d21e7d9cbdeb513b806ce42c2ca6535419e9b9a1c88b9f1",
    "wide40.py": "1caf37d0d9bb02f05de9240f094a50b23749344b97ede0aab3897374e678c38d",
    "wideproof.py": "eafa5304d21ed3df3fc6de550a2ece74c99d86571ff4224c9b358decc285d634"
}
EXPECTED = [
    "ceil_le_iff",
    "ceil_covers",
    "rounding_gap",
    "floor_shortfall",
    "intermediate_fits",
    "accepted",
    "no_authority",
    "rejected_unchanged",
    "conservation",
    "no_orphaned_assets",
    "backing_preserved",
    "witness",
    "different_burn_iff",
    "redeem_maximal",
    "later_payout",
    "insufficient_shares"
]
PINS = {
    "Vault.lean": "b24a327ced17f4702a6211057172248f1344eaa23815061d843d2ae7853e49ca",
    "fixtures/ceil.root": "2e9a5b7c75a1c00a63bb8e846db1977faf5ce473001241aff3a45582cf1746ea",
    "fixtures/ceil.so.b64": "ef664f78814311fa2f36097dc28e859ab8c606cf136b3de8e2deaef42b459dfd",
    "fixtures/floor.root": "dadb47e256b31e0130342ef953923c80743929798c4fe182356d7b6b63c2ee3c",
    "fixtures/floor.so.b64": "cca9e85599be70486590a0c0b30a5c5fa3e1a3faa25f8a180e9d8563248b3c0d",
    "replay.mjs": "344d6dfc8442c7d5c9b4e337a4b4dd14267b1152e78b3d2ba114a2b5ce211bbd"
}
TOTALS = dict(cases=10029, sameSuccess=5350, sameRejection=1130,
              differentState=2858, ceilOnly=345, floorOnly=346)


def check(ok, reason):
    if not ok:
        raise SystemExit("Stopped. " + reason)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def run(*cmd, capture=False, cwd=CORE):
    result = sp.run(cmd, cwd=cwd, check=True, text=True,
                    stdout=sp.PIPE if capture else None)
    return result.stdout


def inputs():
    check((CORE / "lean-toolchain").read_text().strip() == "leanprover/lean4:v4.14.0",
          "Run inside the original Core toolchain.")
    for name, digest in PINS.items():
        p = HERE / name
        check(p.resolve() == p and sha(p.read_bytes()) == digest, "Review file pin " + name)


def rebuild(tmp, local):
    source = tmp / "compiler"
    if not local:
        source.mkdir()
        run("git", "init", "-q", cwd=source)
        run("git", "fetch", "-q", "--depth=1",
            "https://github.com/SrMessiSOL/rootbit-tools.git", REV, cwd=source)
        check(run("git", "rev-parse", "FETCH_HEAD", cwd=source, capture=True).strip() == REV,
              "Rootbit revision")
        run("git", "checkout", "-q", "--detach", "FETCH_HEAD", cwd=source)
    else:
        source = local.resolve()
    # Copy only reviewed Python modules into a clean directory. Ignore any local caches.
    target = tmp / "checked" / "rb"
    target.mkdir(parents=True)
    for name, digest in COMPILER.items():
        raw = (source / "rb" / name).read_bytes()
        check(sha(raw) == digest, "Compiler source " + name)
        (target / name).write_bytes(raw)
    sys.path.insert(0, str(target.parent))
    from rb import compiler, ir
    for name in ("ceil", "floor"):
        src = (HERE / "fixtures" / (name + ".root")).read_text()
        built = bytes(compiler.compile_program(ir.encode(src))[0])
        saved = base64.b64decode((HERE / "fixtures" / (name + ".so.b64")).read_bytes().strip(), validate=True)
        check(built == saved, name + " ELF mismatch")
        print("Rebuilt", name, len(saved), "bytes", sha(saved), flush=True)


def prove(out):
    version = run("lean", "--version", capture=True).strip()
    check("version 4.14.0," in version, "Expected Lean 4.14.0 from the Core root.")
    text = run("lean", "solana/vault/Vault.lean", capture=True)
    (out / "lean.log").write_text(text)
    print(text, flush=True)
    rows = re.findall(r"^'Mycelium\.Vault\.(\w+)' (?:depends on axioms: \[([^\]]*)\]|does not depend on any axioms)$", text, re.M)
    check([x for x, _ in rows] == EXPECTED and len(set(EXPECTED)) == 16, "Proof list changed")
    proofs = {n: ([] if not deps else deps.split(", ")) for n, deps in rows}
    for n, deps in proofs.items():
        check(set(deps) <= {"propext", "Quot.sound", "Classical.choice"}, "Unexpected axiom in " + n)
    return version, proofs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compiler", type=Path, help="Local Rootbit 4.0.0 tree containing rb/")
    parser.add_argument("--output", type=Path, help="New directory for all evidence")
    args = parser.parse_args()
    inputs()
    if args.output:
        out = args.output.resolve()
        out.mkdir(parents=True)
    else:
        parent = CORE / "reports"
        parent.mkdir(exist_ok=True)
        out = Path(tempfile.mkdtemp(prefix="vault-", dir=parent))
    print("Evidence directory", out, flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        rebuild(Path(tmp), args.compiler)
    version, proofs = prove(out)
    check(run("node", "-p", "process.versions.node.split('.')[0]", capture=True).strip()=="24",
          "Expected Node 24")
    run("node", "solana/vault/replay.mjs", str(out / "replay.json"))
    data = json.loads((out / "replay.json").read_text())
    check(data["counts"] == TOTALS, "Case counts changed. Inspect the replay.")
    inputs()
    receipt = dict(lean=version, proofs=proofs, rootbitRevision=REV, files=PINS,
                   replaySha256=sha((out / "replay.json").read_bytes()),
                   verifierSha256=sha(Path(__file__).read_bytes()),
                   binaryEquivalenceProved=False, ledgerOnly=True, signatureVerification=True)
    (out / "proofs.json").write_text(json.dumps(receipt, indent=2)+"\n")
    summary = (
        "### Mycelium vault rounding fixture\n\n"
        f"Lean checked {len(proofs)} model theorems. LiteSVM ran {TOTALS['cases']:,} signed pairs plus a two-step sequence.\n\n"
        "The floor variant is an intentional regression. Both implementations paid 3 units initially.\n\n"
        "| After redeeming the user's remaining shares | Total paid | Remaining assets |\n"
        "|---|---:|---:|\n")
    for name, legs in data["sequence"].items():
        assets, _, _, paid = legs["redeemAllOwned"]["next"]
        summary += f"| {name} | {paid} | {assets} |\n"
    summary += ("\nAccounting fixture only. No SPL transfers, live balances, or compiler equivalence claim.\n")
    (out / "summary.md").write_text(summary)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(summary)
    print(summary, flush=True)
    print("PASS · vault ·", out, flush=True)


if __name__ == "__main__":
    main()
