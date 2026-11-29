import test from 'node:test';
import assert from 'node:assert/strict';
import {ELLIPTIC_CAP_TRIAL,createEllipticCapPoint,ellipticCapYield} from '../../web/soil3d/elliptic-cap-point.mjs';
import {createDoubleHardeningPoint,stressInvariants,doubleHardeningModuli} from '../../web/soil3d/double-hardening-point.mjs';
import {ellipticTarget,ellipticHydrostaticRefinement,runEllipticPatch} from '../../web/soil3d/elliptic-cap-study.mjs';
import {confinedCube,cubeTraction} from '../../web/soil3d/double-hardening-fem-study.mjs';
import {createDoubleHardeningFEM} from '../../web/soil3d/double-hardening-fem.mjs';
const m={...ELLIPTIC_CAP_TRIAL,m:0},iso=p=>[p,p,p,0,0,0],near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
const point=(capRatio=1.2)=>createEllipticCapPoint(m,{initialStress:iso(100),capRatio});
function verify(kind,branch){
 const e=ellipticTarget(m,kind),p=point(e.capRatio),r=p.step(p.initial,e.strain),s=r.state;
 assert.equal(r.diagnostics.branch,branch);
 s.stress.forEach((v,i)=>near(v,e.stress[i],2e-7));
 near(s.shearHistory,e.shearHistory,1e-10);near(s.capHistory,e.capHistory,1e-10);near(s.capDeviatoricHistory,e.capDeviatoricHistory,1e-10);
 near(s.capPressure,e.capPressure,1e-7);
 near(s.plasticStrain.slice(0,3).reduce((a,b)=>a+b,0),e.plasticVolumetricStrain,1e-10);
 near(s.endpointPlasticWork,e.endpointPlasticWork,1e-8);
 assert.ok(r.diagnostics.maxStressResidual<1e-7&&r.diagnostics.maxYieldViolation<1e-7);
 return {e,p,r,s};
}
test('hydrostatic elliptic cap reproduces the independent flat-cap limit and exact cap history',()=>{
 const {e,p,r,s}=verify('hydrostatic','cap'),flat=createDoubleHardeningPoint(m,{initialStress:iso(100),capRatio:1.2}),a=flat.step(flat.initial,e.strain);
 s.stress.forEach((v,i)=>near(v,a.state.stress[i],2e-7));near(s.capHistory,a.state.capHistory,1e-10);
 assert.equal(s.capDeviatoricHistory,0);near(s.shearHistory,0);
});
test('cap-only return creates deviatoric plastic strain without incrementing shear history',()=>{
 const {e,p,r,s}=verify('cap-only','cap');
 assert.ok(s.capDeviatoricHistory>0);assert.equal(s.shearHistory,0);
 near(ellipticCapYield(m,s.stress,s.shearHistory,s.capPressure).cap,0,1e-7);
 assert.ok(ellipticCapYield(m,s.stress,s.shearHistory,s.capPressure).shear<0);
});
test('shear-only return matches unchanged pressure-dependent cone with inactive ellipse',()=>{
 const {s}=verify('shear-only','shear');near(s.capHistory,0);near(s.capDeviatoricHistory,0);near(s.capPressure,300);
});
test('simultaneous shear and associated elliptic cap satisfy independent analytical intersection',()=>{
 const {e,p,r,s}=verify('mixed','shear+cap'),y=ellipticCapYield(m,s.stress,s.shearHistory,s.capPressure);
 near(y.shear,0,1e-7);near(y.cap,0,1e-7);
 const T=p.numericalTangent(p.initial,e.strain);assert.ok(T.available,JSON.stringify(T));
 assert.ok(T.relativeAsymmetry>1e-3&&T.refinementError<1e-3);
 const d=[.3,-.2,.1,.4,-.1,.2],h=2e-7;
 const a=p.step(p.initial,e.strain.map((v,i)=>v+h*d[i])).state,b=p.step(p.initial,e.strain.map((v,i)=>v-h*d[i])).state;
 for(let i=0;i<6;i++)near(T.matrix[i].reduce((s,v,j)=>s+v*d[j],0),(a.stress[i]-b.stress[i])/(2*h),.15);
});
test('unload/reload into the elastic domain preserves independent cap and shear histories',()=>{
 const {e,p,s}=verify('mixed','shear+cap'),{K,G}=doubleHardeningModuli(m,100),dp=2,dq=5,
  v=dp/K,a=dq/(3*G),de=[-v/3-a,-v/3+a/2,-v/3+a/2,0,0,0],u=p.step(s,de);
 assert.equal(u.diagnostics.branch,'elastic');near(stressInvariants(u.state.stress).p,e.p-dp,1e-7);near(stressInvariants(u.state.stress).q,e.q-dq,1e-7);
 const b=p.step(u.state,de.map(v=>-v)).state;
 for(const k of ['shearHistory','capHistory','capDeviatoricHistory','endpointPlasticWork'])near(b[k],s[k],1e-10);
 b.stress.forEach((v,i)=>near(v,s.stress[i],1e-7));
});
test('rotation covariance includes cap deviatoric engineering shear',()=>{
 const p=point(),e=ellipticTarget(m,'mixed'),t=.67,c=Math.cos(t),s=Math.sin(t);
 function rot(v,engineering){const f=engineering?2:1,xy=v[3]/f;return [c*c*v[0]+s*s*v[1]-2*c*s*xy,s*s*v[0]+c*c*v[1]+2*c*s*xy,v[2],f*(c*s*(v[0]-v[1])+(c*c-s*s)*xy),c*v[4]+s*v[5],c*v[5]-s*v[4]];}
 let a=p.initial,b=p.initial;
 for(const de of [e.strain,[-.0001,.0002,.0001,.0003,.0001,-.0001]]){
  a=p.step(a,de,{substeps:4}).state;b=p.step(b,rot(de,true),{substeps:4}).state;
  const stress=rot(a.stress,false),plastic=rot(a.plasticStrain,true);
  b.stress.forEach((v,i)=>near(v,stress[i],5e-7));b.plasticStrain.forEach((v,i)=>near(v,plastic[i],1e-10));
  for(const k of ['shearHistory','capHistory','capDeviatoricHistory'])near(a[k],b[k],1e-10);
 }
});
test('pressure-dependent hydrostatic cap refinement converges to independent integrated compliance',()=>{
 const r=ellipticHydrostaticRefinement(),e=r.map(x=>x.absoluteError);
 assert.ok(e[1]<e[0]/6&&e[2]<e[1]/6,JSON.stringify(r));assert.ok(e[2]/r[2].exact<.001);
});
test('invalid state, unsupported tension and active-branch switch rejected without mutating history',()=>{
 const p=point(1),zero=[0,0,0,0,0,0],before=JSON.stringify(p.initial);
 assert.throws(()=>createEllipticCapPoint({...m,capAspect:0},{initialStress:iso(100)}),/Invalid elliptic cap/);
 assert.throws(()=>createEllipticCapPoint(m,{initialStress:[130,85,85,0,0,0]}),/outside elliptic-cap/);
 assert.throws(()=>p.step({...p.initial,capPressure:999},zero),/pressure reconstruction/);
 assert.throws(()=>p.step({...p.initial,plasticStrain:[.001,0,0,0,0,0]},zero),/plastic history/);
 assert.throws(()=>p.step(p.initial,[-.1,0,0,0,0,0]),/Nonpositive trial/);
 assert.equal(p.numericalTangent(p.initial,zero).available,false);assert.equal(JSON.stringify(p.initial),before);
});
function verifyFE(r,branch){
 assert.ok(r.loaded.audit.accepted&&r.unloaded.audit.accepted);
 assert.equal(r.loaded.diagnostics.branches[branch],r.sizes.gaussPoints);
 assert.equal(r.unloaded.diagnostics.branches.elastic,r.sizes.gaussPoints);
 for(const e of [r.error,r.unloaded.error]){
  assert.ok(e.displacementError<1e-8&&e.stressError<2e-5&&e.strainError<2e-8&&e.shearHistoryError<2e-8&&e.capHistoryError<2e-8&&e.capDeviatoricHistoryError<2e-8,JSON.stringify(e));
 }
 assert.ok(r.loaded.fields.gauss.every(s=>Number.isFinite(s.capDeviatoricHistory)));
}
test('confined Tet10 hydrostatic and deviatoric cap-only patches',()=>{
 verifyFE(runEllipticPatch(1,'hydrostatic'),'cap');verifyFE(runEllipticPatch(1,'cap-only'),'cap');
});
test('simultaneous elliptic cap and shear FEM traction patch on two meshes',()=>{
 verifyFE(runEllipticPatch(1),'shear+cap');verifyFE(runEllipticPatch(2),'shear+cap');
});
test('FEM explicit material kind and immutable rollback guards',()=>{
 const {mesh,fixedDofs}=confinedCube(),records=mesh.elements.map(()=>({kind:'elliptic-cap',material:m,initialStress:iso(100),capRatio:1.2})),fem=createDoubleHardeningFEM(mesh,records,{fixedDofs}),base=fem.initialize(cubeTraction(mesh,iso(100))),before=JSON.stringify(base);
 assert.throws(()=>createDoubleHardeningFEM(mesh,records.map(r=>({...r,kind:'unknown'})),{fixedDofs}),/Unknown confined material kind/);
 const failed=fem.advance(base,cubeTraction(mesh,iso(-100)),{loadSteps:1,maxAttempts:1,minFraction:.5,solver:{maxIterations:1}});
 assert.equal(failed.ok,false);assert.equal(failed.state,base);assert.equal(JSON.stringify(base),before);
});
