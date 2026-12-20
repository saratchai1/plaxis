"""Read already-computed soil node tables through licensed PLAXIS Output. No project writes."""
import argparse
import getpass
import json
import math
import sys


def extract(g, phase_id, dimension):
    if dimension not in ('2D','3D'):
        raise ValueError('Expected 2D or 3D')
    phases = [p for p in g.Phases[:] if p.Identification.value == phase_id]
    if len(phases) != 1:
        raise ValueError('Expected exactly one matching Output phase')
    names = ('X','Y','Ux','Uy') if dimension == '2D' else ('X','Y','Z','Ux','Uy','Uz')
    columns = [list(g.getresults(phases[0], getattr(g.ResultTypes.Soil, key), 'Node')) for key in names]
    if not columns[0] or any(type(v) not in (int,float) or not math.isfinite(v) for col in columns for v in col):
        raise ValueError('Invalid node results')
    rows = [dict(zip(names, values)) for values in zip(*columns, strict=True)]
    if dimension == '2D':
        for row in rows:
            row['sectionZ'] = 0  # explicitly declared local plane, never a computed DOF
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('dimension', choices=['2D','3D'])
    ap.add_argument('phase')
    ap.add_argument('--port', type=int, required=True)
    args = ap.parse_args()
    if not 0 < args.port <= 65535 or not args.phase.strip():
        ap.error('Provide the Output port and exact phase Identification')
    from plxscripting.easy import new_server
    password = getpass.getpass('Local PLAXIS Output password: ')
    if not password:
        raise ValueError('Password required')
    server, g = new_server('localhost', args.port, password=password)
    try:
        rows = extract(g, args.phase, args.dimension)
    finally:
        server.close()
    print(json.dumps(rows, allow_nan=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        # Third-party exceptions can contain connection secrets or project paths.
        print(f'Output extraction blocked ({type(exc).__name__}). Check wrapper, phase and version.', file=sys.stderr)
        sys.exit(2)
