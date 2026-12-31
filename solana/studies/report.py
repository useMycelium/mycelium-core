"""Render verified study results. The report has no network dependencies."""
from pathlib import Path
import json,hashlib,sys
HERE=Path(__file__).resolve().parent
def read(p):
    return json.loads(p.read_bytes())
def render(root,names):
    payload={}
    for name in names:
        if name not in ('token','timelock'): raise ValueError('Unknown study')
        summary=read(root/name/'summary.json')
        if summary!=read(HERE/name/'reference.json'): raise ValueError('Study differs from its reference')
        if name=='token':
            raw=(root/name/'rows.json').read_bytes()
            if hashlib.sha256(raw).hexdigest()!=summary['rowsSHA256']: raise ValueError('Token rows changed')
            payload['token']=dict(summary=summary,rows=json.loads(raw))
        else:
            payload['lock']=summary
    if not payload: raise ValueError('Missing study')
    output=root/'index.html'
    with output.open('x',encoding='utf8') as f:
        f.write((HERE/'report.html').read_text().replace('__PAYLOAD__',json.dumps(payload,separators=(',',':')).replace('<',r'\u003c')))
    print('Report',output)
if __name__=='__main__':render(Path(sys.argv[1]).resolve(),sys.argv[2:])
