"""Build a pinned timelock in an isolated workspace and replay it with Core."""
import hashlib,json,os,subprocess as sp,sys,tarfile,tempfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
REV='dbda10716155e8a00ca2023d8660c32035bf17c4'
PREFIX='security/timelock/pinocchio/'
TOOLS=HERE.parents[1]/'optimize/source/tools.py'
def check(ok,message):
    if not ok: raise SystemExit(message)
def prepare(path):
    archive=path/'source.tar.gz'
    url='https://codeload.github.com/solana-foundation/program-examples/tar.gz/'+REV
    sp.run(['curl','-fsSL','--proto','=https','--proto-redir','=https','--retry','2','--max-time','240','-o',archive,url],check=True)
    pins=json.loads((HERE/'upstream.json').read_text())
    with tarfile.open(archive,'r:gz') as tar:
        for name,expected in pins.items():
            member=tar.getmember('program-examples-'+REV+'/'+name)
            check(member.isfile() and member.size<1000000,'Unexpected archive member')
            data=tar.extractfile(member).read()
            check(hashlib.sha256(data).hexdigest()==expected,'Source mismatch '+name)
            if name=='Cargo.lock':
                (path/'Cargo.lock.upstream').write_bytes(data)
                continue
            if name=='Cargo.toml':
                data=b'[workspace]\nmembers = ["program"]\n'+data[data.index(b'resolver = "2"'):]
            dest=path/name.removeprefix(PREFIX)
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(data)
    (path/'Cargo.lock').write_bytes((HERE/'Cargo.lock.pin').read_bytes())
def main():
    check(len(sys.argv)==2,'Expected new report directory')
    out=Path(sys.argv[1]).resolve()
    check(not out.exists(),'Output already exists')
    cache=Path.home()/'.cache/mycelium-tools'
    root=Path(sp.check_output([sys.executable,'-I',TOOLS,cache],text=True).splitlines()[-1])
    env=dict(os.environ,MYCELIUM_PLATFORM_TOOLS=str(root),PATH=str(root/'rust/bin')+os.pathsep+os.environ['PATH'],RUSTC=str(root/'rust/bin/rustc'))
    env['CARGO_HOME']=str(Path(os.environ.get('CARGO_HOME',Path.home()/'.cargo')).resolve())
    with tempfile.TemporaryDirectory(prefix='mycelium-timelock-') as tmp:
        path=Path(tmp)
        prepare(path)
        sp.run([root/'rust/bin/cargo','fetch','--locked','--manifest-path',path/'Cargo.toml'],cwd=tmp,env=env,check=True)
        sp.run(['node',HERE/'study.mjs',path/'program/Cargo.toml',out],cwd=tmp,env=env,check=True)
if __name__=='__main__':main()
