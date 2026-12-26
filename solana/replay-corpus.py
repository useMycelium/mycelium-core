"""Replay the published LLVM SolanaBench artifacts with bounded VM lifetimes."""
import argparse, hashlib, json, pathlib, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
P = pathlib.Path
expected = '8c7579ec15383e80013f20dbbaad0f8c8249b6facb88c462cab5485616643812'
def checked(path, sha):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError('Wrong release input '+str(path))
    return data
def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kit', type=P, help='Path to benchmarks/solana with restored LLVM binaries')
    parser.add_argument('out', type=P, help='New CSV file')
    parser.add_argument('--workers', type=int, choices=[1,2], default=2)
    args = parser.parse_args()
    kit = args.kit.resolve()
    runner = checked(kit/'run.mjs','3ac99bf7520b9cc529b5982219245fef5cf943cd56046a93546969b7a109d04d').decode()
    manifest = checked(kit/'out/build.json','3c9099dc0708bf6bdeea7eb6d0d63e13fae0a60ff245a7cf94e9e82abc1181e3')
    ops = json.loads(manifest)['ops']
    if args.out.exists(): raise FileExistsError(str(args.out))
    with tempfile.TemporaryDirectory() as tmp:
        root = P(tmp)
        (root/'node_modules').symlink_to(P(__file__).resolve().parent/'node_modules',target_is_directory=True)
        (root/'out').mkdir()
        (root/'out/build.json').write_bytes(manifest)
        for op in ops:
            folder = root/'out'/op['name']
            folder.mkdir()
            for key, b in op['builds'].items():
                for name, field in [(key+'.so','sha256'),('calc.'+key,'source')]:
                    (folder/name).write_bytes(checked(kit/'out'/op['name']/name,b[field]))
        def run(i):
            d = root/str(i)
            d.mkdir()
            for name in ('out','node_modules'): (d/name).symlink_to(root/name,target_is_directory=True)
            script = runner.replace('of build.ops){','of build.ops.slice('+str(i)+','+str(i+1)+')){')
            if script == runner: raise ValueError('Missing workload loop')
            (d/'run.mjs').write_text(script)
            subprocess.run(['node','run.mjs','10000'],cwd=d,stdout=subprocess.DEVNULL,check=True)
            raw = (d/'observations.csv').read_bytes()
            if raw.count(b'\n') != 10015: raise ValueError('Incomplete '+ops[i]['name'])
            print('Checked',ops[i]['name'],flush=True)
            return raw if i == 0 else raw.split(b'\n',1)[1]
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            data = b''.join(pool.map(run,range(len(ops))))
        sha = hashlib.sha256(data).hexdigest()
        if sha != expected: raise ValueError('Replay digest mismatch '+sha)
        with args.out.open('xb') as f: f.write(data)
        print('48 workloads, 144 builds, 480672 rows matched',sha)
if __name__=='__main__': main()
