import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from interchange.import_results import normalize, records, ROOT
from interchange.plaxis_output import extract
from interchange.crosscheck import compare

DIR = ROOT/'interchange'
SHA = '1'*64
TARGET = dict(quantity='verticalDisplacement', sampleId='crest', sampling='node', basis='total')
ID = dict(mode='synthetic-fixture', caseId='dry', phaseId='step', datum='local', modelManifestSha256=SHA)
PLAN = dict(ID, schema='geotechnical-comparison-plan/1', id='check', criteriaOwner='QA',
            coordinateToleranceM=.0001, targets=[dict(TARGET, unit='m', locationM=[1,4,2],
                                                    absoluteTolerance=.0001, relativeTolerance=.01)])
META = dict(ID, schema='geoflow.import/1', lengthUnit='mm', axes=[1,3,2], coordinates=['x','y','z'],
            run=dict(software='Synthetic test', version='1', converged=True, elementType='Tet10',elementCount=10,
                     convergenceEvidence='Contract fixture',nativeModelSha256=SHA),
            samples=[dict(TARGET,row=0,field='Uz',sign=1,unit='mm')])
CSV = b'x,y,z,Uz\n1000,2000,4000,-12\n'
VTK = b"""# vtk DataFile Version 3.0
Test point
ASCII
DATASET POLYDATA
POINTS 1 float
1000 2000 4000
POINT_DATA 1
VECTORS U float
0 0 -12
"""
VTU = b"""<VTKFile type="UnstructuredGrid"><UnstructuredGrid><Piece NumberOfPoints="1" NumberOfCells="0">
<Points><DataArray format="ascii" NumberOfComponents="3">1000 2000 4000</DataArray></Points>
<PointData><DataArray Name="Uz" format="ascii">-12</DataArray></PointData>
</Piece></UnstructuredGrid></VTKFile>"""


class InterchangeTests(unittest.TestCase):
    def test_tabular(self):
        formats = [('.csv',CSV),('.tsv',CSV.replace(b',',b'\t')),
                   ('.json',b'[{"x":1000,"y":2000,"z":4000,"Uz":-12}]'),('.vtu',VTU)]
        for suffix, raw in formats:
            result = normalize(PLAN, META, raw, suffix)
            self.assertEqual(result['values'][0]['value'], -.012)
            self.assertEqual(result['run']['rawExportSha256'], hashlib.sha256(raw).hexdigest())

    def test_legacy_vtk_component(self):
        meta = dict(META,samples=[dict(META['samples'][0],field='U',component=2)])
        self.assertEqual(normalize(PLAN,meta,VTK,'.vtk')['values'][0]['value'], -.012)

    def test_reject_unsafe_or_ambiguous(self):
        for suffix, raw in [('.vtu',b'<!DOCTYPE attack>'+VTU),('.vtk',VTK.replace(b'ASCII',b'BINARY')),
                            ('.vtu',VTU.replace(b'ascii',b'binary')),('.json',b'[{"x":4,"x":0}]'),
                            ('.csv',b'x,x\n1,2'),('.tsv',b'x\ty\n1')]:
            with self.assertRaises(ValueError):
                records(raw,suffix)

    def test_reject_bad_mapping(self):
        for meta in [dict(META,axes=[1,2,3]),dict(META,axes=[1,2,2]),dict(META,phaseId='alternate'),
                     dict(META,run=dict(META['run'],converged=False)),
                     dict(META,samples=[dict(META['samples'][0],unit='kPa')])]:
            with self.assertRaises((ValueError,KeyError)):
                normalize(PLAN,meta,CSV,'.csv')

    def test_import_cli(self):
        with TemporaryDirectory() as tmp:
            paths = [Path(tmp)/f for f in ['plan.json','meta.json','source.csv']]
            for p,data in zip(paths,[json.dumps(PLAN).encode(),json.dumps(META).encode(),CSV]):
                p.write_bytes(data)
            value = subprocess.check_output([sys.executable,DIR/'import_results.py',*paths])
            self.assertEqual(json.loads(value)['values'][0]['value'], -.012)

    def test_comparator(self):
        identity = dict(ID,mode='cross-solver')
        plan = dict(PLAN,**identity)
        a = normalize(plan,dict(META,**identity),CSV,'.csv')
        b = normalize(plan,dict(META,**identity),CSV.replace(b'-12',b'-12.04'),'.csv')
        js = '''import {compareResults} from "./scripts/compare-geotechnical-results.mjs";
import {readFileSync} from "node:fs";
try { console.log(JSON.stringify(compareResults(...JSON.parse(readFileSync(0,"utf8"))))); }
catch { process.exitCode=2; }'''
        def execute():
            return subprocess.run(['node','--input-type=module','-e',js], cwd=ROOT,
                                  input=json.dumps([plan,a,b]),text=True,capture_output=True)
        self.assertEqual(execute().returncode,2)
        b['run']['software']='Second test solver'
        self.assertEqual(json.loads(execute().stdout)['counts']['outsideTolerance'],0)
        b['values'][0]['value']=-.015
        self.assertEqual(json.loads(execute().stdout)['counts']['outsideTolerance'],1)

    def test_scenario_and_structure_metrics(self):
        for quantity, unit, sampling in [('solverRuntime','s','scenario'),('peakMemory','MiB','scenario'),
                                          ('factorOfSafety','1','scenario'),('axialForce','kN','section'),
                                          ('settlement','m','areaAverage')]:
            item = dict(TARGET,quantity=quantity,sampling=sampling)
            if sampling=='areaAverage':
                item['supportSetSha256']=SHA
            else:
                item['samplingSpecSha256']=SHA
            target=dict(item,unit=unit,absoluteTolerance=.1,relativeTolerance=0)
            if sampling=='section':
                target['locationM']=[1,4,2]
            plan=dict(PLAN,targets=[target])
            meta=dict(META,samples=[dict(item,row=0,field='test',unit=unit,sign=1)])
            data=normalize(plan,meta,CSV.replace(b'Uz',b'test').replace(b'-12',b'12'),'.csv')
            subprocess.run(['node',DIR/'validate.mjs'],input=json.dumps([plan,data]),text=True,check=True)

    def test_plaxis_readonly_contract(self):
        names=['X','Y','Z','Ux','Uy','Uz']
        phase=SimpleNamespace(Identification=SimpleNamespace(value='service'))
        g=SimpleNamespace(Phases=[phase],ResultTypes=SimpleNamespace(Soil=SimpleNamespace(**dict(zip(names,names)))),
                          getresults=lambda phase,key,kind:[1,2])
        self.assertEqual(extract(g,'service','2D')[1]['sectionZ'],0)
        self.assertEqual(extract(g,'service','3D')[1]['Uz'],2)
        g.Phases.append(phase)
        with self.assertRaises(ValueError):
            extract(g,'service','3D')

    def test_independent_column(self):
        result=compare()
        self.assertLess(result['maxAbsoluteDifference_m'],2e-5)
        self.assertLess(abs(result['finalRelativeDifference']),1e-5)
        self.assertEqual(len(result['signedDifference_m']),11)


if __name__=='__main__':
    unittest.main()
