import test from 'node:test';
import assert from 'node:assert/strict';
import {trialBiotColumn,solveBiotColumn,biotColumnReference} from '../../web/soil3d/consolidation-column.mjs';
const close=(a,b,t)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
test('instantaneous undrained and long-term drained settlement match closed form',()=>{
  const cfg=trialBiotColumn(),r=solveBiotColumn(cfg),s=r.snapshots.at(-1);
  const M=20000*.7/(1.3*.4),p0=.9*20/(M*2e-5+.9**2);
  close(r.initialPressure,p0,1e-12);
  close(r.snapshots[0].settlement,4*(20-.9*p0)/M,1e-14);
  close(s.settlement,4*20/M,1e-9);
  assert.equal(r.snapshots[0].topOutflowRate,null);
  close(r.snapshots[0].fluidStorage,0,1e-14);
});
test('two-way effective storage governs Terzaghi diffusion and water balance closes',()=>{
  const cfg=trialBiotColumn(),r=solveBiotColumn(cfg);
  assert.ok(r.effectiveStorage>cfg.intrinsicStorage);
  for(let i=1;i<r.snapshots.length;i++){
    const s=r.snapshots[i],prior=r.snapshots[i-1];
    assert.ok(s.settlement>=prior.settlement&&s.outflow>=prior.outflow&&s.waterBalanceError<1e-10);
    close(s.waterBalanceError,0,1e-10);
    close(s.fluidStorage+s.outflow,0,1e-10);
    close(s.settlement,biotColumnReference(cfg,2,s.time).settlement,4.1e-6);
    assert.ok(s.pressure.every((p,j)=>p>=0&&p<=prior.pressure[j]+1e-10));
  }
});
test('space-time refinement reduces error vs independent Fourier pressure distribution',()=>{
  const base={...trialBiotColumn(),times:[0,.25,1,4]};
  function error(c){
    const r=solveBiotColumn(c);
    return Math.max(...r.snapshots.slice(1).map(s=>Math.max(...r.depth.map((z,i)=>Math.abs(s.pressure[i]-biotColumnReference(c,z,s.time).pressure)))));
  }
  const coarse=error({...base,cells:30,timeStep:.08}),fine=error({...base,cells:120,timeStep:.003});
  assert.ok(fine<coarse/4);
  assert.ok(fine<0.035,'max pressure error '+fine+' kPa');
});
test('uncoupled limit has no excess pressure; incompressible Biot limit has no instantaneous settlement',()=>{
  const base=trialBiotColumn(),a=solveBiotColumn({...base,biot:0});
  assert.equal(a.initialPressure,0);
  for(const s of a.snapshots){close(s.settlement,a.drainedSettlement,1e-14);assert.equal(s.outflow,0);}
  const b=solveBiotColumn({...base,biot:1,intrinsicStorage:0});
  close(b.initialPressure,base.load,1e-12);
  close(b.snapshots[0].settlement,0,1e-14);
});
test('invalid storage, output schedule and workload fail closed',()=>{
  const c=trialBiotColumn();
  for(const update of [{biot:0,intrinsicStorage:0},{times:[0,1,1]},{nu:.5},{cells:2001},{timeStep:1e-12}]){
    assert.throws(()=>solveBiotColumn({...c,...update}));
  }
});
