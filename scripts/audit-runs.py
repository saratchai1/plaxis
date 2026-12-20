"""Verify the local evidence chain. Use after both full runs, never in a solver image."""
from pathlib import Path
from datetime import datetime
import hashlib
import json

root = Path(__file__).resolve().parents[1]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(name):
    return json.loads((root / 'reports' / name).read_text())


catalog = read('benchmark-readiness.json')
runs = []
for file in ['benchmark-summary.json', 'benchmark-isolated.json']:
    report = read(file)
    require(report['commit'] == catalog['commit'], 'Benchmark mismatch')
    stamp = datetime.fromisoformat(report['timestamp']).strftime('%Y%m%dT%H%M%S.%fZ')
    folder = root / 'runs' / 'bench' / stamp
    tasks = {}
    for task in report['tasks']:
        slug = task['id']
        require(slug not in tasks and task['status']=='GRADED', slug)
        case = folder / slug
        out = case / 'output'
        evidence = json.loads((out / 'evidence.json').read_text())
        for path, h in evidence['inputs'].items():
            require(digest(case / 'public' / path)==h, slug+' source')
        for path, h in evidence['sourceSha256'].items():
            require(digest(root / 'numerical' / path)==h, slug+' implementation '+path)
        require(evidence['converged'] is True and evidence['task']==slug,slug)
        answer = out / 'answer.json'
        require(digest(answer)==task['submission_sha256'],slug+' submission')
        require(json.loads(answer.read_text())['quantities']==evidence['refinement'][-1]['quantities'],slug+' extraction')
        for r in evidence['refinement']:
            require(0 <= r['relativeResidual'] <= 1e-5 and r['elements'] > 0 and r['dofs'] > 0,slug)
            if 'fields' in r:
                f = r['fields']
                require(digest(out/f['file'])==f['sha256'],slug+' fields')
        tasks[slug] = task['submission_sha256'],task['score']
    require(len(tasks)==54 and tasks.keys()=={t['id'] for t in catalog['tasks']},file)
    runs.append(tasks)
    print(file,len(tasks),'evidence chains verified')
require(runs[0]==runs[1],'Container and development answers or grades differ')
print('54 identical submission hashes and numeric scores')
