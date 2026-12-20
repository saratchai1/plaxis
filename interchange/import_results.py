"""Normalize reviewed point samples without assuming vendor units or conventions."""
import argparse
import csv
import hashlib
import io
import json
import math
from pathlib import Path
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
CONVENTIONS = dict(coordinateAxes='X-landward/Y-up/Z-longitudinal',
                   displacementSign='positive-along-axis', stressSign='tension-positive',
                   porePressureSign='compression-positive', reactionSign='support-on-domain-positive-along-axis')
UNITS = {'m': {'m': 1, 'mm': .001, 'cm': .01},
         'kPa': {'Pa': .001, 'kPa': 1, 'MPa': 1000},
         'kN': {'N': .001, 'kN': 1, 'MN': 1000},
         's': {'s': 1, 'ms': .001}, 'MiB': {'MiB': 1, 'bytes': 2**-20}, '1': {'1': 1}}


def check(ok, message):
    if not ok:
        raise ValueError(message)


def number(raw):
    check(type(raw) in (int, float, str), 'Expected scalar')
    value = float(raw)
    check(math.isfinite(value), 'Non-finite sample')
    return value


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs), 'Duplicate field')
    return obj


def vtk_points(text):
    """Legacy ASCII subset for POINT_DATA scalar and vector fields."""
    lines = text.splitlines()
    check(lines[0].startswith('# vtk DataFile') and lines[2].strip() == 'ASCII', 'Expected ASCII legacy VTK')
    tokens = ' '.join(lines[3:]).split()
    start = tokens.index('POINTS')
    n = int(tokens[start+1])
    offset = start + 3
    check(0 < n <= 500000 and len(tokens) >= offset+3*n, 'Invalid point count')
    points = [dict(zip('xyz', tokens[i:i+3])) for i in range(offset, offset+3*n, 3)]
    i = tokens.index('POINT_DATA', offset+3*n)
    check(int(tokens[i+1]) == n, 'Point data count mismatch')
    i += 2
    while i < len(tokens):
        kind, field, _ = tokens[i:i+3]
        i += 3
        if kind == 'SCALARS':
            if tokens[i] != 'LOOKUP_TABLE':
                check(tokens[i] == '1', 'Expected scalar field')
                i += 1
            check(tokens[i:i+2] == ['LOOKUP_TABLE', 'default'], 'Invalid lookup table')
            i += 2
        else:
            check(kind == 'VECTORS', 'Only POINT_DATA scalars and vectors supported')
        count = 3 if kind == 'VECTORS' else 1
        check(field not in points[0] and len(tokens) >= i+n*count, 'Invalid field')
        for p in points:
            p[field] = tokens[i:i+count] if count > 1 else tokens[i]
            i += count
    return points


def vtu_points(text):
    check('<!' not in text, 'XML declarations, DTDs and embedded data not supported')
    root = ET.fromstring(text)
    pieces = root.findall('./UnstructuredGrid/Piece')
    check(root.get('type') == 'UnstructuredGrid' and len(pieces) == 1 and
          not root.get('compressor'), 'Expected single-piece ASCII VTU')
    piece = pieces[0]
    n = int(piece.attrib['NumberOfPoints'])
    check(0 < n <= 500000, 'Invalid point count')

    def rows(array, count):
        check(array.get('format', '').lower() == 'ascii' and 0 < count <= 9, 'Expected ASCII DataArray')
        v = (array.text or '').split()
        check(len(v) == count*n, 'DataArray length mismatch')
        return [v[i:i+count] if count > 1 else v[i] for i in range(0, len(v), count)]

    coords = piece.findall('./Points/DataArray')
    check(len(coords) == 1 and coords[0].get('NumberOfComponents') == '3', 'Invalid coordinates')
    points = [dict(zip('xyz', point)) for point in rows(coords[0], 3)]
    for array in piece.findall('./PointData/DataArray'):
        field = array.attrib['Name']
        check(field not in points[0], 'Duplicate point data field')
        for point, value in zip(points, rows(array, int(array.get('NumberOfComponents', '1')))):
            point[field] = value
    return points


