import test from 'node:test';
import assert from 'node:assert/strict';
import { createSparseBiot, biotEquilibrium, stepSparseBiot } from '../../web/soil3d/sparse-biot.mjs';
import { elevateTet10Mesh, tet10Shape } from '../../web/soil3d/tet10.mjs';
import { createUnsaturatedBiot, effectivePorePressure, unsaturatedLaw, unsaturatedTerms, evaluateUnsaturated, unsaturatedEquilibrium, stepUnsaturatedBiot, stepAtmosphericUnsaturated } from '../../web/soil3d/unsaturated-biot.mjs';
import { trialUnsaturatedBank, runUnsaturatedBank } from '../../web/soil3d/biot-bank-unsaturated.mjs';

const gamma=9.81,near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tolerance '+t);
const h={id:'a',kx:1e-6,ky:3e-7,kz:5e-7,thetaR:.06,thetaS:.4,alpha:.8,n:2,Ss:2e-4,krFloor:1e-7};
function law(p,h){const v=-Math.min(0,p)/gamma,x=h.alpha*v,Se=1/Math.sqrt(1+x*x),pi=p>=0?p:-gamma*Math.asinh(x)/h.alpha,theta=h.thetaR+(h.thetaS-h.thetaR)*Se,kr=Math.max(h.krFloor,Math.sqrt(Se)*(1-x/Math.sqrt(1+x*x))**2);return {Se,pi,theta,kr};}
function cube({heterogeneous=false,alpha=.9,constantWeight=false,N=2}={}){
  const nodes=[],elements=[],stride=N+1;
  for(let y=0;y<=N;y++)for(let z=0;z<=N;z++)for(let x=0;x<=N;x++)nodes.push([x/N,y/N,z/N]);
  const id=(x,y,z)=>stride*stride*y+stride*z+x,pattern=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];
  for(let y=0;y<N;y++)for(let z=0;z<N;z++)for(let x=0;x<N;x++){const b=[];for(let k=0;k<8;k++)b.push(id(x+(k&1),y+((k>>2)&1),z+((k>>1)&1)));for(const p of pattern)elements.push(p.map(i=>b[i]));}
  const mesh=elevateTet10Mesh({nodes,elements,surface:[]}),fixedDofs=[];
  mesh.nodes.forEach(([x,y,z],i)=>{if(x===0)fixedDofs.push(3*i);if(y===0)fixedDofs.push(3*i+1);if(z===0)fixedDofs.push(3*i+2);});
  const hyd=[h,{...h,id:'b',kx:2e-7,ky:5e-7,kz:1e-7,alpha:1.4,thetaS:.43,Ss:1e-4}];
  const materials=elements.map(e=>{const k=heterogeneous&&e.reduce((s,i)=>s+nodes[i][1],0)/4>.5?1:0,a=hyd[k];return {id:a.id,E:k?27000:15000,nu:k?.31:.25,biot:alpha,intrinsicStorage:a.Ss/gamma,mobility:[a.kx,a.ky,a.kz].map(v=>v*86400/gamma),gammaDry:constantWeight?20:18,gammaSat:20};});
  const model=createUnsaturatedBiot(mesh,materials,hyd,{fixedDofs,gammaW:gamma});
  return {mesh,materials,hyd,fixedDofs,model};
}
test('equivalent pressure integral equals analytic asinh for n=2; derivative and saturated limit',()=>{
 for(const p of [-1000,-100,-10,-.001,0,10,100]){
   const a=unsaturatedLaw(p,h,gamma);near(a.pi,law(p,h).pi,2e-7);near(a.Se,law(p,h).Se,1e-12);
   const d=(effectivePorePressure(p+1e-5,h,gamma)-effectivePorePressure(p-1e-5,h,gamma))/2e-5;near(d,a.Se,1e-7);
   if(p>=0){near(a.pi,p);near(a.kr,1);near(a.storagePressure,p);}
 }
});
test('saturated mixed Tet10/Tet4 limit reproduces sparse Biot on identical mesh, loads and boundaries',()=>{
 const {model,mesh,materials,fixedDofs}=cube({heterogeneous:true}),base=createSparseBiot(mesh,materials,{fixedDofs,gammaW:gamma});
 const initial=Float64Array.from(mesh.nodes.slice(0,model.n),v=>40-gamma*v[1]),f0=new Float64Array(model.d),f=new Float64Array(model.d);
 for(let i=0;i<mesh.nodes.length;i++)if(mesh.nodes[i][1]===1)f[3*i+1]=-.05;
 const bc=Float64Array.from(initial,(v,i)=>mesh.nodes[i][1]===0?v:NaN),old=biotEquilibrium(base,f0,initial),previous=unsaturatedEquilibrium(model,f0,initial);
 const a=stepSparseBiot(base,old,f,bc,{dt:.2}),b=stepUnsaturatedBiot(model,previous,f,bc,{dt:.2,tolerance:1e-8});
 assert.ok(b.state.p.every(v=>v>0));b.state.p.forEach((v,i)=>near(v,a.state.p[i],2e-5));b.state.u.forEach((v,i)=>near(v,a.state.u[i],2e-9));near(b.diagnostics.boundaryInflow,a.diagnostics.boundaryInflow,1e-8);near(b.diagnostics.retentionChange,0,1e-12);
});
test('independent mixed saturated/unsaturated heterogeneous manufactured 3D state',()=>{
 const {model,mesh,materials,hyd}=cube({heterogeneous:true}),dt=.04,ep=[-.0004,.0002,-.0001],div=ep.reduce((a,b)=>a+b,0),grad=[12,3,-2],p0=-8;
 const pExact=Float64Array.from(mesh.nodes.slice(0,model.n),v=>p0+v.reduce((a,x,j)=>a+x*grad[j],0)),uExact=Float64Array.from(mesh.nodes.flatMap(v=>v.map((x,k)=>x*ep[k]))),f=new Float64Array(model.d),source=new Float64Array(model.n);
 const zero=new Float64Array(model.n),f0=new Float64Array(model.d);
 const previous=unsaturatedEquilibrium(model,f0,zero,{referenceU:new Float64Array(model.d)});
 for(let e=0;e<model.system.tetrahedra.length;e++){
   const t=model.system.tetrahedra[e],m=materials[e],h=hyd.find(v=>v.id===m.id),nodal=t.cornerIds.map(i=>law(pExact[i],h)),kr=nodal.reduce((a,v)=>a+v.kr,0)/4;
   const mu=m.E/(2*(1+m.nu)),lambda=m.E*m.nu/((1+m.nu)*(1-2*m.nu)),s=ep.map(v=>2*mu*v+lambda*div);
   for(let a=0;a<4;a++){
     const i=t.cornerIds[a];source[i]+=t.volume*(nodal[a].theta-h.thetaS)/4;
     for(let b=0;b<4;b++)source[i]+=m.intrinsicStorage*t.volume*(a===b?.1:.05)*Math.max(0,pExact[t.cornerIds[b]]);
     source[i]+=dt*t.volume*kr*t.cornerGradients[a].reduce((s,g,j)=>s+g*m.mobility[j]*(grad[j]+(j===1?gamma:0)),0);
   }
   for(const q of t.quadrature){
     const w=t.volume*q.weight,N=tet10Shape(q.bary),pi=q.bary.reduce((a,v,j)=>a+v*nodal[j].pi,0),se=q.bary.reduce((a,v,j)=>a+v*nodal[j].Se,0);
     for(let j=0;j<10;j++)for(let k=0;k<3;k++)f[3*t.ids[j]+k]+=w*q.gradients[j][k]*(s[k]-m.biot*pi)-(k===1?w*N[j]*(m.gammaSat-m.gammaDry)*(1-se):0);
     for(let a=0;a<4;a++)source[t.cornerIds[a]]+=w*q.bary[a]*m.biot*nodal[a].Se*div;
   }
 }
 const bc=Float64Array.from(pExact,(v,i)=>mesh.nodes[i].some(x=>x===0||x===1)?v:NaN),r=stepUnsaturatedBiot(model,previous,f,bc,{dt,fluidInput:source,tolerance:1e-8});
 assert.ok(r.state.p.some(v=>v<0)&&r.state.p.some(v=>v>0));r.state.p.forEach((v,i)=>near(v,pExact[i],2e-5));r.state.u.forEach((v,i)=>near(v,uExact[i],2e-9));
 near(r.diagnostics.balance,0,1e-7);assert.ok(r.diagnostics.fluidRelative<2e-6);assert.ok(Math.abs(r.diagnostics.strainStorageChange)>1e-5);
});
test('reciprocal unsaturated coupling: pressure-force derivative equals deformation-content derivative (fixed weight)',()=>{
 const {model,mesh}=cube({constantWeight:true,N:1}),p=new Float64Array(model.n).fill(-12),dp=Float64Array.from(p,(_,i)=>.2+.1*i),u=Float64Array.from(mesh.nodes.flatMap(v=>v.map(x=>-.001*x))),eps=1e-4;
 const a=unsaturatedTerms(model,Float64Array.from(p,(v,i)=>v+eps*dp[i])),b=unsaturatedTerms(model,Float64Array.from(p,(v,i)=>v-eps*dp[i]));
 const lhs=a.rhs.reduce((s,v,i)=>s+u[i]*(v-b.rhs[i])/(2*eps),0);
 const f=new Float64Array(model.d),r=evaluateUnsaturated(model,f,p),c=evaluateUnsaturated(model,f,p,Float64Array.from(r.u,(v,i)=>v-u[i]));
 const rhs=c.strainContent.reduce((s,v,i)=>s+v*dp[i],0);near(lhs,rhs,1e-10);
});
test('unsaturated hydrostatic initial equilibrium has no flux and unchanged state under no new load',()=>{
 const {model,mesh}=cube({heterogeneous:true}),p=Float64Array.from(mesh.nodes.slice(0,model.n),v=>gamma*(.5-v[1])),f=new Float64Array(model.d),old=unsaturatedEquilibrium(model,f,p),bc=Float64Array.from(p,(v,i)=>mesh.nodes[i][1]===0?v:NaN);
 const terms=unsaturatedTerms(model,p);assert.ok(terms.flux.every(v=>Math.abs(v)<1e-12));
 const b={fixed:bc,eligible:Uint8Array.from(mesh.nodes.slice(0,model.n),v=>Number(v[1]===1))},r=stepAtmosphericUnsaturated(model,old,f,b,{dt:.1});
 r.state.p.forEach((v,i)=>near(v,p[i],1e-7));near(r.audit.inward,0,1e-12);near(r.audit.outward,0,1e-12);
});
test('S6006 variably saturated bank full drawdown on preview mesh with atmosphere and deformation storage',()=>{
 const p=trialUnsaturatedBank(),c={...p,flow:{...p.flow,drawdownDays:.25,durationDays:.25},outputDays:[0,.25],drawdownDt:.25};
 const r=runUnsaturatedBank(c);assert.equal(r.status,'complete',r.reason);assert.equal(r.lastTime,.25);assert.equal(r.certifiedFS,null);
 assert.equal(r.sizes.elements,354);assert.ok(r.snapshots.at(-1).fields.minSe<.99);assert.ok(r.snapshots.at(-1).fields.unsaturatedGauss>0);
 assert.ok(r.steps.filter(s=>s.accepted).every(s=>s.faceAudit.inward<=c.exchangeTolerance&&s.faceAudit.maxPositivePressure<=c.pressureTolerance&&s.fluidRelative<=c.verifyTolerance));
 assert.ok(Math.abs(r.snapshots.at(-1).strainStorageChange)>1e-5);assert.ok(Math.abs(r.cumulativeBalance)<1e-4);
});
