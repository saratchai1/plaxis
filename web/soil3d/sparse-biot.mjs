/**
 * General small-strain saturated linear Biot, mixed Tet10 displacement/Tet4
 * gauge pore pressure. Units m, kN, kPa, day. No dense K or pressure Schur.
 * K u = f + Q^T p; zeta = Q u + M p;
 * zeta_n-zeta_old + dt H(p_n+gammaW*y) = prescribed fluid input.
 * Essential mechanical supports are homogeneous. No plasticity/unsaturated law.
 */
import { createTet10System, solveTet10System } from './tet10.mjs';
import { solveSparseSystem } from './fem.mjs';

export const SPARSE_BIOT_VERSION='0.7-saturated-experimental';
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const norm=a=>Math.sqrt(dot(a,a));
const sum=a=>a.reduce((s,v)=>s+v,0);
const finiteVector=(v,n)=>v&&v.length===n&&Array.from(v).every(Number.isFinite);
function csr(rows){
  const rowPtr=new Int32Array(rows.length+1),cols=[],values=[],diagonal=new Float64Array(rows.length);
  for(let i=0;i<rows.length;i++){for(const [j,v] of [...rows[i]].sort((a,b)=>a[0]-b[0]))if(v!==0){cols.push(j);values.push(v);if(j===i)diagonal[i]=v;}rowPtr[i+1]=cols.length;}
  return {rowPtr,colIndex:Int32Array.from(cols),values:Float64Array.from(values),diagonal};
}
function add(rows,i,j,v){rows[i].set(j,(rows[i].get(j)||0)+v);}
function mv(A,x){const y=new Float64Array(A.rowPtr.length-1);for(let i=0;i<y.length;i++)for(let j=A.rowPtr[i];j<A.rowPtr[i+1];j++)y[i]+=A.values[j]*x[A.colIndex[j]];return y;}
function transposeMv(A,x,n){const y=new Float64Array(n);for(let i=0;i<x.length;i++)for(let j=A.rowPtr[i];j<A.rowPtr[i+1];j++)y[A.colIndex[j]]+=A.values[j]*x[i];return y;}
function validateMaterial(m){
  if(!m||![m.E,m.nu,m.biot,m.intrinsicStorage,...(m.mobility??[])].every(Number.isFinite)||m.E<=0||m.nu<=-1||m.nu>=.499||m.biot<0||m.biot>1||m.intrinsicStorage<0||(!m.biot&&!m.intrinsicStorage)||m.mobility?.length!==3||m.mobility.some(v=>v<=0))throw Error('Invalid saturated Biot material');
}
export function createSparseBiot(mesh,materials,{fixedDofs,gammaW=9.81,elasticTolerance=1e-10,elasticMaxIterations=6000}={}){
  if(mesh.elementType!=='tet10'||!Number.isInteger(mesh.cornerNodeCount)||mesh.cornerNodeCount<=0||mesh.elements.some(e=>e.length!==10))throw Error('Mixed Biot requires conforming straight Tet10 mesh');
  if(!Number.isFinite(gammaW)||gammaW<=0||!Number.isFinite(elasticTolerance)||elasticTolerance<1e-13||elasticTolerance>1e-7||!Number.isInteger(elasticMaxIterations)||elasticMaxIterations<1)throw Error('Invalid Biot solver controls');
  const mats=Array.isArray(materials)?materials:mesh.elements.map(()=>materials);
  if(mats.length!==mesh.elements.length)throw Error('Missing Biot element material');mats.forEach(validateMaterial);
  const system=createTet10System(mesh,mats,fixedDofs===undefined?{}:{fixedDofs});
  const n=mesh.cornerNodeCount,d=mesh.nodes.length*3,k=system.freeDofs.length;
  const Qrows=Array.from({length:n},()=>new Map()),Mrows=Array.from({length:n},()=>new Map()),Hrows=Array.from({length:n},()=>new Map()),approx=new Float64Array(n);
  for(let e=0;e<system.tetrahedra.length;e++){
    const t=system.tetrahedra[e],m=mats[e],Kdr=m.E/(3*(1-2*m.nu));
    for(let a=0;a<4;a++){
      const i=t.cornerIds[a];if(i>=n)throw Error('Pressure corner index outside mesh');
      approx[i]+=t.volume*m.biot**2/(4*Kdr);
      for(let b=0;b<4;b++){const j=t.cornerIds[b];
        add(Mrows,i,j,m.intrinsicStorage*t.volume*(a===b?.1:.05));
        add(Hrows,i,j,t.volume*t.cornerGradients[a].reduce((s,v,l)=>s+v*m.mobility[l]*t.cornerGradients[b][l],0));}
      for(const q of t.quadrature){const w=t.volume*q.weight*m.biot*q.bary[a];for(let b=0;b<10;b++)for(let l=0;l<3;l++)add(Qrows,i,3*t.ids[b]+l,w*q.gradients[b][l]);}
    }
  }
  const Q=csr(Qrows),M=csr(Mrows),H=csr(Hrows);
  // Keep Q full for reaction checks and reduce only when applying K inverse.
  const reduce=f=>Float64Array.from(system.freeDofs,i=>f[i]);
  const expand=v=>{const x=new Float64Array(d);system.freeDofs.forEach((i,j)=>x[i]=v[j]);return x;};
  const stats={elasticSolves:0,elasticIterations:0,maxElasticResidual:0};
  const solveK=f=>{const b=reduce(f);stats.elasticSolves++;const r=solveSparseSystem(system,b,{tolerance:elasticTolerance,maxIterations:elasticMaxIterations});stats.elasticIterations+=r.iterations;stats.maxElasticResidual=Math.max(stats.maxElasticResidual,r.relativeResidual);return expand(r.x);};
  const q=u=>mv(Q,u),qt=p=>transposeMv(Q,p,d),mass=p=>mv(M,p),diffusion=p=>mv(H,p);
  return {mesh,materials:mats,system,n,d,k,Q,M,H,approx,stats,solveK,q,qt,mass,diffusion,
    zeta:(u,p)=>{const a=q(u),b=mass(p);return Float64Array.from(a,(v,i)=>v+b[i]);},
    gravity:Float64Array.from(mesh.nodes.slice(0,n),p=>gammaW*p[1]),
    storageNnz:M.values.length,diffusionNnz:H.values.length,couplingNnz:Q.values.length,elasticNnz:system.values.length,gammaW};
}
function pressureMask(bc,n){if(!bc||bc.length!==n||Array.from(bc).some(v=>typeof v!=='number'||(!Number.isFinite(v)&&!Number.isNaN(v))))throw Error('Invalid pressure boundary; free nodes must be NaN');return Array.from({length:n},(_,i)=>i).filter(i=>Number.isNaN(bc[i]));}
function restrictMatrix(A,free,n,extra=null,B=null,dt=0){
  const ix=new Int32Array(n).fill(-1);free.forEach((i,k)=>ix[i]=k);
  const rows=Array.from({length:free.length},()=>new Map());
  for(let i=0;i<free.length;i++){
    const a=free[i];for(let j=A.rowPtr[a];j<A.rowPtr[a+1];j++){const c=ix[A.colIndex[j]];if(c>=0)add(rows,i,c,A.values[j]);}
    if(B&&dt)for(let j=B.rowPtr[a];j<B.rowPtr[a+1];j++){const c=ix[B.colIndex[j]];if(c>=0)add(rows,i,c,dt*B.values[j]);}
    if(extra)add(rows,i,i,extra[a]);
  }return csr(rows);
}
/** Initial mechanical equilibrium at an explicitly specified pressure field. */
export function biotEquilibrium(model,f,p){
  if(!finiteVector(f,model.d)||!finiteVector(p,model.n))throw Error('Invalid initial Biot vectors');
  const rhs=model.qt(p);for(let i=0;i<rhs.length;i++)rhs[i]+=f[i];
  const u=model.solveK(rhs);
  return {u,p:Float64Array.from(p),f:Float64Array.from(f),content:model.zeta(u,p)};
}
/** Saturated steady Darcy solution in total head (converted to pressure units).
 * Used for initial state, not an unsaturated or seepage-face solution. */
