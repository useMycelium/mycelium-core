"""Compile trusted Crust sources with a pinned compiler. Uses Python 3.10+."""

import argparse
import base64
import hashlib
import io
from pathlib import Path
import sys
import tarfile
import tempfile
import urllib.request

REV = "f9087a724fdcc89e3e0cd7ee014b336be28b769a"
URL = "https://codeload.github.com/Solizardking/Crust/tar.gz/" + REV
HASH = "34c09c5d232f7bf9b9ef536a4cab24054f13187f88bfe50733228f201321082e"


def install(data, dest):
    if hashlib.sha256(data).hexdigest() != HASH:
        raise ValueError("Crust archive mismatch. No compiler code has run.")
    folder = dest / "compiler"
    folder.mkdir()
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for entry in archive:
            path = Path(entry.name)
            if (
                entry.isfile()
                and path.parent == Path("Crust-" + REV) / "compiler"
                and path.suffix == ".py"
            ):
                with (folder / path.name).open("xb") as out:
                    out.write(archive.extractfile(entry).read())
    sys.path.insert(0, str(dest))
    from compiler.program_sbpf import compile_program

    return compile_program


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--archive", type=Path, help="Optional local copy of the pinned tar.gz"
    )
    p.add_argument(
        "--verify",
        action="store_true",
        help="Compare each output with its adjacent .so.b64 or .b64 fixture",
    )
    p.add_argument("--out", type=Path, help="New directory for compiled programs")
    p.add_argument("sources", type=Path, nargs="+")
    args = p.parse_args()
    if not args.verify and not args.out:
        p.error("Specify --verify or --out NEW_DIR")
    if sys.version_info < (3, 10):
        p.error("Use Python 3.10+")
    if len(set(f.stem for f in args.sources)) != len(args.sources):
        p.error("Duplicate output names")
    if any(f.suffix != ".crust" or not f.is_file() for f in args.sources):
        p.error("Supply .crust source files")
    if args.out and args.out.exists():
        p.error("Use a fresh output directory")
    if args.archive:
        data = args.archive.read_bytes()
    else:
        with urllib.request.urlopen(URL, timeout=90) as response:
            data = response.read(64 * 1024 * 1024)
    with tempfile.TemporaryDirectory() as tmp:
        build = install(data, Path(tmp))
        outputs = {}
        for file in args.sources:
            program = build(file.read_text(encoding="utf8"))
            if not program.program.standalone:
                raise ValueError("Expected the standalone Solana ABI")
            if args.verify:
                pin = file.with_suffix(".so.b64")
                if not pin.exists():
                    pin = file.with_suffix(".b64")
                if program.elf != base64.b64decode(
                    pin.read_text().strip(), validate=True
                ):
                    raise ValueError("Fixture differs: " + file.name)
            outputs[file.stem] = program.elf
            print(
                file.name,
                len(program.elf),
                "bytes",
                hashlib.sha256(program.elf).hexdigest(),
            )
        if args.out:
            args.out.mkdir(parents=True)
            for name, elf in outputs.items():
                with (args.out / (name + ".so")).open("xb") as f:
                    f.write(elf)
    print(
        len(outputs),
        "Crust standalone programs",
        "matched" if args.verify else "compiled",
    )


if __name__ == "__main__":
    main()
