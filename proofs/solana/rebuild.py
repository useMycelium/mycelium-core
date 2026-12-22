"""Rebuild the six fixtures with pinned source compilers, or use a local compiler cache."""
import base64, hashlib, json, os, subprocess as sp, sys, tempfile
from pathlib import Path
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
ROOT = '8092811ec5bd1f22700fc9d43f4455c65f3aeee0'
RATTLE = '109dccc01e11351735b1d96b33fba8f4c6960118'
ZIP = '51c6d66ffa21fd761f13efe1af85a4a09c294510d9705498b17cd966c64dc93e'
TREE = 'f0b3b8efd9d0614cda23ac5d6ee62c4b15618734587a28be001d9571adfb6283'

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def read(root, path, limit=16384):
    p = root / path
    require(p.resolve() == p and p.is_file() and p.stat().st_size <= limit, 'Missing, linked or oversized '+str(path))
    return p.read_bytes()

def tools(tmp, cache=None):
    if cache:
        archive = cache/'compiler.zip'
        exe = cache/'compile_rt'
    else:
        archive = tmp/'compiler.zip'
        url = 'https://raw.githubusercontent.com/SrMessiSOL/rootbit/'+ROOT+'/docs/compiler.zip'
        if os.environ.get("MYCELIUM_ROOTBIT_ZIP"):
            archive.write_bytes(Path(os.environ["MYCELIUM_ROOTBIT_ZIP"]).read_bytes())
        else:
            with urlopen(url,timeout=45) as resp:
                archive.write_bytes(resp.read(4_000_000))
        src = tmp/'src'
        src.mkdir()
        local = os.environ.get('MYCELIUM_RATTLE_SRC')
        if local:
            src = Path(local).resolve()
        else:
            for args in [['init','-q'],['fetch','-q','--depth=1','https://github.com/RattleSolana/rattlec.git',RATTLE],['checkout','-q','--detach',RATTLE]]:
                sp.run(['git',*args],cwd=src,check=True,timeout=100)
            require(sp.check_output(['git','rev-parse','HEAD'],cwd=src).decode().strip()==RATTLE,'Unexpected rattlec HEAD')
        h = hashlib.sha256()
        for f in sorted((src/'compiler/src').glob('*.rs')):
            h.update(f.name.encode()+b'\0'+hashlib.sha256(f.read_bytes()).digest())
        require(h.hexdigest()==TREE,'Unexpected rattlec source tree')
        lib=tmp/'librattlec.rlib'
        exe=tmp/'compile_rt'
        sp.run(['rustc','--edition=2021','--crate-name=rattlec','--crate-type=rlib',src/'compiler/src/lib.rs','-o',lib],check=True,env=dict(os.environ,CARGO_PKG_VERSION='0.4.0'),timeout=180)
        sp.run(['rustc','--edition=2021',HERE/'compile_rt.rs','--extern','rattlec='+str(lib),'-o',exe],check=True,timeout=120)
    require(sha(archive.read_bytes())==ZIP,'Unexpected Rootbit archive')
    sys.path.insert(0,str(archive))
    from rb import ir,compiler
    def build(root,rt):
        raw = sp.run([exe,'build'],input=rt,capture_output=True,timeout=15,check=True).stdout.decode().split()
        require(len(raw)==4 and raw[:3]==['MYC1',RATTLE,'build'],'Unexpected rattlec output')
        return {'rootbit':bytes(compiler.compile_program(ir.encode(root.decode()))[0]),'rattle':bytes.fromhex(raw[3])}
    return build

def payload(blobs):
    return {name:{'base64':base64.b64encode(data).decode(),'sha256':sha(data)} for name,data in blobs.items()}
