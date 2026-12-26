"""Prove the modeled results of three Rootbit/Rattle pairs. No wallet or RPC."""
import argparse, base64, json, os, re, struct, subprocess, sys, tempfile, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rebuild import HERE, ROOT, RATTLE, read, require, sha, tools, payload

RULES = ('limits', 'partial', 'whole')
LANGS = ('rootbit', 'rattle')
CLAIMS = ['limitsAgree','partialAgree','wholeAgree','rootbitExactChange',
          'rattleExactChange','bothSucceed','smallestShortfall']
ALLOWED = {'propext', 'Quot.sound', 'Classical.choice'}

def slots(blob):
    header = struct.unpack_from('<16sHHIQQQIHHHHHH', blob)
    magic, kind, machine, ver, entry, ph, _, flags, size, step, count = header[:11]
    require(magic[:7] == b'\x7fELF\x02\x01\x01' and
            (kind,machine,ver,entry,ph,flags,size,step) == (3,247,1,1<<32,64,3,64,56)
            and count in (1,2), 'Unexpected ELF or sBPF version')
    if count == 2:
        require(struct.unpack_from('<II',blob,ph) == (1,4), 'Unexpected data segment')
    kind, flags, pos, addr, phys, length, mem, align = struct.unpack_from(
        '<IIQQQQQQ', blob, ph+step*(count-1))
    require((kind, flags, addr, phys, mem, align)==(1,1,entry,entry,length,8)
            and ph+count*step <= pos and pos % 8 == 0 and pos+length <= len(blob)
            and 0 < length <= 128*8 and length%8 == 0, 'Unexpected code layout')
    return [w for w, in struct.iter_unpack('<Q',blob[pos:pos+length])]

def inputs(candidate, web, build):
    programs, records = {}, {}
    for rule in RULES:
        root, folder = candidate, 'proofs/solana/fixtures/'
        if web and rule == 'limits':
            root, folder = web, 'watch/rules/'
        def get(ext):
            return read(root, folder+rule+'.'+ext)
        root_src, rt_src = get('root'), get('rt')
        obj = json.loads(get('json'))
        blobs = {k:base64.b64decode(obj[k]['base64'],validate=True) for k in LANGS}
        require(obj == payload(blobs), rule+' invalid payload or checksum')
        if build:
            require(build(root_src,rt_src)==blobs,rule+' source rebuild differs from packaged bytes')
        for lang, blob in blobs.items():
            name = rule+lang
            programs[name] = slots(blob)
            records[name] = dict(elf_sha256=sha(blob),slots=len(programs[name]),
                source_sha256=sha(root_src if lang=='rootbit' else rt_src))
    return programs, records

def lean(args, cwd):
    cmd = [os.environ.get('MYCELIUM_TEST_LEAN','lean')]
    result = subprocess.run(cmd+args,cwd=cwd,text=True,stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT,timeout=180)
    if result.returncode:
        print(result.stdout[:3000], file=sys.stderr)
        raise ValueError('Lean did not verify this program')
    return result.stdout.strip()

