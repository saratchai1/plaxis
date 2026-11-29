import test from 'node:test';
import assert from 'node:assert/strict';
import {createNoTensionPoint,noTensionModuli} from '../../web/soil3d/no-tension-point.mjs';
import {createEllipticCapPoint} from '../../web/soil3d/elliptic-cap-point.mjs';
import {SAND_TRIAL,sandApexStudy,sandMixedTarget,runSandGravity,runSandMixedPatch} from '../../web/soil3d/cohesionless-study.mjs';
const iso=p=>[p,p,p,0,0,0],near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
test('zero stress apex without fictitious strength; independent minimum-multiplier fixtures',()=>{
 for(const r of sandApexStudy()){
  assert.equal(r.diagnostics.branch,r.branch);
  assert.ok(r.errors.stress<1e-8&&r.errors.shearHistory<1e-10&&r.errors.tensionHistory<1e-10,JSON.stringify(r.errors));
  assert.equal(r.actual.capHistory,0);near(r.actual.endpointPlasticWork,0,1e-12);
  near(r.diagnostics.shearYield,0,1e-10);near(r.diagnostics.p,0,1e-10);
  if(r.expected.shearHistory>0){assert.ok(r.diagnostics.apex);assert.ok(r.diagnostics.apexSubgradientNorm<=Math.sqrt(1.5)+1e-10);}
 }
});
test('floor changes stiffness but never adds cohesion or residual confinement; compaction from apex',()=>{
 for(const pFloor of [.1,1,5]){
  const a={...SAND_TRIAL,pFloor,dilationRatio:0},law=createNoTensionPoint(a,{initialStress:iso(0),initialCapPressure:100});
  const r=law.step(law.initial,[.001,-.0005,-.0005,0,0,0]);
  near(r.diagnostics.p,0);near(r.diagnostics.q,0);near(r.state.shearHistory,.001,1e-10);
  const s=law.step(r.state,iso(.0001));
  near(s.diagnostics.p,3*noTensionModuli(a,0).K*.0001);near(s.state.shearHistory,.001,1e-10);
  assert.equal(s.diagnostics.branch,'elastic');
 }
});
test('dilation restrained at zero volume can generate compression; no artificial apex clipping',()=>{
 const a=SAND_TRIAL,law=createNoTensionPoint(a,{initialStress:iso(0),initialCapPressure:100}),r=law.step(law.initial,[.001,-.0005,-.0005,0,0,0]);
 assert.ok(!r.diagnostics.apex&&r.diagnostics.p>0&&r.diagnostics.q>0&&r.diagnostics.minPrincipal>0);
 near(r.diagnostics.p,noTensionModuli(a,0).K*a.dilationRatio*r.state.shearHistory,1e-8);
 near(r.diagnostics.shearYield,0,1e-7);
 assert.ok(r.state.endpointPlasticWork>0);near(r.state.tensionHistory,0,1e-10);
});
test('arbitrary 3D rotation preserves apex strain and histories',()=>{
 const a=SAND_TRIAL,law=createNoTensionPoint(a,{initialStress:iso(0),initialCapPressure:100}),de=[.001,.0005,-.003,0,0,0],r=law.step(law.initial,de),
  c=Math.cos(.73),s=Math.sin(.73),rot=[c*c*de[0]+s*s*de[2],de[1],s*s*de[0]+c*c*de[2],0,0,2*c*s*(de[2]-de[0])],b=law.step(law.initial,rot);
 assert.ok(b.diagnostics.apex);near(b.diagnostics.p,0);near(b.diagnostics.q,0);
 for(const k of ['shearHistory','scaledShearHistory','tensionHistory'])near(b.state[k],r.state[k],1e-10);
 b.state.plasticStrain.forEach((v,i)=>near(v,rot[i],1e-10));
});
test('above floor positive compression agrees with pressure-weighted ellipse and rejects invalid sand',()=>{
 const a=SAND_TRIAL,opts={initialStress:iso(100),capRatio:1.2},law=createNoTensionPoint(a,opts),old=createEllipticCapPoint(a,opts),de=[.004,-.001,.001,.002,-.001,.0005],
  x=law.step(law.initial,de),y=old.step(old.initial,de);
 assert.ok(x.diagnostics.minPrincipal>0);x.state.stress.forEach((v,i)=>near(v,y.state.stress[i],1e-6));
 for(const k of ['shearHistory','scaledShearHistory','capHistory','scaledCapHistory'])near(x.state[k],y.state[k],1e-10);
 assert.throws(()=>createNoTensionPoint({...a,phi:0},{initialStress:iso(0),initialCapPressure:100}),/Positive stress scale/);
 assert.throws(()=>createNoTensionPoint(a,{initialStress:iso(0)}),/positive initial cap/);
 const r=law.step(law.initial,de);
 assert.throws(()=>law.step({...r.state,tensionHistory:r.state.tensionHistory+.01},iso(0)),/plastic history reconstruction/);
});
test('stress-free cohesionless gravity on two Tet10 meshes matches independent exact constrained settlement',()=>{
 for(const N of [1,2]){
  const r=runSandGravity(N);assert.ok(r.audit.accepted&&r.initialAudit.accepted);
  near(r.material.c,0);near(r.settlement,r.expectedSettlement,1e-9);near(r.reactionY,10,1e-6);
  assert.ok(r.stressError<2e-5&&r.uError<1e-9&&r.historyMax<1e-10,JSON.stringify({N,stress:r.stressError,u:r.uError,h:r.historyMax}));
 }
});
test('stress-free sand with active shear and cap: point and independent external traction FEM',()=>{
 const a=SAND_TRIAL,e=sandMixedTarget(a),law=createNoTensionPoint(a,{initialStress:iso(0),initialCapPressure:e.initialCapPressure}),r=law.step(law.initial,e.strain);
 assert.equal(r.diagnostics.branch,'shear+cap');r.state.stress.forEach((v,i)=>near(v,e.stress[i],1e-7));
 for(const N of [1,2]){
  const s=runSandMixedPatch(N);assert.ok(s.audit.accepted);
  assert.equal(s.diagnostics.branches['shear+cap'],s.sizes.gaussPoints);
  assert.ok(s.errors.displacementError<1e-8&&s.errors.stressError<2e-5&&s.errors.scaledShearHistoryError<1e-7&&s.errors.scaledCapHistoryError<1e-7&&s.errors.tensionHistoryError<1e-10,JSON.stringify(s.errors));
 }
});
