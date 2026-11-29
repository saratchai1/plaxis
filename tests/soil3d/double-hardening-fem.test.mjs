import test from 'node:test';
import assert from 'node:assert/strict';
import {createDoubleHardeningFEM} from '../../web/soil3d/double-hardening-fem.mjs';
import {DOUBLE_HARDENING_TRIAL} from '../../web/soil3d/double-hardening-point.mjs';
import {confinedCube,cubeTraction,exactMixedTarget,checkAffine,runConfinedPatch} from '../../web/soil3d/double-hardening-fem-study.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
const m={...DOUBLE_HARDENING_TRIAL,m:0},iso=p=>[p,p,p,0,0,0];
const setup=(N=1,support='rollers')=>{
 const {mesh,fixedDofs}=confinedCube(N,support),fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({material:m,initialStress:iso(100),capRatio:1.2})),{fixedDofs});
 return {mesh,fem,base:fem.initialize(cubeTraction(mesh,iso(100)))};
};
function verify(error){
 assert.ok(error.displacementError<1e-8,JSON.stringify(error));
 assert.ok(error.stressError<2e-5,JSON.stringify(error));
 assert.ok(error.strainError<2e-8,JSON.stringify(error));
 assert.ok(error.shearHistoryError<2e-8&&error.capHistoryError<2e-8,JSON.stringify(error));
}
test('confined hydrostatic traction patch verifies exact cap pressure and unload/reload',()=>{
 const r=runConfinedPatch(1,'hydrostatic');verify(r.error);verify(r.unloaded.error);
 assert.equal(r.loaded.diagnostics.branches.cap,24);assert.equal(r.unloaded.diagnostics.branches.elastic,24);
 assert.ok(r.loaded.audit.accepted&&r.unloaded.audit.accepted);
});
test('simultaneous shear and cap on coarse and refined Tet10 continuum traction patch',()=>{
 const a=runConfinedPatch(1),b=runConfinedPatch(2);
 verify(a.error);verify(b.error);verify(a.unloaded.error);verify(b.unloaded.error);
 assert.equal(a.loaded.diagnostics.branches['shear+cap'],24);assert.equal(b.loaded.diagnostics.branches['shear+cap'],192);
 assert.ok(a.loaded.diagnostics.krylovSteps>0&&b.loaded.diagnostics.krylovSteps>0);
});
test('rotated triaxial target with shear traction and minimal rigid-body constraints',()=>{
 const {mesh,fem,base}=setup(1,'minimal'),a=exactMixedTarget(m),t=.42,c=Math.cos(t),s=Math.sin(t),u=a.stress,v=a.strain;
 const expected={...a,stress:[c*c*u[0]+s*s*u[1],s*s*u[0]+c*c*u[1],u[2],c*s*(u[0]-u[1]),0,0],
  strain:[c*c*v[0]+s*s*v[1],s*s*v[0]+c*c*v[1],v[2],2*c*s*(v[0]-v[1]),0,0]};
 const r=fem.step(base,cubeTraction(mesh,expected.stress));verify(checkAffine(fem,r,expected));assert.ok(r.audit.momentBalance<1e-8);
});
test('layered laterally constrained elastic compression matches independent piecewise settlement',()=>{
 const {mesh,fixedDofs}=confinedCube(2,'oedometer'),records=mesh.cornerElements.map(e=>{
  const y=e.reduce((s,i)=>s+mesh.nodes[i][1],0)/4;return {material:{...m,Eurref:y<.5?30000:60000},initialStress:iso(100),capRatio:3};
 });
 const fem=createDoubleHardeningFEM(mesh,records,{fixedDofs}),base=fem.initialize(cubeTraction(mesh,iso(100))),dp=20,nu=m.nuUr,
  lower=dp/(30000*(1-nu)/((1+nu)*(1-2*nu))),upper=dp/(60000*(1-nu)/((1+nu)*(1-2*nu)));
 const r=fem.step(base,cubeTraction(mesh,[100,120,100,0,0,0]));
 mesh.nodes.forEach(([x,y,z],i)=>{near(r.u[3*i],0,1e-9);near(r.u[3*i+2],0,1e-9);near(r.u[3*i+1],-lower*Math.min(y,.5)-upper*Math.max(0,y-.5),1e-8);});
 for(const p of r.points){near(p.stress[1],120,1e-5);near(p.stress[0],100+nu/(1-nu)*dp,1e-5);near(p.stress[2],p.stress[0],1e-5);near(p.shearHistory,0);near(p.capHistory,0);}
 assert.ok(r.audit.accepted);
});
test('invalid prestress and failed continuation cannot mutate the committed history',()=>{
 const {mesh,fem,base}=setup(),original=JSON.stringify(base);
 assert.throws(()=>fem.initialize(new Float64Array(fem.model.n)),/not in equilibrium/);
 assert.throws(()=>fem.step({...base},base.forces),/Unrecognized committed/);
 const f=cubeTraction(mesh,iso(-100));
 assert.throws(()=>fem.step(base,f,{maxIterations:1}),/Confined FEM/);
 assert.equal(JSON.stringify(base),original);
 const r=fem.advance(base,f,{loadSteps:1,maxAttempts:1,minFraction:.5,solver:{maxIterations:1}});
 assert.equal(r.ok,false);assert.equal(r.fraction,0);assert.equal(r.state,base);assert.equal(r.log[0].accepted,false);
 assert.equal(JSON.stringify(base),original);
});
test('accepted load continuation preserves both histories and full force balance',()=>{
 const {mesh,fem,base}=setup(),target=cubeTraction(mesh,exactMixedTarget(m).stress),r=fem.advance(base,target,{loadSteps:4});
 assert.ok(r.ok,JSON.stringify(r.log));near(r.fraction,1);
 assert.ok(r.state.audit.accepted&&r.state.points.every(p=>p.shearHistory>0&&p.capHistory>0));
 assert.ok(base.points.every(p=>p.shearHistory===0&&p.capHistory===0));
});
