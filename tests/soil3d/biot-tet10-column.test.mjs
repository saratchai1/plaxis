import test from 'node:test';
import assert from 'node:assert/strict';
import {solveBiotTet10Column,trialBiotTet10Column} from '../../web/soil3d/biot-tet10-column.mjs';
import {biotColumnReference} from '../../web/soil3d/consolidation-column.mjs';

const trial=trialBiotTet10Column();
const near=(value,expected,absTol)=>assert.ok(Math.abs(value-expected)<absTol,`${value} != ${expected} (absolute tolerance ${absTol})`);
const ref=(config,depth,time)=>biotColumnReference({...config,cells:80},depth,time);
function run(layers,timeStep) {
  const c={...trial,layers,timeStep};
  return {c,...solveBiotTet10Column(c)};
}
const coarse=run(8,.08), fine=run(32,.005);

test('mixed solver assembles true 3D Tet10 displacement and independent Tet4 pressures; starts sealed',()=>{
  const {c,mesh,snapshots}=coarse;
  assert.equal(mesh.elements.length,6*c.layers);
  assert.ok(mesh.nodes.length>mesh.pressureNodes.length);
  assert.ok(mesh.elements.every(ids=>ids.length===10));
  assert.ok(mesh.pressureElements.every(ids=>ids.length===4));
  assert.ok(mesh.nodes.some(([x,y,z])=>x>0 && x<c.width && y>0 && y<c.height && z>0 && z<c.length));
  const first=snapshots[0], analytical=ref(c,c.height/2,0);
  first.pressure.forEach(p=>near(p,analytical.pressure,1e-8));
  near(first.settlement,analytical.settlement,1e-10);
  near(first.fluidContent,0,1e-12);
  assert.equal(first.topOutflowRate,null);
  for(const s of snapshots.slice(1)) assert.deepEqual(s.pressure.slice(-4),[0,0,0,0]);
});

function errors(result) {
  const {c,mesh,snapshots}=result;
  let pressure=0,settlement=0;
  for (const s of snapshots.slice(1)) {
    for(let i=0;i<s.pressure.length;i++) pressure=Math.max(pressure,Math.abs(s.pressure[i]-ref(c,c.height-mesh.pressureNodes[i][1],s.time).pressure));
    settlement=Math.max(settlement,Math.abs(s.settlement-ref(c,0,s.time).settlement));
  }
  return {pressure,settlement};
}

test('joint mesh/time refinement reduces analytical error in the entire sampled pressure field and settlement',()=>{
  const a=errors(coarse), b=errors(fine);
  assert.ok(b.pressure < a.pressure/4);
  assert.ok(b.settlement < a.settlement/4);
  assert.ok(b.pressure < .06); // kPa
  assert.ok(b.settlement < 1e-6); // m
  const {c,snapshots}=fine, constrained=c.E*(1-c.nu)/((1+c.nu)*(1-2*c.nu));
  near(snapshots.at(-1).settlement,c.height*c.load/constrained,1e-9);
});

test('fluid conservation and total mechanical equilibrium close with a nonunit top area',()=>{
  const c={...trial,width:1.5,length:.8,layers:8,times:[0,.25,1,4]};
  const {snapshots}=solveBiotTet10Column(c);
  for (const [i,s] of snapshots.entries()) {
    near(s.waterBalanceError,0,1e-12);
    near(s.maxFreeFluidResidual,0,1e-12);
    near(s.supportReaction[0],0,1e-7);
    near(s.supportReaction[1],c.load*c.width*c.length,1e-7);
    near(s.supportReaction[2],0,1e-7);
    near(s.displacementCheck,0,1e-10);
    if(i) assert.ok(s.outflow>snapshots[i-1].outflow && s.settlement>snapshots[i-1].settlement);
  }
});

test('zero Biot coupling yields immediate drained mechanics; zero intrinsic storage carries the full initial load',()=>{
  const opts={...trial,layers:4,times:[0,1]}, uncoupled=solveBiotTet10Column({...opts,biot:0}).snapshots;
  uncoupled.forEach(s=>{near(s.settlement,ref({...opts,biot:0},1,0).settlement,1e-10);s.pressure.forEach(p=>near(p,0,1e-10));});
  const zero=solveBiotTet10Column({...opts,biot:1,intrinsicStorage:0}).snapshots;
  near(zero[0].settlement,0,1e-10);
  zero[0].pressure.forEach(p=>near(p,opts.load,1e-8));
  assert.ok(zero[1].settlement>0);
  assert.ok(zero[1].outflow>0);
});

test('invalid mesh, time, geometry and singular uncoupled storage fail explicitly',()=>{
  for (const fields of [{layers:37},{layers:2.4},{width:0},{mobility:NaN},{nu:.5},{times:[0,1,1]},{times:[]},{timeStep:1e-10},{biot:0,intrinsicStorage:0}])
    assert.throws(()=>solveBiotTet10Column({...trial,...fields}),/Invalid 3D Biot column/);
});