export function steadyBiotPressure(model,bc,{tolerance=1e-10}={}){
  const free=pressureMask(bc,model.n);if(free.length===model.n)throw Error('Steady Darcy requires a prescribed pressure');
  const anchor=Array.from(bc).findIndex(Number.isFinite),datum=bc[anchor]+model.gravity[anchor];
  // Work with head differences, removing the large arbitrary elevation datum.
  const h=Float64Array.from(bc,(v,i)=>Number.isFinite(v)?v+model.gravity[i]-datum:0);
  if(free.length){const rhs=model.diffusion(h),A=restrictMatrix(model.H,free,model.n),b=Float64Array.from(free,i=>-rhs[i]);
    const r=solveSparseSystem(A,b,{tolerance,maxIterations:6000});free.forEach((i,k)=>h[i]=r.x[k]);}
  const p=Float64Array.from(h,(v,i)=>v+datum-model.gravity[i]),flow=model.diffusion(h);
  const residual=norm(Float64Array.from(free,i=>flow[i]))/Math.max(1e-14,norm(flow));
  if(residual>1e-6)throw Error('Steady Darcy residual failed: '+residual);
  return {pressure:p,freeResidual:residual,netBoundaryInflow:sum(Array.from({length:model.n},(_,i)=>Number.isFinite(bc[i])?flow[i]:0))};
}
function outerCG(apply,precondition,b,{tol,maxIter}){
  let x=new Float64Array(b.length),r=new Float64Array(b),bn=norm(b),scale=Math.max(bn,1e-12),err=norm(r)/scale;
  if(err<=tol)return {x,iterations:0,relativeResidual:err};
  let z=precondition(r),p=new Float64Array(z),rz=dot(r,z);
  for(let it=1;it<=maxIter;it++){
    const Ap=apply(p),den=dot(p,Ap);
    if(!(den>0&&rz>0&&Number.isFinite(den)&&Number.isFinite(rz)))throw Error('Pressure Schur lost positive definiteness');
    const a=rz/den;for(let i=0;i<x.length;i++){x[i]+=a*p[i];r[i]-=a*Ap[i];}
    err=norm(r)/scale;
    const restart=err<=tol||it%35===0;
    if(restart){const ax=apply(x);r=Float64Array.from(b,(v,i)=>v-ax[i]);err=norm(r)/scale;if(err<=tol)return {x,iterations:it,relativeResidual:err};}
    z=precondition(r);const next=dot(r,z),beta=restart?0:next/rz;for(let i=0;i<p.length;i++)p[i]=z[i]+beta*p[i];rz=next;
  }
  throw Error('Pressure Schur iteration limit; residual '+err);
}
/** Advance one backward-Euler step. dt=0 is allowed for a sealed load
 * increment. fluidInput is integrated nodal fluid volume (m³), not a rate.
 * Gravity term can be disabled only for excess-pressure benchmark problems. */