def records(raw, suffix):
    text = raw.decode('utf-8-sig')
    if suffix == '.json':
        data = json.loads(text, object_pairs_hook=unique)
        check(isinstance(data, list) and all(isinstance(r, dict) for r in data), 'Expected JSON array of records')
        return data
    if suffix in ('.csv', '.tsv'):
        reader = csv.reader(io.StringIO(text), delimiter=',' if suffix == '.csv' else '\t', strict=True)
        fields = next(reader, [])
        check(fields and all(fields) and len(set(fields)) == len(fields), 'Invalid headers')
        return [dict(zip(fields, r, strict=True)) for r in reader]
    if suffix == '.vtk':
        return vtk_points(text)
    if suffix == '.vtu':
        return vtu_points(text)
    raise ValueError('Unsupported format')


def normalize(plan, meta, raw, suffix):
    rows = records(raw, suffix)
    check(isinstance(rows, list) and rows, "Missing result rows")
    check(meta['schema'] == 'geoflow.import/1', 'Unsupported mapping')
    check(meta['run']['converged'] is True, 'Convergence evidence required')
    identity = ('mode', 'caseId', 'phaseId', 'datum', 'modelManifestSha256')
    check(all(meta[k] == plan[k] for k in identity), 'Plan identity mismatch')
    axes = meta['axes']
    check(isinstance(axes, list) and len(axes) == 3 and
          all(type(a) is int for a in axes) and sorted(map(abs, axes)) == [1, 2, 3],
          'Expected signed permutation of coordinate fields')
    coords = meta['coordinates']
    check(isinstance(coords, list) and len(set(coords)) == len(coords) == 3, 'Expected three coordinate fields')
    scale = UNITS['m'][meta['lengthUnit']]
    check(len(meta['samples']) == len(plan['targets']), 'Sample count mismatch')
    values = []
    for item, target in zip(meta['samples'], plan['targets']):
        check(all(item[k] == target[k] for k in ('sampleId', 'quantity', 'basis', 'sampling')),
              'Mapping identity mismatch')
        for k in ('referencePhaseId', 'samplingSpecSha256', 'supportSetSha256'):
            check(item.get(k) == target.get(k), 'Reference or sampling mismatch')
        check(type(item['row']) is int and 0 <= item['row'] < len(rows), 'Invalid row index')
        row = rows[item['row']]
        sign = item['sign']
        check(type(sign) is int and sign in (-1, 1), 'Explicit sign required')
        source = row[item['field']]
        if isinstance(source, list):
            index = item['component']
            check(type(index) is int and 0 <= index < len(source), 'Invalid component')
            source = source[index]
        else:
            check('component' not in item, 'Scalar has no component index')
        value = sign * number(source) * UNITS[target['unit']][item['unit']]
        output = {k: v for k, v in target.items() if k not in ('absoluteTolerance', 'relativeTolerance')}
        if 'locationM' in target:
            point = [(1 if a > 0 else -1)*scale*number(row[coords[abs(a)-1]]) for a in axes]
            check(math.dist(point, target['locationM']) <= plan['coordinateToleranceM'], 'Coordinate mismatch')
            output['locationM'] = point
        output['value'] = value
        values.append(output)
    run = dict(meta['run'], rawExportSha256=hashlib.sha256(raw).hexdigest(),
               mappingSha256=hashlib.sha256(json.dumps(meta, sort_keys=True, allow_nan=False).encode()).hexdigest())
    return dict(schema='geotechnical-comparison-output/1', conventions=CONVENTIONS, run=run, values=values,
                **{k: meta[k] for k in identity})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('plan', 'mapping', 'export'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    plan, mapping = (json.loads(path.read_bytes(), object_pairs_hook=unique) for path in (args.plan, args.mapping))
    check(args.export.stat().st_size <= 64*2**20, 'Please export a smaller subset of samples')
    dataset = normalize(plan, mapping, args.export.read_bytes(), args.export.suffix.lower())
    # Validate the entire schema with the authoritative comparison code before emitting any dataset.
    subprocess.run(['node', ROOT/'interchange/validate.mjs'],
                   input=json.dumps([plan, dataset], allow_nan=False).encode(), check=True)
    print(json.dumps(dataset, indent=2, allow_nan=False))


if __name__ == '__main__':
    try:
        main()
    except (KeyError, ValueError, IndexError, TypeError, OSError, ET.ParseError, AttributeError, RecursionError,
            OverflowError, csv.Error, subprocess.CalledProcessError) as exc:
        print(f'Import rejected ({type(exc).__name__}): {exc}', file=sys.stderr)
        sys.exit(2)
