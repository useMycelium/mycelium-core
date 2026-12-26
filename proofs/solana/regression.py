"""Exercise an actual semantic regression without editing the repository."""
from pathlib import Path
import json, shutil, sys, tempfile, subprocess
sys.path.insert(0, str(Path(__file__).resolve().parent))
from rebuild import HERE, tools, require, payload

with tempfile.TemporaryDirectory() as directory:
    tmp = Path(directory)
    copies = tmp/'proofs/solana/fixtures'
    shutil.copytree(HERE/'fixtures',copies)
    f = copies/'limits.rt'
    text = f.read_text()
    require(text.count('if credit < floor')==1, 'Expected original equality check')
    f.write_text(text.replace('if credit < floor','if credit <= floor'))
    build = tools(tmp)
    obj = payload(build((copies/'limits.root').read_bytes(), f.read_bytes()))
    data = copies/'limits.json'
    data.write_text(json.dumps(obj,indent=2)+'\n')
    result = subprocess.run([sys.executable,'-I','-B',HERE/'check.py',tmp,
                             '--out',tmp/'rejected'],capture_output=True,text=True)
    expected = 'limitsrattle [1, 1, 1, 1] expected status 0, write 1, observed status 200, no write'
    require(result.returncode!=0 and expected in result.stderr and not (tmp/'rejected').exists(),
            'Regression check failed. '+result.stderr[:500])
    print(expected,flush=True)
    if len(sys.argv)>1:
        subprocess.run(['node',HERE/'replay.mjs',sys.argv[1],data],check=True)
