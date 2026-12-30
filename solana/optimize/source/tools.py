"""Fetch a pinned Anza toolchain into a private folder. No system install."""
import hashlib,os,platform,subprocess,sys,tempfile
from pathlib import Path

HASHES={
    "linux-aarch64": "f2f31c9325cb2d00244df23b4a1a0904e51819cec49d39235a3ed3ee2320375d",
    "linux-x86_64": "b0f7af104adf726fff2a6a09ea2eb2f2d2965c92295f4d7388c08d140e0c2b00",
    "osx-aarch64": "48c32c2ec3ac3729b5caf1fdd6c4145496125edf043b2662b0586bfbc932b34a",
    "osx-x86_64": "e6f6231b149e64ad6cc12605d0f993405ce55862aa44406c023563159f8c3caf",
}
def install(cache):
    os.umask(0o077)
    arch={"arm64":"aarch64","aarch64":"aarch64","x86_64":"x86_64"}.get(platform.machine(),"")
    key={"Darwin":"osx","Linux":"linux"}.get(platform.system(),"")+"-"+arch
    if key not in HASHES:raise SystemExit("Supported on macOS and Linux, x86_64 or ARM64.")
    tag="v1.57"
    dest=cache/(tag+"-"+key)
    cache.mkdir(parents=True,exist_ok=True)
    if not dest.exists():
        url="https://github.com/anza-xyz/platform-tools/releases/download/"+tag+"/platform-tools-"+key+".tar.bz2"
        with tempfile.TemporaryDirectory(dir=cache) as temp:
            folder=Path(temp)
            archive=folder/"tools.tar.bz2"
            print("Downloading Anza platform tools",tag,key,flush=True)
            subprocess.run(["curl","--fail","--location","--proto","=https","--proto-redir","=https","--retry","2","--connect-timeout","30","--max-time","1800","--output",str(archive),url],check=True)
            digest=hashlib.sha256()
            with archive.open("rb") as f:
                for chunk in iter(lambda:f.read(1024*1024),b""):digest.update(chunk)
            if digest.hexdigest()!=HASHES[key]:raise SystemExit("Toolchain checksum mismatch.")
            print("SHA-256 matched. Extracting locally.",flush=True)
            staging=folder/"tools"
            staging.mkdir()
            subprocess.run(["tar","-xjf",str(archive),"-C",str(staging)],check=True)
            (staging/".verified-archive").write_text(HASHES[key])
            staging.rename(dest)
    if (dest/".verified-archive").read_text()!=HASHES[key]:raise SystemExit("Unexpected cache receipt.")
    for name in ("rust/bin/cargo","rust/bin/rustc","llvm/bin/llvm-objcopy"):
        if not os.access(dest/name,os.X_OK):raise SystemExit("Incomplete tools in "+str(dest))
    return dest

if __name__=="__main__":
    if len(sys.argv)!=2:raise SystemExit("Expected cache folder")
    print(install(Path(sys.argv[1]).expanduser().resolve()))
