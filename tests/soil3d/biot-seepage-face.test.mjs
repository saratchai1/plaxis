import test from 'node:test';
import assert from 'node:assert/strict';
import { createSparseBiot, biotEquilibrium } from '../../web/soil3d/sparse-biot.mjs';
import { elevateTet10Mesh } from '../../web/soil3d/tet10.mjs';
import { atmosphericBoundary, steadyAtmosphericBiot, stepAtmosphericBiot, solveAtmosphericSet } from '../../web/soil3d/biot-seepage-face.mjs';
import { trialAtmosphericBank, runAtmosphericBank } from '../../web/soil3d/biot-bank-seepage.mjs';

const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t, a+' != '+b+' tolerance '+t);
function cube(N=2,heterogeneous=false){
  const nodes=[],elements=[],stride=N+1;
  for(let y=0;y<=N;y++)for(let z=0;z<=N;z++)for(let x=0;x<=N;x++)nodes.push([x/N,y/N,z/N]);
  const id=(x,y,z)=>stride*stride*y+stride*z+x,pattern=[[0,1,3,7],[0,1,5,7],[0,2,3,7],[0,2,6,7],[0,4,5,7],[0,4,6,7]];
  for(let y=0;y<N;y++)for(let z=0;z<N;z++)for(let x=0;x<N;x++){
    const b=[];for(let k=0;k<8;k++)b.push(id(x+(k&1),y+((k>>2)&1),z+((k>>1)&1)));
    for(const p of pattern)elements.push(p.map(i=>b[i]));
  }
  const mesh=elevateTet10Mesh({nodes,elements,surface:[]}),fixedDofs=[];
  mesh.nodes.forEach(([x,y,z],i)=>{if(x===0)fixedDofs.push(3*i);if(y===0)fixedDofs.push(3*i+1);if(z===0)fixedDofs.push(3*i+2);});
  const materials=elements.map(e=>heterogeneous&&e.reduce((s,i)=>s+nodes[i][1],0)/4>.5?
    {E:27000,nu:.31,biot:.95,intrinsicStorage:1.5e-5,mobility:[.004,.008,.002]}:
    {E:15000,nu:.25,biot:.8,intrinsicStorage:2e-5,mobility:[.01,.003,.005]});
  return {mesh,materials,fixedDofs,model:createSparseBiot(mesh,materials,{fixedDofs})};
}
function topBoundary(model,bottom){
  return {fixed:Float64Array.from(model.mesh.nodes.slice(0,model.n),v=>v[1]===0?bottom:NaN),
    eligible:Uint8Array.from(model.mesh.nodes.slice(0,model.n),v=>Number(v[1]===1))};
}
test('steady dry surface releases all wrongly open drains and recovers exact hydrostatic no-flow pressure',()=>{
  const {model}=cube(),b=topBoundary(model,0),r=steadyAtmosphericBiot(model,b,{initialActive:b.eligible});
  assert.equal(r.audit.activeNodes,0);assert.ok(r.activeIterations>1);
  r.pressure.forEach((v,i)=>near(v,-model.gravity[i],1e-7));
  near(r.audit.inward,0,1e-12);near(r.audit.outward,0,1e-12);near(r.waterBalanceRate,0,1e-10);
});
test('steady saturated vertical slab discharges at atmosphere with analytic Darcy flux',()=>{
  const {model,materials}=cube(),g=model.gammaW,b=topBoundary(model,2*g),r=steadyAtmosphericBiot(model,b);
  assert.equal(r.audit.activeNodes,9);assert.equal(r.audit.inactiveNodes,0);
  r.pressure.forEach((v,i)=>near(v,2*g*(1-model.mesh.nodes[i][1]),1e-7));
  near(r.audit.outward,materials[0].mobility[1]*g,1e-9);
  near(r.audit.inward,0,1e-12);near(r.waterBalanceRate,0,1e-10);
});
test('manufactured full 3D mixed seepage-face Biot state matches independent force, pressure, displacement and fluid volumes',()=>{
  const {model,mesh,materials}=cube(2,true),dt=.04,ep=[-.0004,.0002,-.0001],div=ep.reduce((a,b)=>a+b,0),grad=[-2,0,0];
  const pExact=Float64Array.from(mesh.nodes.slice(0,model.n),v=>-2*v[0]),uExact=Float64Array.from(mesh.nodes.flatMap(v=>v.map((x,k)=>x*ep[k]))),f=new Float64Array(model.d),source=new Float64Array(model.n);
  for(let e=0;e<model.system.tetrahedra.length;e++){
    const t=model.system.tetrahedra[e],m=materials[e],mu=m.E/(2*(1+m.nu)),lambda=m.E*m.nu/((1+m.nu)*(1-2*m.nu)),s=ep.map(v=>2*mu*v+lambda*div);
    for(const q of t.quadrature){
      const pressure=-2*q.point[0],w=t.volume*q.weight;
      for(let j=0;j<10;j++)for(let k=0;k<3;k++)f[3*t.ids[j]+k]+=w*q.gradients[j][k]*(s[k]-m.biot*pressure);
      for(let j=0;j<4;j++)source[t.cornerIds[j]]+=w*q.bary[j]*(m.biot*div+m.intrinsicStorage*pressure);
    }
    for(let j=0;j<4;j++)source[t.cornerIds[j]]+=dt*t.volume*t.cornerGradients[j].reduce((a,v,k)=>a+v*m.mobility[k]*grad[k],0);
  }
  const fixed=Float64Array.from(pExact,(v,i)=>mesh.nodes[i][1]===0?v:NaN),eligible=Uint8Array.from(mesh.nodes.slice(0,model.n),v=>Number(v[1]===1));
  let out=0;
  // Manufactured nodal outward exchange on the three top x=0 nodes.
  for(let i=0;i<model.n;i++)if(eligible[i]&&mesh.nodes[i][0]===0){source[i]+=.0002;out+=.0002;}
  const prev=biotEquilibrium(model,new Float64Array(model.d),new Float64Array(model.n)),copy=Array.from(prev.p);
  const r=stepAtmosphericBiot(model,prev,f,{fixed,eligible},{dt,gravity:false,fluidInput:source,initialActive:eligible,tolerance:1e-8});
  r.state.p.forEach((v,i)=>near(v,pExact[i],1e-5));
  r.state.u.forEach((v,i)=>near(v,uExact[i],1e-9));
  assert.deepEqual(Array.from(prev.p),copy);assert.equal(r.audit.activeNodes,3);assert.equal(r.audit.inactiveNodes,6);
  near(r.audit.outward,out,1e-8);near(r.audit.inward,0,1e-9);near(r.diagnostics.balance,0,1e-8);
  assert.ok(r.diagnostics.fluidRelative<2e-6);assert.ok(r.trace.some(v=>v.release>0));
});
test('primal-dual sign audit activates a pressurized free face and rejects inward reactions; no post-solve pressure clipping',()=>{
  // SPD 2x2 Schur problem A p = b + reaction, with p<=0.
  // Desired p=(0,-1), reactions=(-1,0); A=[[2,-1],[-1,2]], b=(2,-2).
  const solve=bc=>{
    let p=[0,0];if(Number.isFinite(bc[0])&&Number.isFinite(bc[1]))p=[0,0];
    else if(Number.isFinite(bc[0]))p=[0,-1];else if(Number.isFinite(bc[1]))p=[1,0];else p=[2/3,-2/3];
    return {pressure:p,exchange:[2*p[0]-p[1]-2,-p[0]+2*p[1]+2]};
  };
  const r=solveAtmosphericSet({n:2,fixed:[NaN,NaN],eligible:[1,1],initialPressure:[-1,-1],solve});
  assert.deepEqual(Array.from(r.active),[1,0]);assert.deepEqual(r.pressure,[0,-1]);near(r.audit.outward,1);near(r.audit.inward,0);
  assert.throws(()=>solveAtmosphericSet({n:2,fixed:[0,NaN],eligible:[1,1],initialPressure:[0,0],solve}),/overlapping/);
  assert.throws(()=>solveAtmosphericSet({n:2,fixed:[NaN,NaN],eligible:[1,1],initialPressure:[-1,-1],solve,maxActiveIterations:1}),/did not converge/);
});
test('S6006 short full-drop saturated trial has no imposed atmospheric inflow and preserves unresolved physical flags',()=>{
  const p=trialAtmosphericBank(),c={...p,flow:{...p.flow,drawdownDays:.25,durationDays:.25},outputDays:[0,.25],drawdownDt:.25};
  const r=runAtmosphericBank(c);assert.equal(r.status,'complete',r.reason);assert.equal(r.lastTime,.25);assert.equal(r.certifiedFS,null);
  assert.equal(r.sizes.elements,354);assert.equal(r.initialAudit.activeNodes,0);
  assert.ok(r.steps.every(s=>s.accepted&&s.faceAudit.inward<=c.exchangeTolerance&&s.faceAudit.maxPositivePressure<=c.pressureTolerance));
  assert.ok(r.snapshots.at(-1).exposedDrainInflow<=c.exchangeTolerance*r.steps.length);assert.ok(r.snapshots.at(-1).pressureDiagnostics.negativeGauss>0);
  assert.ok(Math.abs(r.cumulativeBalance)<1e-5);assert.equal(r.snapshots.at(-1).river,p.flow.finalRiver);
});
