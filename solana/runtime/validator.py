"""Extract only the release validator after verifying the archive. No PATH changes."""
from pathlib import Path
import hashlib, os, platform, shutil, subprocess, sys, tarfile, tempfile
assets = {
    ('Linux','x86_64'): ('x86_64-unknown-linux-gnu','1f5eb13bcf3694dbd3cf634602aee5edcf8eab519acac75778391c979c3002b0'),
    ('Darwin','arm64'): ('aarch64-apple-darwin','7552be74cd4eee431de953b8f0761ef3c14bde40c4eadc9d0254d37254144dbd'),
    ('Darwin','x86_64'): ('x86_64-apple-darwin','88ce81f9b6713f56fae403ccde06e47204746a2d057f4b1d721ce94f1f2328f7'),
}
target, digest = assets[(platform.system(),platform.machine())]
url = 'https://github.com/anza-xyz/agave/releases/download/v4.2.0/solana-release-'+target+'.tar.bz2'
cache = Path(sys.argv[1]).expanduser().resolve() / ('agave-4.2.0-'+target)
cache.mkdir(parents=True,exist_ok=True)
archive = cache/'release.tar.bz2'
with tempfile.TemporaryDirectory(dir=cache) as temp:
    src = archive if archive.exists() else Path(temp)/'release.tar.bz2'
    if not src.exists():
        subprocess.run(['curl','-q','-fLsS','--retry','3','--proto','=https','--max-time','600',url,'-o',src],check=True)
    h=hashlib.sha256()
    with src.open('rb') as f:
        for b in iter(lambda: f.read(1024*1024),b''): h.update(b)
    if h.hexdigest()!=digest: sys.exit('Wrong Agave archive checksum. Inspect '+str(src))
    with tarfile.open(src,'r|bz2') as tar:
        for m in tar:
            if m.name=='solana-release/bin/solana-test-validator' and m.isfile():
                dest=Path(temp)/'solana-test-validator'
                with tar.extractfile(m) as data, dest.open('xb') as f: shutil.copyfileobj(data,f)
                dest.chmod(0o700)
                dest.replace(cache/dest.name)
                break
        else: sys.exit('Missing validator binary')
    if src!=archive: src.replace(archive)
print(cache/'solana-test-validator')
