import test from 'node:test';
import assert from 'node:assert/strict';
import {NO_TENSION_TRIAL,createNoTensionPoint,noTensionModuli} from '../../web/soil3d/no-tension-point.mjs';
import {createEllipticCapPoint} from '../../web/soil3d/elliptic-cap-point.mjs';
import {noTensionFixture,runNoTensionFixture,runStressFreeGravity} from '../../web/soil3d/no-tension-study.mjs';
import {confinedCube} from '../../web/soil3d/double-hardening-fem-study.mjs';
import {createDoubleHardeningFEM} from '../../web/soil3d/double-hardening-fem.mjs';
const iso=p=>[p,p,p,0,0,0],near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
test('pressure floor affects stiffness only; stress-free opening and subsequent compression',()=>{
 const a=NO_TENSION_TRIAL,law=createNoTensionPoint(a,{initialStress:iso(0),initialCapPressure:100});
 near(noTensionModuli(a,0).E,noTensionModuli(a,a.pFloor).E,1e-10);
 assert.equal(law.auditYield(law.initial).p,0);assert.equal(law.auditYield(law.initial).tension,0);
 const open=law.step(law.initial,iso(-.001));assert.equal(open.diagnostics.branch,'tension');
 open.state.stress.forEach(v=>near(v,0));near(open.state.tensionHistory,.003,1e-12);
 near(open.state.endpointPlasticWork,0);near(open.state.shearHistory,0);near(open.state.capHistory,0);
 const closed=law.step(open.state,iso(.00001));assert.equal(closed.diagnostics.branch,'elastic');
 near(closed.diagnostics.p,3*noTensionModuli(a,0).K*.00001,1e-8);near(closed.state.tensionHistory,.003,1e-12);
 assert.equal(open.state.capPressure,100);
});
test('independent principal no-tension, shear/tension, cap/tension and triple-active return',()=>{
 for(const kind of ['triple','shear+tension','cap+tension','tension','all-tension','elastic']){
  const r=runNoTensionFixture(kind),branch=kind==='triple'?'shear+cap+tension':kind==='all-tension'?'tension':kind;
  assert.equal(r.diagnostics.branch,branch);
  assert.ok(r.error.stress<1e-7,JSON.stringify(r.error));
  for(const k of ['shearHistory','capHistory','capDeviatoricHistory','scaledShearHistory','scaledCapHistory','tensionHistory'])assert.ok(r.error[k]<1e-10,JSON.stringify(r.error));
  assert.ok(r.error.capPressure<1e-7&&r.error.endpointPlasticWork<1e-9);
  assert.ok(r.diagnostics.maxYieldViolation<1e-7&&r.diagnostics.stressResidual<1e-7);
 }
});
function rotate(v,engineering){
 const c=Math.cos(.43),s=Math.sin(.43),k=engineering?2:1,xy=v[3]/k,yz=v[4]/k,zx=v[5]/k;
 return [c*c*v[0]+s*s*v[2]+2*c*s*zx,v[1],s*s*v[0]+c*c*v[2]-2*c*s*zx,k*(c*xy+s*yz),k*(c*yz-s*xy),k*((c*c-s*s)*zx+c*s*(v[2]-v[0]))];
}
test('rotated triple-active return preserves tensor shear and weighted histories',()=>{
 const f=noTensionFixture(),law=createNoTensionPoint(f.material,f),a=law.step(law.initial,f.de),b=law.step(law.initial,rotate(f.de,true));
 const stress=rotate(a.state.stress,false),plastic=rotate(a.state.plasticStrain,true);
 b.state.stress.forEach((v,i)=>near(v,stress[i],1e-7));b.state.plasticStrain.forEach((v,i)=>near(v,plastic[i],1e-10));
 for(const k of ['scaledShearHistory','scaledCapHistory','tensionHistory','capDeviatoricHistory'])near(a.state[k],b.state[k],1e-10);
});
test('compression-only result agrees with the established elliptic-cap law above floor',()=>{
 const a=NO_TENSION_TRIAL,old=createEllipticCapPoint(a,{initialStress:iso(100),capRatio:1.2}),law=createNoTensionPoint(a,{initialStress:iso(100),capRatio:1.2});
 const de=[.004,-.001,.001,.002,-.001,.0005],r=old.step(old.initial,de),b=law.step(law.initial,de);
 assert.ok(b.diagnostics.minPrincipal>0);assert.equal(b.state.tensionHistory,0);
 b.state.stress.forEach((v,i)=>near(v,r.state.stress[i],1e-6));b.state.plasticStrain.forEach((v,i)=>near(v,r.state.plasticStrain[i],1e-10));
 for(const k of ['scaledShearHistory','scaledCapHistory','capDeviatoricHistory'])near(b.state[k],r.state[k],1e-10);
});
test('invalid stress-free origin, zero-strength material and state tamper fail closed',()=>{
 const a=NO_TENSION_TRIAL;
 assert.throws(()=>createNoTensionPoint(a,{initialStress:iso(0)}),/positive initial cap/);
 assert.throws(()=>createNoTensionPoint({...a,c:0,phi:0},{initialStress:iso(0),initialCapPressure:100}),/Positive stress scale and shear strength/);
 assert.throws(()=>createNoTensionPoint({...a,pFloor:0},{initialStress:iso(0),initialCapPressure:100}),/stiffness pressure floor/);
 assert.throws(()=>createNoTensionPoint(a,{initialStress:[10,10,-1,0,0,0],initialCapPressure:100}),/yield\/domain/);
 const f=noTensionFixture(),law=createNoTensionPoint(a,f),s=law.step(law.initial,f.de).state;
 assert.throws(()=>law.step({...s,tensionHistory:s.tensionHistory+.1},iso(0)),/plastic history reconstruction/);
 assert.throws(()=>law.step({...s,scaledCapHistory:s.scaledCapHistory+.1},iso(0)),/cap history reconstruction/);
 assert.ok(Object.isFrozen(s)&&Object.isFrozen(s.stress));
});
test('stress-free gravity and traction-free top reproduce exact Tet10 constrained column on two meshes',()=>{
 for(const N of [1,2]){
  const r=runStressFreeGravity(N);assert.ok(r.initialAudit.accepted&&r.audit.accepted);
  near(r.settlement,r.expectedTopSettlement,1e-9);near(r.reactionY,10,1e-6);near(r.loadY,-10,1e-9);
  assert.ok(r.maxStressError<2e-5&&r.maxDisplacementError<1e-9&&r.maxHistory<1e-10,JSON.stringify({N,stress:r.maxStressError,u:r.maxDisplacementError,history:r.maxHistory}));
  assert.ok(r.audit.relativeResidual<=1e-8);
 }
});
test('unsupported tensile load is not accepted as equilibrium and cannot mutate baseline',()=>{
 const {mesh,fixedDofs}=confinedCube(1,'oedometer'),a=NO_TENSION_TRIAL,
 fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'no-tension-elliptic-cap',material:a,initialStress:iso(0),initialCapPressure:100})),{fixedDofs}),
 base=fem.initialize(new Float64Array(mesh.nodes.length*3)),before=JSON.stringify(base),f=new Float64Array(mesh.nodes.length*3);
 // A net upward body load requires tensile stress under these supports.
 for(const t of fem.model.system.tetrahedra)for(let j=0;j<10;j++)f[3*t.ids[j]+1]+=10*t.volume*(j<4?-.05:.2);
 const r=fem.advance(base,f,{loadSteps:1,minFraction:.5,maxAttempts:1,solver:{maxIterations:5}});
 assert.equal(r.ok,false);assert.equal(r.state,base);assert.equal(JSON.stringify(base),before);
});
