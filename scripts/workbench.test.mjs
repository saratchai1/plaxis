import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdvancedProject} from '../web/soil3d/advanced-project.mjs';
import {buildAdvancedMesh} from '../web/soil3d/advanced-fem.mjs';
import {meshStations, sectionFaces} from '../web/soil3d/advanced-viewer.mjs';
import {buildEnglishReport} from '../web/soil3d/advanced-report.mjs';

for (const elementType of ['tet4','tet10']) {
  test(elementType+' sections cover bank exactly once including at internal stations', () => {
    const p = createAdvancedProject();
    p.analysis = {...p.analysis,elementType,mesh:'coarse'};
    const mesh = buildAdvancedMesh(p);
    const stations = meshStations(mesh);
    assert.ok(stations.length>2);
    for (const z of stations) {
      const faces = sectionFaces(mesh,z);
      let area=0;
      for (const f of faces) {
        const nodes = f.quadraticNodes || f.nodes;
        assert.equal(nodes.length,elementType==='tet10'?6:3);
        for (const i of nodes) {
          assert.equal(mesh.nodes[i][2],z);
          assert.ok(mesh.elements[f.element].includes(i));
        }
        const [a,b,c] = f.nodes.map(i=>mesh.nodes[i]);
        area += .5*Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]));
        if (f.quadraticNodes) for (let i=0;i<3;i++) {
          const mid = mesh.nodes[nodes[3+i]];
          for (let k=0;k<3;k++) assert.ok(Math.abs(mid[k]-(mesh.nodes[nodes[i]][k]+mesh.nodes[nodes[(i+1)%3]][k])/2)<1e-9);
        }
      }
      assert.ok(Math.abs(area*p.geometry.segmentLength - mesh.quality.expectedVolume)<1e-7);
    }
  });
}
test('English calculation sheet escapes inputs, rejects incomplete solver evidence',()=>{
  const project=createAdvancedProject();
  project.name='<script>throw 1</script>';
  const html=buildEnglishReport({project});
  assert.ok(html.includes('&lt;script&gt;') && !html.includes(project.name));
  assert.ok(html.includes('Input review only'));
  assert.throws(()=>buildEnglishReport({project,result:{cases:[]}}));
});

import {boreHeader,structureHeader,boreholes,profileProject,sectionRegister} from '../web/site-records.mjs';
import {readFileSync} from 'node:fs';
const data = boreHeader+'\nTEST,Example,Local,Trial-MSL,BH1,100,200,101,0,2,sand-fill\nTEST,Example,Local,Trial-MSL,BH1,100,200,101,2,23,cl-hard';
test('TEAMG borelog import preserves datum and converts depths independently',()=>{
  assert.equal(readFileSync(new URL('../teamg/templates/borelogs.csv',import.meta.url),'utf8').trim(),boreHeader);
  const csv = data.replace('easting_m','easting_ft').replace('base_depth_m','base_depth_mm').replace(',0,2,',',0,2000,').replace(',2,23,',',2,23000,');
  const hole=[...boreholes(csv).values()][0];
  assert.equal(hole[1].base_m,78);
  assert.equal(hole[0].easting_m,30.48);
  const p=createAdvancedProject();
  assert.throws(()=>profileProject(p,hole,['sand-fill','cl-hard'],'different'));
  const trial=profileProject(p,hole,['sand-fill','cl-hard'],'Trial-MSL');
  assert.deepEqual(trial.layers.map(l=>l.bottomElevation),[99,78]);
  assert.equal(buildAdvancedMesh(trial).layerStats.length,2);
  assert.equal(p.layers.length,4);
  assert.throws(()=>boreholes(data.replace('top_depth_m','top_depth_km')));
  assert.throws(()=>boreholes(data.replace(',2,23,',',3,23,')));
  assert.throws(()=>boreholes(data.replace(',2,23,',',1,23,')));
});
test('Member register section properties and phase ordering',()=>{
  const p=createAdvancedProject();
  const csv=structureHeader+'\nB1,beam,SYNTHETIC,service,high,0,1,2,0,4,6,30,300,600';
  const [member]=sectionRegister(p,csv).members;
  assert.equal(member.length_m,5);
  assert.deepEqual(member.activePhases,['service','high']);
  assert.equal(member.EA_N,5.4e9);
  assert.ok(Math.abs(member.EI_Nm2-1.62e8)<1e-6);
  assert.throws(()=>sectionRegister(p,csv.replace('service,high','high,service')));
  assert.throws(()=>sectionRegister(p,csv.replace('beam','pile')));
  assert.throws(()=>sectionRegister(p,csv.replace('GPa','kPa')));
});
