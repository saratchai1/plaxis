import test from 'node:test';
import assert from 'node:assert/strict';
import { createSparseBiot, biotEquilibrium, steadyBiotPressure, stepSparseBiot } from '../../web/soil3d/sparse-biot.mjs';
import { solveBiotTet10Column, trialBiotTet10Column } from '../../web/soil3d/biot-tet10-column.mjs';
import { elevateTet10Mesh, TET10_EDGES } from '../../web/soil3d/tet10.mjs';
import { buildBiotBank, runBiotBank, trialBiotBank } from '../../web/soil3d/biot-bank.mjs';
const close=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t, a+' != '+b+' tol '+t);
function column(){
 const c={...trialBiotTet10Column(),layers:4,times:[0,.1,1],timeStep:.1},ref=solveBiotTet10Column(c);
 const mesh=elevateTet10Mesh({nodes:ref.mesh.pressureNodes,elements:ref.mesh.pressureElements,surface:[]});
 const fixedDofs=[];mesh.nodes.forEach(([x,y,z],i)=>{if(x===0||x===c.width)fixedDofs.push(3*i);if(y===0)fixedDofs.push(3*i+1);if(z===0||z===c.length)fixedDofs.push(3*i+2);});
 const model=createSparseBiot(mesh,{...c,mobility:Array(3).fill(c.mobility)},{fixedDofs}),F=new Float64Array(model.d),top=[4*c.layers,4*c.layers+1,4*c.layers+2,4*c.layers+3],edges=new Map();
 for(const e of mesh.elements)TET10_EDGES.forEach(([i,j],k)=>{if(top.includes(e[i])&&top.includes(e[j]))edges.set([e[i],e[j]].sort((a,b)=>a-b).join(','),e[k+4]);});
 for(const [key,node] of edges)F[3*node+1]-=c.load*c.width*c.length*(key===top[0]+','+top[3]?2:1)/6;
 return {c,ref,model,F,top};
}
test('sparse Schur reproduces dense PR24 sealed and drained column on identical mesh/time steps',()=>{
 const {c,ref,model,F,top}=column(),bc=new Float64Array(model.n).fill(NaN);let state=biotEquilibrium(model,new Float64Array(model.d),new Float64Array(model.n));
 let r=stepSparseBiot(model,state,F,bc,{dt:0,gravity:false});state=r.state;
 function compare(s,i){s.p.forEach((v,j)=>close(v,ref.snapshots[i].pressure[j],1e-6));s.u.forEach((v,j)=>close(v,ref.snapshots[i].displacement[j],1e-10));}
 compare(state,0);top.forEach(i=>bc[i]=0);
 for(let i=1;i<c.times.length;i++){const count=Math.ceil((c.times[i]-c.times[i-1])/c.timeStep),dt=(c.times[i]-c.times[i-1])/count;for(let j=0;j<count;j++){r=stepSparseBiot(model,state,F,bc,{dt,gravity:false});state=r.state;assert.ok(r.diagnostics.fluidRelative<2e-6);close(r.diagnostics.balance,0,1e-9);}compare(state,i);}
});
function cube(){
 const nodes=[],elements=[];for(let y=0;y<=2;y++)for(let z=0;z<=2;z++)for(let x=0;x<=2;x++)nodes.push([x/2,y/2,z/2]);
 const id=(x,y,z)=>9*y+3*z+x,pattern=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];
 for(let y=0;y<2;y++)for(let z=0;z<2;z++)for(let x=0;x<2;x++){const b=[];for(let k=0;k<8;k++)b.push(id(x+(k&1),y+((k>>2)&1),z+((k>>1)&1)));for(const p of pattern)elements.push(p.map(i=>b[i]));}
 const mesh=elevateTet10Mesh({nodes,elements,surface:[]}),fixed=[];
 mesh.nodes.forEach(([x,y,z],i)=>{if(x===0)fixed.push(3*i);if(y===0)fixed.push(3*i+1);if(z===0)fixed.push(3*i+2);});
 const mat=elements.map(e=>{const y=e.reduce((s,i)=>s+nodes[i][1],0)/4;return y<.5?{E:15000,nu:.25,biot:.8,intrinsicStorage:2e-5,mobility:[.01,.003,.005]}:{E:27000,nu:.31,biot:.95,intrinsicStorage:1.5e-5,mobility:[.004,.008,.002]};});
 return {mesh,mat,fixed};
}
test('heterogeneous 3D manufactured affine displacement and pressure with independent integrated forces and fluid source',()=>{
 const {mesh,mat,fixed}=cube(),model=createSparseBiot(mesh,mat,{fixedDofs:fixed}),dt=.03,ep=[-.0004,.0002,-.0001],div=ep.reduce((a,b)=>a+b,0),grad=[2,-3,4],p0=12;
 const pExact=Float64Array.from(mesh.nodes.slice(0,model.n),([x,y,z])=>p0+grad[0]*x+grad[1]*y+grad[2]*z),uExact=Float64Array.from(mesh.nodes.flatMap((v,i)=>v.map((x,k)=>x*ep[k]))),f=new Float64Array(model.d),source=new Float64Array(model.n);
 for(let e=0;e<model.system.tetrahedra.length;e++){
   const t=model.system.tetrahedra[e],m=mat[e],mu=m.E/(2*(1+m.nu)),lambda=m.E*m.nu/((1+m.nu)*(1-2*m.nu)),s=ep.map(v=>2*mu*v+lambda*div);
   // Independent analytical uniform effective stress and affine pressure.
   for(const q of t.quadrature){
     const pressure=p0+q.point.reduce((a,v,j)=>a+v*grad[j],0),w=t.volume*q.weight;
     for(let j=0;j<10;j++)for(let k=0;k<3;k++)f[3*t.ids[j]+k]+=w*q.gradients[j][k]*(s[k]-m.biot*pressure);
     for(let j=0;j<4;j++)source[t.cornerIds[j]]+=w*q.bary[j]*(m.biot*div+m.intrinsicStorage*pressure);
   }
   for(let j=0;j<4;j++)source[t.cornerIds[j]]+=dt*t.volume*t.cornerGradients[j].reduce((a,v,k)=>a+v*m.mobility[k]*grad[k],0);
 }
 const old=biotEquilibrium(model,new Float64Array(model.d),new Float64Array(model.n)),bc=Float64Array.from(pExact,(v,i)=>mesh.nodes[i].some(x=>x===0||x===1)?v:NaN);
 const r=stepSparseBiot(model,old,f,bc,{dt,gravity:false,fluidInput:source});assert.ok(r.diagnostics.fluidRelative<2e-6);close(r.diagnostics.balance,0,1e-9);
 r.state.p.forEach((v,i)=>close(v,pExact[i],1e-5));r.state.u.forEach((v,i)=>close(v,uExact[i],1e-9));
 assert.ok(model.Q.values.length<model.n*model.d);assert.ok(model.M.values.length<model.n*model.n);
});
test('anisotropic saturated steady Darcy affine total head with no artificial gravity flux',()=>{
 const {mesh,mat,fixed}=cube();const model=createSparseBiot(mesh,mat,{fixedDofs:fixed});const bc=Float64Array.from(mesh.nodes.slice(0,model.n),([x,y,z])=>[x,y,z].some(v=>v===0||v===1)?20-model.gammaW*y:NaN);
 const r=steadyBiotPressure(model,bc);r.pressure.forEach((v,i)=>close(v,20-model.gammaW*mesh.nodes[i][1],1e-7));close(r.netBoundaryInflow,0,1e-10);
});
test('S6006 saturated bank retains original parameters, flags negative gauge pressure, and preserves no-FS contract',()=>{
 const p=trialBiotBank(),cfg={...p,flow:{...p.flow,drawdownDays:.25,durationDays:.25},outputDays:[0,.25],drawdownDt:.25};const r=runBiotBank(cfg);
 assert.equal(r.status,'complete',r.reason);assert.equal(r.lastTime,.25);assert.equal(r.sizes.elements,354);assert.equal(r.sizes.pressureNodes,126);assert.equal(r.certifiedFS,null);
 assert.ok(r.snapshots[0].pressureDiagnostics.negativeNodes>0);assert.ok(r.snapshots.at(-1).maxDisplacement>0);assert.ok(r.steps.every(v=>v.accepted&&v.fluidRelative<=cfg.verifyTolerance));assert.ok(Math.abs(r.cumulativeBalance)<1e-5);
 assert.equal(r.snapshots[0].river,p.flow.initialRiver);assert.equal(r.snapshots.at(-1).river,p.flow.finalRiver);
});
test('invalid material and incomplete boundary are rejected',()=>{const {mesh,mat,fixed}=cube();assert.throws(()=>createSparseBiot(mesh,mat.map(m=>({...m,biot:0,intrinsicStorage:0})),{fixedDofs:fixed}),/Invalid saturated Biot material/);const m=createSparseBiot(mesh,mat,{fixedDofs:fixed});assert.throws(()=>steadyBiotPressure(m,new Float64Array(m.n).fill(NaN)),/prescribed pressure/);});

test('nodal fluid input rejects non-numbers before typed array conversion', () => {
 const {model,F}=column(),bc=new Float64Array(model.n);
 const old=biotEquilibrium(model,new Float64Array(model.d),bc);
 for(const x of [null,'0',false,Infinity]) {
   const fluidInput=Array(model.n).fill(0);
   fluidInput[0]=x;
   assert.throws(()=>stepSparseBiot(model,old,F,bc,{dt:1,fluidInput}),/nodal fluid volume/);
 }
});
