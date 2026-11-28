import test from 'node:test';
import assert from 'node:assert/strict';
import { trialFlowConfig, runSeepage, hydraulicTransferHash } from '../../web/soil3d/seepage-fem.mjs';
import { elasticDrawdown, coupleSeepage } from '../../web/soil3d/drawdown-coupling.mjs';

const cfg={...trialFlowConfig(),durationDays:1};
const flow=runSeepage(cfg);
assert.equal(flow.status,'complete');
function rejectedBoth(c,r,pattern){
  for(const solve of [elasticDrawdown,coupleSeepage]) {
    let assembled=0;
    assert.throws(()=>solve(c,r,{onStep:()=>assembled++}),pattern);
    assert.equal(assembled,0,'reject before any mechanical solve step');
  }
}
function mutate(fn){const x=structuredClone(flow);fn(x);return x;}

test('real hydraulic results transfer end-to-end and keep their identity through JSON',()=>{
  const plan=structuredClone(cfg);plan.hydraulics.reverse(); // physical settings unchanged
  const result=elasticDrawdown(plan,JSON.parse(JSON.stringify(flow)));
  assert.equal(result.status,'complete');
  assert.equal(result.hydraulicTransferHash,flow.transferHash);
  assert.equal(result.fields.length,flow.snapshots.length);
  assert.ok(result.fields.every(f=>f.residual<=1e-8));
  assert.equal(result.certifiedFS,null);
});
for(const [name,change] of [
  ['different river schedule',x=>x.finalRiver+=0.1],
  ['different hydraulic parameter',x=>x.hydraulics[0].kx*=1.1],
  ['different numerical flow settings',x=>x.initialDt/=2],
])test('same-shaped mesh cannot reuse flow from '+name,()=>{
  const x=structuredClone(cfg);change(x);rejectedBoth(x,flow,/Hydraulic inputs differ/);
});
test('blocks older output without a binding instead of guessing the missing provenance',()=>{
  rejectedBoth(cfg,mutate(x=>delete x.inputHash),/Hydraulic inputs differ/);
});
test('blocks changed hydraulic values even at valid dates and coordinates',()=>{
  rejectedBoth(cfg,mutate(x=>x.snapshots[1].head[0]+=0.5),/snapshot data changed/);
});
test('blocks out-of-order snapshots and incorrect water levels',()=>{
  rejectedBoth(cfg,mutate(x=>x.snapshots[1].time=x.snapshots[0].time),/incomplete or do not match/);
  rejectedBoth(cfg,mutate(x=>x.snapshots[1].river+=1),/incomplete or do not match/);
});
test('blocks wrong tetra connectivity and wrong material IDs even with a recomputed transfer checksum',()=>{
  for(const fn of [x=>x.mesh.elements[0].reverse(), x=>x.mesh.materialIds[0]='not-the-layer']){
    const x=mutate(fn);x.transferHash=hydraulicTransferHash(x.inputHash,x.mesh,x.snapshots);
    rejectedBoth(cfg,x,/connectivity or material mapping/);
  }
});
test('incomplete hydraulics still blocks both solvers without emitting a mechanical field',()=>{
  const x={...flow,status:'time-step-unresolved'};
  for(const solve of [elasticDrawdown,coupleSeepage]) {
    let count=0;const result=solve(cfg,x,{onStep:()=>count++});
    assert.equal(result.status,'blocked-hydraulic-not-converged');
    assert.equal(count,0);assert.deepEqual(result.steps,[]);
  }
});

test('a separate 1 m trial reaches the last accepted plastic snapshot without claiming safety',()=>{
  const reduced={...cfg,finalRiver:98.1,mechanicalSnapshots:3};
  const water=runSeepage(reduced), result=coupleSeepage(reduced,water);
  assert.equal(water.status,'complete');
  assert.equal(result.status,'complete');
  assert.ok(result.steps.every(s=>s.accepted&&s.fraction===1));
  assert.equal(result.hydraulicTransferHash,water.transferHash);
  assert.equal(result.fields.at(-1).time,1);
  assert.ok(Math.abs(1000*result.fields.at(-1).maxDisplacement-3.35225)<0.01);
  assert.equal(result.certifiedFS,null);
});

test('unresolved trial does not export a field at its failed time',()=>{
  const full=trialFlowConfig();
  const water=runSeepage(full), result=coupleSeepage(full,water);
  assert.equal(water.status,'complete');
  assert.equal(result.status,'mechanical-unresolved');
  assert.equal(result.hydraulicTransferHash,water.transferHash);
  const failed=result.steps.find(s=>!s.accepted);
  assert.equal(failed.time,0.25);
  assert.ok(failed.fraction>0&&failed.fraction<1);
  assert.deepEqual(result.fields.map(f=>f.time),[0]);
  assert.equal(result.certifiedFS,null);
});
