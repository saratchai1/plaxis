import test from 'node:test';
import assert from 'node:assert/strict';
import {elevateTet10Mesh,TET10_EDGES} from '../../web/soil3d/tet10.mjs';
import {createUnsaturatedBiot} from '../../web/soil3d/unsaturated-biot.mjs';
import {buildK0Seed,seedK0State,materialK0,buildBankK0Seed,bankTopElevation,verticalOverburden} from '../../web/soil3d/geostatic-k0.mjs';
import {coupledPlasticLaws,stepCoupledPlastic,rebaseCoupledPlastic,stepAtmosphericCoupledPlastic} from '../../web/soil3d/coupled-plastic.mjs';
import {auditSafetyState,restoreBankSafety,continueCoupledSafety} from '../../web/soil3d/coupled-safety.mjs';
import {trialCoupledPlasticBank,runCoupledPlasticBank} from '../../web/soil3d/biot-bank-plastic.mjs';
const gamma=9.81,near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tolerance '+t);
const hyd=id=>({id,kx:1e-6,ky:2e-7,kz:1e-6,thetaR:.06,thetaS:.4,alpha:1,n:2,Ss:2e-4,krFloor:1e-7});
function column(){
 const nodes=[],elements=[];
 for(let y=0;y<=2;y++)for(let z=0;z<=1;z++)for(let x=0;x<=1;x++)nodes.push([x,y,z]);
 const pattern=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];
 for(let j=0;j<2;j++)for(const e of pattern)elements.push(e.map(i=>4*j+i));
 const mesh=elevateTet10Mesh({nodes,elements,surface:[{nodes:[8,9,11],kind:'top'},{nodes:[8,10,11],kind:'top'}]}),fixedDofs=[];
 mesh.nodes.forEach(([x,y,z],i)=>{if(x===0||x===1)fixedDofs.push(3*i);if(y===0)fixedDofs.push(3*i+1);if(z===0||z===1)fixedDofs.push(3*i+2);});
 const hydraulic=[hyd('lower'),hyd('upper')],materials=elements.map((e,i)=>{
   const h=hydraulic[i<6?0:1],m=i<6?22:20;
   return {id:h.id,E:i<6?25000:15000,nu:.25,phi:30,psi:30,c:10,ft:0,biot:1,gammaDry:m-2,gammaSat:m,intrinsicStorage:h.Ss/gamma,mobility:[h.kx,h.ky,h.kz].map(v=>v*86400/gamma)};
 });
 const model=createUnsaturatedBiot(mesh,materials,hydraulic,{fixedDofs,gammaW:gamma}),layers=[{id:'upper',materialId:'upper',bottomElevation:1},{id:'lower',materialId:'lower',bottomElevation:0}],settings=[{id:'upper',OCR:1},{id:'lower',OCR:4}];
 return {model,mesh,layers,settings};
}
function saturatedForce(model,head){
 const f=new Float64Array(model.d),top=2;
 for(let e=0;e<model.system.tetrahedra.length;e++){
   const t=model.system.tetrahedra[e],g=model.materials[e].gammaSat;
   for(let i=0;i<10;i++)f[3*t.ids[i]+1]-=g*t.volume*(i<4?-.05:.2);
 }
 for(const face of model.mesh.surface){
   const pressure=gamma*(head-top);
   for(const i of face.quadraticNodes.slice(3))f[3*i+1]-=pressure/6;
 }
 return f;
}
test('K0 NC, OCR exponent and explicit override retain distinct provenance',()=>{
 const m={id:'clay',phi:30};
 near(materialK0(m,{OCR:1}).K0,.5);near(materialK0(m,{OCR:4}).K0,1);
 const r=materialK0(m,{OCR:2,K0:.72});near(r.K0,.72);assert.equal(r.method,'explicit K0');
 for(const b of [{OCR:.9},{OCR:NaN},{OCR:2,K0:0},{OCR:21}])assert.throws(()=>materialK0(m,b),/Invalid K0/);
});
test('independent layered submerged column: vertical effective stress, K0 ratios, zero equilibrium correction and stress origin',()=>{
 const {model,layers,settings}=column(),head=2.5,seed=buildK0Seed(model,{layers,settings,head,topElevation:2,topAt:()=>2}),f=saturatedForce(model,head);
 for(const g of seed.gauss){
   const y=g.xyz[1],expected=y>=1?(20-gamma)*(2-y):(20-gamma)+(22-gamma)*(1-y),K0=y>=1?.5:1;
   near(g.effectiveVerticalCompression,expected,1e-9);near(g.effectiveHorizontalCompression,K0*expected,1e-9);
   near(g.preconsolidationVerticalIndicator,(y>=1?1:4)*expected,1e-9);
 }
 const a=seedK0State(model,seed,f);assert.ok(a.initialForceMismatch<1e-10);
 const laws=coupledPlasticLaws(model),r=stepCoupledPlastic(model,a.state,f,seed.pressure,laws,{dt:0,mechanicalTolerance:1e-8});
 assert.ok(r.state.u.every(v=>Math.abs(v)<1e-10));assert.ok(r.state.history.every(v=>v===0));assert.deepEqual(r.state.stressOrigin,seed.stress);
 const base=rebaseCoupledPlastic(model,r.state),audit=auditSafetyState(model,base,laws);
 assert.ok(audit.stressError<1e-9);assert.ok(audit.forceResidual<1e-8);
 // The origin remains fixed during a subsequent load change; the elastic
 // stress audit reconstructs sigma_origin+C:(epsilon-epsilon_p).
 const f2=Float64Array.from(f,(v,i)=>v+(i%3===1&&model.mesh.nodes[Math.floor(i/3)][1]===2?-.01:0));
 const r2=stepCoupledPlastic(model,base,f2,base.p,laws,{dt:0,mechanicalTolerance:1e-8});
 assert.ok(auditSafetyState(model,r2.state,laws).stressError<1e-7);
 assert.deepEqual(r2.state.stressOrigin,seed.stress);
 const bad={...r2.state,stressOrigin:new Float64Array(seed.stress)};bad.stressOrigin[0]+=1;
 assert.throws(()=>auditSafetyState(model,bad,laws),/Safety state audit failed/);
});
test('unsaturated overburden integrated analytically for n=2, no water pressure above ground',()=>{
 const {model,layers,settings}=column(),head=1.5,seed=buildK0Seed(model,{layers,settings,head,topElevation:2,topAt:()=>2});
 // Independent primitive for n=2, alpha=1: integral Se dh = asinh(h).
 const U=y=>y<=head?head-y:-Math.asinh(y-head);
 for(const g of seed.gauss){
   const y=g.xyz[1],m=y>=1?20:22,lower=y<1;
   const weight=(a,b,G)=> (G-2)*(b-a)+2*(U(a)-U(b));
   const total=lower?weight(y,1,22)+weight(1,2,20):weight(y,2,20);
   near(g.totalVerticalCompression,total,2e-7);
   near(g.equivalentPressure,gamma*U(y),2e-7);
   near(g.effectiveVerticalCompression,total-gamma*U(y),2e-7);
 }
});
test('invalid initial yield or layer configuration is rejected rather than clipped',()=>{
 const {model,layers,settings}=column(),args={layers,settings,head:2.5,topElevation:2,topAt:()=>2};
 assert.throws(()=>buildK0Seed(model,{...args,settings:[{id:'upper',OCR:1,K0:5},{id:'lower',OCR:4,K0:5}]}),/violates effective stress\/yield/);
 assert.throws(()=>buildK0Seed(model,{...args,settings:[{id:'upper',OCR:1}]}),/not covered/);
 assert.throws(()=>buildK0Seed(model,{...args,topAt:()=>.1}),/outside K0 column/);
});
test('bank geostatic relaxation, checkpoint origin reconstruction and unchanged-state strength audit',()=>{
 const c=trialCoupledPlasticBank(),used=new Set(c.flow.mechanical.project.layers.map(l=>l.materialId));
 c.initialStress={method:'k0-overburden',materials:c.flow.mechanical.materials.filter(m=>used.has(m.id)).map(m=>({id:m.id,OCR:1}))};
 c.flow.finalRiver=c.flow.initialRiver;c.flow.drawdownDays=.25;c.flow.durationDays=.25;c.outputDays=[0,.25];c.drawdownDt=.25;
 const r=runCoupledPlasticBank(c);
 assert.equal(r.status,'complete',r.reason);assert.equal(r.initialStress.relaxationStatus,'accepted');
 assert.ok(r.initialStress.initialForceMismatch>1e-4);assert.ok(r.initLog.at(-1).mechanicalResidual<=c.mechanicalTolerance);
 const a=restoreBankSafety(r);assert.ok(a.source.audit.stressError<1e-6);
 assert.ok(a.state.stressOrigin.some(v=>v!==0));const study=continueCoupledSafety(a.model,a.state,{maxMultiplier:1});
 assert.equal(study.lastConverged,1);assert.equal(study.certifiedFS,null);
 const bad=structuredClone(r);bad.checkpoint.stressOrigin[0]+=1;assert.throws(()=>restoreBankSafety(bad),/K0 stress origin mismatch/);
});