def prove(tmp, programs):
    version = lean(['--version'],tmp)
    require(re.search(r'\bversion 4\.14\.0\b',version),'Expected Lean 4.14.0')
    src = (HERE/'model/Machine.lean').read_text()
    for name, words in programs.items():
        src += f'\ndef {name} : Code := fun pc => [\n'+',\n'.join(
            '  '+hex(w) for w in words)+'\n].getD pc 0\n'
    probe = src + (HERE/'model/Witness.lean').read_text()
    for name in programs:
        rule = next(rule for rule in RULES if name.startswith(rule))
        for data in ('1 1 1 1','2 1 2 0','1 1 1 0','0 0 0 0'):
            probe += f'#eval IO.println (witness "{name}" {name} {rule}Policy {data})\n'
    (tmp/'Probe.lean').write_text(probe)
    evaluations = ''.join(f'#eval run {n} 128 0 init\n' for n in programs)
    (tmp/'Raw.lean').write_text(src+evaluations)
    raw = lean(['-s','65536','Raw.lean'],tmp)
    trees = re.split(r'(?m)^Mycelium.Tree.test',raw)
    require(len(trees)==len(programs)+1 and not trees[0].strip(), 'Unsupported control flow')
    for name, tree in zip(programs, trees[1:]):
        tree = ' '.join(('Mycelium.Tree.test '+tree.strip()).split())
        require(re.fullmatch(r'[A-Za-z0-9. ()]+',tree) and 'fault' not in tree,
                name+' contains a fault or unsupported instruction')
        t = re.sub(r'Mycelium\.(Tree|Cmp|Atom)\.',r'\1.',tree)
        spec = name.replace('rootbit','').replace('rattle','')+'Policy'
        src += f"""
def {name}Tree : Tree := {t}
theorem {name}Decode : run {name} 128 0 init = {name}Tree := by rfl
theorem {name}Correct (a b c d : W) :
    execute {name} a b c d = {spec} a b c d := by
  unfold execute
  rw [{name}Decode]
  simp [observe, {name}Tree, atom, compareW, {spec}, exitPolicy, reject, pay]
  repeat' split
  all_goals first | rfl | (simp_all <;> bv_decide) | bv_decide
#print axioms {name}Correct
"""
    src += (HERE/'model/Claims.lean').read_text()
    (tmp/'Verified.lean').write_text(src)
    try:
        log = lean(['-s','65536','Verified.lean'],tmp)
    except ValueError:
        diagnosis = lean(['-s','65536','Probe.lean'],tmp)
        if diagnosis:
            print('Concrete model differences on diagnostic inputs:',file=sys.stderr)
            print(diagnosis,file=sys.stderr)
        raise
    deps = {}
    for line in log.splitlines():
        match = re.fullmatch(r"'Mycelium\.(\w+)' depends on axioms: \[([^\]]*)\]",line)
        require(match is not None,'Unexpected Lean output '+line[:160])
        name, axioms = match.groups()
        deps[name] = axioms.split(', ')
        require(set(deps[name]) <= ALLOWED, 'Unapproved proof dependency')
    require(list(deps)==[n+'Correct' for n in programs]+CLAIMS and len(log.splitlines())==13,
            'Incomplete proof dependency report')
    return version, deps, src, log

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('candidate',type=Path,nargs='?',default=HERE.parents[1])
    p.add_argument('--web',type=Path,help='Take limits artifacts and sources from this Watch checkout')
    p.add_argument('--out',type=Path,required=True,help='A new evidence directory')
    p.add_argument('--rebuild',action='store_true',help='Recompile and require byte equality')
    a=p.parse_args()
    require(not a.out.exists(),'Use a fresh output directory')
    t=time.monotonic()
    with tempfile.TemporaryDirectory() as work:
        tmp=Path(work)
        programs, records = inputs(a.candidate.resolve(),a.web.resolve() if a.web else None,
                                   tools(tmp) if a.rebuild else None)
        version, deps, src, log = prove(tmp,programs)
    mode = 'Rebuilt all six artifacts' if a.rebuild else 'Artifact check only. Sources were not rebuilt.'
    scope = 'Watch limits and Core withdrawals' if a.web else 'Core fixtures'
    report = dict(scope=scope,lean=version,rebuilt=a.rebuild,programs=records,
        toolchain_pins=dict(rootbit=ROOT,rattlec=RATTLE),dependencies=deps,
        proof_sha256=sha(src.encode()),elapsed_seconds=round(time.monotonic()-t,2),
        assumptions='One signed writable program-owned 8-byte account, 32-byte input, restricted sBPF model. Status and optional output write only.')
    summary=f"""## Mycelium · 13 claims checked in Lean 4.14.0

{scope} · {mode}

Rootbit and Rattle agree on each rule for every four-u64 input in the model.
The withdrawal versions have different outputs **exactly when**
`paused = 0` and `0 < available < request ≤ balance`.
For request 2, available 1, balance 2, paused 0, both return success. V1 writes 1 and V2 writes 0.

{report['assumptions']} No claim about deployed programs, timing or actual transfers.
"""
    a.out.mkdir(parents=True)
    for name,data in [('receipt.json',json.dumps(report,indent=2)+'\n'),('Verified.lean',src),
                      ('axioms.txt',log+'\n'),('summary.md',summary)]:
        (a.out/name).write_text(data)
    print(summary)

if __name__=='__main__':
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError) as err:
        sys.exit('Unproved. '+str(err))