export function stepSparseBiot(model,previous,f,bc,{dt,fluidInput=null,gravity=true,tolerance=1e-7,maxIterations=200,verifyTolerance=2e-6}={}){
  const {n,d}=model;
  if(!finiteVector(previous?.u,d)||!finiteVector(previous?.p,n)||!finiteVector(previous?.f,d)||!finiteVector(f,d)||!Number.isFinite(dt)||dt<0||(!Number.isFinite(tolerance)||tolerance<1e-10||tolerance>1e-4)||!Number.isInteger(maxIterations)||maxIterations<1||!Number.isFinite(verifyTolerance)||verifyTolerance<=0||verifyTolerance>1e-4)throw Error('Invalid Biot step inputs');
  if(fluidInput!==null&&!finiteVector(fluidInput,n))throw Error('Invalid nodal fluid volume');
  const source=fluidInput===null?new Float64Array(n):Float64Array.from(fluidInput);
  const free=pressureMask(bc,n),before={...model.stats},deltaF=Float64Array.from(f,(v,i)=>v-previous.f[i]),duLoad=model.solveK(deltaF);
  const apply=v=>{const a=model.mass(v),b=model.diffusion(v),q=model.q(model.solveK(model.qt(v)));return Float64Array.from(a,(x,i)=>x+dt*b[i]+q[i]);};
  const headOld=Float64Array.from(previous.p,(v,i)=>v+(gravity?model.gravity[i]:0)),datum=headOld[0];
  for(let i=0;i<n;i++)headOld[i]-=datum;
  const oldDiff=model.diffusion(headOld),loadContent=model.q(duLoad);
  const prescribed=Float64Array.from(bc,(v,i)=>Number.isFinite(v)?v-previous.p[i]:0);
  const c=apply(prescribed),b=Float64Array.from(free,i=>source[i]-loadContent[i]-dt*oldDiff[i]-c[i]);
  let dp=prescribed.slice(),iterations=0,relativeResidual=0;
  if(free.length){
    const P=restrictMatrix(model.M,free,n,model.approx,model.H,dt);
    if(P.diagonal.some(v=>!(v>0)))throw Error('Singular pressure preconditioner');
    const lift=x=>{const z=new Float64Array(n);free.forEach((i,k)=>z[i]=x[k]);return z;};
    const schur=x=>{const z=apply(lift(x));return Float64Array.from(free,i=>z[i]);};
    // Sparse fixed-stress-like pressure preconditioner; no dense Schur assembly.
    // Use an accurate inner solve so CG remains effectively linear/SPD.
    const pre=x=>solveSparseSystem(P,x,{tolerance:1e-10,maxIterations:2000}).x;
    const result=outerCG(schur,pre,b,{tol:tolerance,maxIter:maxIterations});iterations=result.iterations;relativeResidual=result.relativeResidual;free.forEach((i,k)=>dp[i]=result.x[k]);
  }
  const pressure=Float64Array.from(previous.p,(v,i)=>v+dp[i]);for(let i=0;i<n;i++)if(Number.isFinite(bc[i]))pressure[i]=bc[i];
  // Reconstruct absolute mechanical solution and integrated reactions with the
  // independent existing Tet10 stress recovery, rather than trusting increments.
  const coupled=model.qt(pressure);for(let i=0;i<d;i++)coupled[i]+=f[i];
  const mech=solveTet10System(model.system,coupled,{tolerance:1e-9,maxIterations:6000});
  const u=mech.displacements,content=model.zeta(u,pressure),old=model.zeta(previous.u,previous.p);
  const h=Float64Array.from(pressure,(v,i)=>v+(gravity?model.gravity[i]:0));
  const h0=h[0];for(let i=0;i<n;i++)h[i]-=h0;
  const flux=model.diffusion(h);
  const fluid=Float64Array.from(content,(v,i)=>v-old[i]+dt*flux[i]-source[i]);
  let boundaryInflow=0,freeAbs=0,maxFree=0;
  for(let i=0;i<n;i++)if(Number.isFinite(bc[i]))boundaryInflow+=fluid[i];else{freeAbs+=Math.abs(fluid[i]);maxFree=Math.max(maxFree,Math.abs(fluid[i]));}
  const storageChange=sum(content)-sum(old),sourceVolume=sum(source),balance=storageChange-sourceVolume-boundaryInflow;
  const du=Float64Array.from(u,(v,i)=>v-previous.u[i]),dq=model.q(du),dm=model.mass(Float64Array.from(pressure,(v,i)=>v-previous.p[i]));
  // Scale by separately integrated physical terms, not their nearly cancelling net content.
  const fluidScale=Math.max(1e-8,sum(Array.from(dq,Math.abs))+sum(Array.from(dm,Math.abs))+dt*sum(Array.from(flux,Math.abs))+sum(Array.from(source,Math.abs)));
  const fluidRelative=freeAbs/fluidScale;
  if(![fluidRelative,balance,mech.solver.relativeResidual,mech.solver.reactionBalance].every(Number.isFinite)||fluidRelative>verifyTolerance||Math.abs(balance)>Math.max(1e-9,verifyTolerance*fluidScale)||mech.solver.relativeResidual>1e-8||mech.solver.reactionBalance>1e-6)throw Error('Independent Biot equilibrium check failed: fluid '+fluidRelative+'; balance '+balance+'; force '+mech.solver.relativeResidual);
  return {state:{u,p:pressure,f:Float64Array.from(f),content},diagnostics:{dt,iterations,relativeResidual,fluidRelative,freeFluidL1:freeAbs,maxFreeFluidResidual:maxFree,storageChange,sourceVolume,boundaryInflow,balance,mechanicalResidual:mech.solver.relativeResidual,reactionBalance:mech.solver.reactionBalance,supportReaction:mech.solver.supportReaction,
    elasticSolves:model.stats.elasticSolves-before.elasticSolves,elasticIterations:model.stats.elasticIterations-before.elasticIterations},boundaryVolume:fluid,stress:mech.effectiveStress};
}
