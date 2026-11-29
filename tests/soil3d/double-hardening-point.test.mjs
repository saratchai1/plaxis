import test from 'node:test';
import assert from 'node:assert/strict';
import {DOUBLE_HARDENING_TRIAL,normalizeDoubleHardening,stressInvariants,doubleHardeningYield,doubleHardeningModuli,createDoubleHardeningPoint} from '../../web/soil3d/double-hardening-point.mjs';
const m={...DOUBLE_HARDENING_TRIAL,m:0},near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
const iso=p=>[p,p,p,0,0,0];
const axial=(v,e)=>[v/3+e,v/3-e/2,v/3-e/2,0,0,0];
const point=(params=m,capRatio=3)=>createDoubleHardeningPoint(params,{initialStress:iso(100),capRatio});
test('3D invariant, elastic bulk and engineering shear responses have independent closed forms',()=>{
 const p=point(),{K,G}=doubleHardeningModuli(m,100),de=[.0001,.0002,.0003,.0001,-.0002,.0003],r=p.step(p.initial,de);
 const v=de[0]+de[1]+de[2];
 assert.equal(r.diagnostics.branch,'elastic');
 for(let i=0;i<3;i++)near(r.state.stress[i],100+K*v+2*G*(de[i]-v/3));
 for(let i=3;i<6;i++)near(r.state.stress[i],G*de[i]);
 near(stressInvariants([100,100,100,20,0,0]).q,Math.sqrt(3)*20);
 near(r.state.shearHistory,0);near(r.state.capHistory,0);
 const T=p.numericalTangent(p.initial,de);assert.ok(T.available);
 near(T.matrix[0][0],K+4*G/3,1e-4);near(T.matrix[0][1],K-2*G/3,1e-4);near(T.matrix[3][3],G,1e-4);
});
test('hydrostatic cap hardening and unloading match analytical bulk tangent',()=>{
 const p=point(m,1.5),{K}=doubleHardeningModuli(m,100),H=m.capHardening,v=.006;
 const r=p.step(p.initial,axial(v,0)),lc=(100+K*v-150)/(K+H);
 assert.equal(r.diagnostics.branch,'cap');near(r.state.capHistory,lc);near(r.state.capPressure,150+H*lc);
 near(stressInvariants(r.state.stress).p,150+H*lc);near(r.state.shearHistory,0);
 near(r.state.plasticStrain.slice(0,3).reduce((a,b)=>a+b,0),lc);
 const unload=p.step(r.state,axial(-.001,0));
 assert.equal(unload.diagnostics.branch,'elastic');near(stressInvariants(unload.state.stress).p,r.state.capPressure-K*.001);
 near(unload.state.capHistory,lc);near(unload.state.capPressure,r.state.capPressure);
 const reload=p.step(unload.state,axial(.001,0));
 near(stressInvariants(reload.state.stress).p,r.state.capPressure);near(reload.state.capHistory,lc);
});
test('independent quadratic shear hardening root, permanent strain and elastic reload memory',()=>{
 const a={...m,dilationRatio:0},p=point(a),{G}=doubleHardeningModuli(a,100),mat=p.material,A=3*G,eq=.004,qt=A*eq;
 const Q=mat.M*100+mat.cohesion,B=a.shearStrainScale;
 const b=A*B+Q-qt,c=B*(Q*a.initialShearRatio-qt),h=2*(-c)/(b+Math.sqrt(b*b-4*A*c));
 const r=p.step(p.initial,axial(0,eq));
 assert.equal(r.diagnostics.branch,'shear');near(r.state.shearHistory,h,1e-10);
 near(stressInvariants(r.state.stress).q,qt-A*h,1e-7);
 near(r.state.plasticStrain[0],h,1e-10);near(r.state.capHistory,0);
 const u=p.step(r.state,axial(0,-.0002));
 assert.equal(u.diagnostics.branch,'elastic');near(u.state.shearHistory,h,1e-10);
 near(stressInvariants(u.state.stress).q,stressInvariants(r.state.stress).q-A*.0002,1e-7);
 const back=p.step(u.state,axial(0,.0002));near(back.state.shearHistory,h,1e-10);
 near(stressInvariants(back.state.stress).q,stressInvariants(r.state.stress).q,1e-7);
 assert.ok(r.state.endpointPlasticWork>0);near(back.state.endpointPlasticWork,r.state.endpointPlasticWork,1e-10);
});
test('both yield surfaces activate in one simultaneous analytical manufactured return',()=>{
 const p=point(m,1.2),{K,G}=doubleHardeningModuli(m,100),a=p.material,ls=.0017,lc=.0032;
 const pc=120+m.capHardening*lc,q=(m.initialShearRatio+(1-m.initialShearRatio)*ls/(m.shearStrainScale+ls))*(a.M*pc+a.cohesion);
 const pt=pc+K*lc-K*m.dilationRatio*ls,qt=q+3*G*ls,de=axial((pt-100)/K,qt/(3*G));
 const r=p.step(p.initial,de),y=doubleHardeningYield(m,r.state.stress,r.state.shearHistory,r.state.capPressure);
 assert.equal(r.diagnostics.branch,'shear+cap');
 near(r.state.shearHistory,ls,1e-10);near(r.state.capHistory,lc,1e-10);near(y.p,pc,1e-7);near(y.q,q,1e-7);
 near(y.shear,0,1e-7);near(y.cap,0,1e-7);
 near(r.state.plasticStrain.slice(0,3).reduce((a,b)=>a+b,0),lc-m.dilationRatio*ls,1e-10);
 near(r.state.endpointPlasticWork,(q-m.dilationRatio*pc)*ls+pc*lc,1e-8);
 assert.ok(r.diagnostics.maxStressResidual<1e-7);
 const T=p.numericalTangent(p.initial,de);assert.ok(T.available);assert.ok(T.relativeAsymmetry>1e-3);
 const direction=[.3,-.2,.1,.4,-.1,.2],h=2e-7;
 const plus=p.step(p.initial,de.map((v,i)=>v+h*direction[i])),minus=p.step(p.initial,de.map((v,i)=>v-h*direction[i]));
 for(let i=0;i<6;i++)near(T.matrix[i].reduce((s,v,j)=>s+v*direction[j],0),(plus.state.stress[i]-minus.state.stress[i])/(2*h),.08);
});
const tensor=(v,engineering)=>[[v[0],v[3]*(engineering?.5:1),v[5]*(engineering?.5:1)],[v[3]*(engineering?.5:1),v[1],v[4]*(engineering?.5:1)],[v[5]*(engineering?.5:1),v[4]*(engineering?.5:1),v[2]]];
const matmul=(A,B)=>A.map(r=>B[0].map((_,j)=>r.reduce((s,v,i)=>s+v*B[i][j],0)));
const transpose=A=>A[0].map((_,i)=>A.map(r=>r[i]));
function rotate(v,R,engineering){
 const A=matmul(matmul(R,tensor(v,engineering)),transpose(R)),f=engineering?2:1;
 return [A[0][0],A[1][1],A[2][2],f*A[0][1],f*A[1][2],f*A[2][0]];
}
test('rotation covariance under arbitrary 3D loading and unloading including tensor/engineering shear conversion',()=>{
 const t=.63,s=.42,R=matmul([[Math.cos(t),-Math.sin(t),0],[Math.sin(t),Math.cos(t),0],[0,0,1]],[[1,0,0],[0,Math.cos(s),-Math.sin(s)],[0,Math.sin(s),Math.cos(s)]]);
 const p=point(m,1.2),increments=[[.004,-.001,.001,.002,-.001,.0005],[-.0002,.0001,0,-.0001,.00005,0]];
 let a=p.initial,b=p.initial;
 for(const de of increments){a=p.step(a,de,{substeps:8}).state;b=p.step(b,rotate(de,R,true),{substeps:8}).state;
  const expected=rotate(a.stress,R,false),ep=rotate(a.plasticStrain,R,true);
  for(let i=0;i<6;i++){near(b.stress[i],expected[i],2e-7);near(b.plasticStrain[i],ep[i],1e-10);}
  near(a.shearHistory,b.shearHistory,1e-10);near(a.capHistory,b.capHistory,1e-10);
 }
});
test('pressure-dependent elastic hydrostatic update converges to independently integrated power law',()=>{
 const a={...m,m:.5,c:0,phi:30},p=point(a,20),{K:Kref}=doubleHardeningModuli(a,100),v=.003;
 const exact=100*(1+.5*Kref*v/100)**2;
 const n=[8,64,512].map(substeps=>p.step(p.initial,axial(v,0),{substeps})),err=n.map(r=>Math.abs(stressInvariants(r.state.stress).p-exact));
 assert.ok(n.every(r=>r.state.capHistory===0&&r.state.shearHistory===0));
 assert.ok(err[1]<err[0]/6&&err[2]<err[1]/6,JSON.stringify(err));assert.ok(err[2]/exact<.001);
 near(doubleHardeningModuli(a,400).E,2*a.Eurref);
});
test('yield switches, invalid parameters, corrupted histories and unsupported tension fail closed',()=>{
 const p=point(m,1),zero=Array(6).fill(0);
 const T=p.numericalTangent(p.initial,zero);assert.equal(T.available,false);assert.equal(T.reason,'active-branch-change');
 assert.throws(()=>normalizeDoubleHardening({...m,dilationRatio:10}),/Dilation exceeds/);
 assert.throws(()=>createDoubleHardeningPoint(m,{initialStress:[300,10,10,0,0,0],capRatio:2}),/outside initial shear/);
 assert.throws(()=>p.step({...p.initial,capPressure:1},zero),/Cap history/);
 assert.throws(()=>p.step({...p.initial,plasticStrain:[.01,0,0,0,0,0]},zero),/Plastic history/);
 assert.throws(()=>p.step(p.initial,axial(-.1,0)),/outside this model/);
 assert.equal(p.initial.capPressure,100);assert.ok(Object.isFrozen(p.initial)&&Object.isFrozen(p.initial.stress));
});
