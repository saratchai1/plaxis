/**
 * Experimental variably saturated elastic mixed Tet10/Tet4 poromechanics.
 * Pressure p [kPa], y upwards, time days. Effective pressure Π'(p)=Se(p),
 * Π(0)=0, Π=p when saturated. This is an explicit energy-conjugate
 * research closure, NOT a claim of PLAXIS Bishop/unsaturated constitutive parity.
 * Mechanical: K u = f_sat + buoyancy-weight correction + Q^T Π.
 * Fluid: zeta_i = retention_i + M max(p,0) + sum_e Se_ei Q_ei (u-u_ref).
 * The last term is exactly reciprocal to the pressure derivative of the
 * effective-pressure force, excluding the separately modeled gravity load.
 */
import { createSparseBiot } from './sparse-biot.mjs';
import { hydraulicLaw, validateHydraulic } from './seepage-fem.mjs';
import { tet10Shape, solveTet10System } from './tet10.mjs';
import { solveSparseSystem } from './fem.mjs';
import { solveAtmosphericSet } from './biot-seepage-face.mjs';

export const UNSAT_BIOT_VERSION='0.9-unsaturated-elastic-experimental';
const sum=a=>a.reduce((s,v)=>s+v,0);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const norm=a=>Math.sqrt(dot(a,a));
const valid=(a,n)=>a&&a.length===n&&Array.from(a).every(Number.isFinite);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const L1=a=>sum(Array.from(a,Math.abs));
const SQRT=Math.sqrt;
const G8=[[-.9602898564975363,.1012285362903763],[-.7966664774136267,.2223810344533745],[-.525532409916329,.3137066458778873],[-.1834346424956498,.362683783378362], [.1834346424956498,.362683783378362],[.525532409916329,.3137066458778873],[.7966664774136267,.2223810344533745],[.9602898564975363,.1012285362903763]];
/** Integral of effective saturation from zero pressure. Logarithmic panels
 * resolve the air-entry scale even for strong suction. Never clip p. */
export function effectivePorePressure(p,h,gammaW){
  if(!finite(p)||!finite(gammaW)||gammaW<=0)throw Error('Invalid pressure units');
  if(p>=0)return p;
  const length=-p/gammaW,alpha=h.alpha,b=1-1/h.n;
  const f=x=>Math.pow(1+Math.pow(alpha*x,h.n),-b);
  // Integrate on panels whose upper/lower ratio is at most 2 after entry.
  let a=0,total=0,edge=Math.min(length,.25/alpha),count=0;
  while(a<length){
    const z=Math.min(length,edge),mid=(a+z)/2,half=(z-a)/2;
    total+=half*sum(G8.map(([x,w])=>w*f(mid+half*x)));a=z;edge*=2;
    if(++count>128)throw Error('Effective pressure integration exceeded range');
  }
  return -gammaW*total;
}
export function unsaturatedLaw(p,h,gammaW){
  const r=hydraulicLaw(p/gammaW,h);
  return {...r,pi:effectivePorePressure(p,h,gammaW),dSe:p<0?r.capacity/(gammaW*(h.thetaS-h.thetaR)):0,
    dTheta:p<0?r.capacity/gammaW:0,storagePressure:Math.max(p,0)};
}
function csr(rows){
  const rp=new Int32Array(rows.length+1),col=[],val=[],diag=new Float64Array(rows.length);
  rows.forEach((row,i)=>{for(const [j,v] of [...row].sort((a,b)=>a[0]-b[0]))if(v!==0){col.push(j);val.push(v);if(i===j)diag[i]=v;}rp[i+1]=col.length;});
  return {rowPtr:rp,colIndex:Int32Array.from(col),values:Float64Array.from(val),diagonal:diag};
}
function add(rows,i,j,v){rows[i].set(j,(rows[i].get(j)||0)+v);}
function mv(A,x){const y=new Float64Array(A.rowPtr.length-1);for(let i=0;i<y.length;i++)for(let j=A.rowPtr[i];j<A.rowPtr[i+1];j++)y[i]+=A.values[j]*x[A.colIndex[j]];return y;}
function reduced(A,free,n){
  const ix=new Int32Array(n).fill(-1);free.forEach((v,i)=>ix[v]=i);
  const rows=Array.from({length:free.length},()=>new Map());
  free.forEach((v,i)=>{for(let j=A.rowPtr[v];j<A.rowPtr[v+1];j++){const k=ix[A.colIndex[j]];if(k>=0)add(rows,i,k,A.values[j]);}});
  return csr(rows);
}
export function createUnsaturatedBiot(mesh,materials,hydraulics,options={}){
  const base=createSparseBiot(mesh,materials,options);
  return attachUnsaturatedLaw(base,hydraulics);
}
export function attachUnsaturatedLaw(base,hydraulics){
  const lookup=new Map();
  for(const h of hydraulics){validateHydraulic(h);if(lookup.has(h.id))throw Error('Duplicate hydraulic law');lookup.set(h.id,{...h});}
  const tets=base.system.tetrahedra.map((t,e)=>{
    const m=base.materials[e],h=lookup.get(m.id);
    if(!h||![m.gammaDry,m.gammaSat].every(finite)||m.gammaDry<0||m.gammaSat<m.gammaDry)throw Error('Missing/invalid unsaturated material '+m.id);
    if(Math.abs(m.intrinsicStorage-h.Ss/base.gammaW)>1e-12*Math.max(1,m.intrinsicStorage)||m.mobility.some((x,i)=>Math.abs(x-[h.kx,h.ky,h.kz][i]*86400/base.gammaW)>1e-10*Math.max(1,x)))throw Error('Hydraulic and mechanical storage/mobility disagree');
    const dofs=t.ids.flatMap(i=>[3*i,3*i+1,3*i+2]),Q=Array.from({length:4},()=>new Float64Array(30)),W=Array.from({length:4},()=>new Float64Array(10)),H=Array.from({length:4},()=>new Float64Array(4));
    for(let a=0;a<4;a++){
      for(let b=0;b<4;b++)H[a][b]=t.volume*sum(t.cornerGradients[a].map((g,j)=>g*m.mobility[j]*t.cornerGradients[b][j]));
      for(const q of t.quadrature){
        const w=t.volume*q.weight*q.bary[a],N=tet10Shape(q.bary);
        for(let i=0;i<10;i++){W[a][i]+=w*N[i];for(let j=0;j<3;j++)Q[a][3*i+j]+=w*m.biot*q.gradients[i][j];}
      }
    }
    return {ids:t.cornerIds,dofs,Q,W,H,m,h,volume:t.volume,Kdr:m.E/(3*(1-2*m.nu))};
  });
  return {...base,tets,hydraulics:[...lookup.values()]};
}
/** All constitutive quantities are evaluated on each material side of a
 * shared pressure node. No averaging across distinct material laws. */
export function unsaturatedTerms(model,p){
  if(!valid(p,model.n))throw Error('Invalid unsaturated pressure vector');
  const rhs=new Float64Array(model.d),retention=new Float64Array(model.n),flux=new Float64Array(model.n),lawCache=new Map(),local=[];
  const h0=p[0]+model.gravity[0],head=Float64Array.from(p,(v,i)=>v+model.gravity[i]-h0);
  for(const t of model.tets){
    const law=t.ids.map(i=>{
      let cache=lawCache.get(t.h.id);if(!cache){cache=new Map();lawCache.set(t.h.id,cache);}
      if(!cache.has(i))cache.set(i,unsaturatedLaw(p[i],t.h,model.gammaW));
      return cache.get(i);
    });
    const kr=sum(law.map(v=>v.kr))/4;
    for(let a=0;a<4;a++){
      const i=t.ids[a],v=law[a];retention[i]+=t.volume*(v.theta-t.h.thetaS)/4;
      for(let j=0;j<30;j++)rhs[t.dofs[j]]+=t.Q[a][j]*v.pi;
      // Relative to the supplied saturated body-force vector, remove water
      // weight using the same trial gammaDry/gammaSat endpoints as #16.
      for(let j=0;j<10;j++)rhs[t.dofs[3*j+1]]+=(t.m.gammaSat-t.m.gammaDry)*(1-v.Se)*t.W[a][j];
      for(let b=0;b<4;b++)flux[i]+=kr*t.H[a][b]*(head[t.ids[b]]-head[t.ids[0]]);
    }
    local.push({law,kr});
  }
  const compression=model.mass(Float64Array.from(p,v=>Math.max(0,v)));
  return {rhs,retention,compression,flux,local};
}
export function contentTerms(model,terms,u,reference){
  const delta=Float64Array.from(u,(v,i)=>v-reference[i]),strainContent=new Float64Array(model.n),localStrain=[];
  model.tets.forEach((t,e)=>{
    const d=Float64Array.from(t.dofs,i=>delta[i]),q=t.Q.map(row=>dot(row,d));
    localStrain.push(q);
    for(let a=0;a<4;a++)strainContent[t.ids[a]]+=terms.local[e].law[a].Se*q[a];
  });
  const content=Float64Array.from(terms.retention,(v,i)=>v+terms.compression[i]+strainContent[i]);
  return {content,strainContent,localStrain};
}
export function evaluateUnsaturated(model,fSat,p,referenceU=null,{recover=false}={}){
  if(!valid(fSat,model.d)||(referenceU&&!valid(referenceU,model.d)))throw Error('Invalid unsaturated mechanical input');
  const t=unsaturatedTerms(model,p),f=Float64Array.from(fSat,(v,i)=>v+t.rhs[i]);
  // The exact linear drained stiffness is retained; nonlinear feedback is
  // in the effective pore force, weight, storage and Darcy operators.
  let u,mechanical=null,stress=null;
  if(recover){const r=solveTet10System(model.system,f,{tolerance:1e-9,maxIterations:6000});u=r.displacements;mechanical=r.solver;stress=r.effectiveStress;}
  else u=model.solveK(f);
  const reference=referenceU??u,c=contentTerms(model,t,u,reference);
  return {...t,...c,u,p:Float64Array.from(p),f:Float64Array.from(fSat),referenceU:reference,mechanical,stress};
}
export function unsaturatedEquilibrium(model,fSat,p,{referenceU=null}={}){
  const r=evaluateUnsaturated(model,fSat,p,referenceU,{recover:true});
  return {u:r.u,p:r.p,f:r.f,referenceU:r.referenceU,content:r.content};
}
function makeResidual(now,old,dt,source,free){
  const res=Float64Array.from(now.content,(v,i)=>v-old.content[i]+dt*now.flux[i]-source[i]);
  const scale=Math.max(1e-8,L1(Float64Array.from(now.retention,(v,i)=>v-old.retention[i]))+L1(Float64Array.from(now.compression,(v,i)=>v-old.compression[i]))+L1(Float64Array.from(now.strainContent,(v,i)=>v-old.strainContent[i]))+dt*L1(now.flux)+L1(source));
  const freeVector=Float64Array.from(free,i=>res[i]);
  return {res,scale,freeVector,relative:L1(freeVector)/scale,norm:norm(freeVector)};
}
function cg(apply,pre,b,tol,maxIter){
  let x=new Float64Array(b.length),r=new Float64Array(b),z=pre(r),p=new Float64Array(z),rz=dot(r,z),scale=Math.max(norm(b),1e-15);
  if(norm(r)<=tol*scale)return {x,iterations:0};
  for(let k=1;k<=maxIter;k++){
    const ap=apply(p),den=dot(p,ap);if(!(rz>0&&den>0&&finite(den)))throw Error('Unsaturated Schur correction lost SPD');
    const a=rz/den;for(let i=0;i<x.length;i++){x[i]+=a*p[i];r[i]-=a*ap[i];}
    if(norm(r)<=tol*scale||k%30===0){const ax=apply(x);r=Float64Array.from(b,(v,i)=>v-ax[i]);if(norm(r)<=tol*scale)return {x,iterations:k};z=pre(r);p=new Float64Array(z);rz=dot(r,z);continue;}
    z=pre(r);const next=dot(r,z),beta=next/rz;for(let i=0;i<p.length;i++)p[i]=z[i]+beta*p[i];rz=next;
  }
  throw Error('Unsaturated Schur correction iteration limit');
}
/** Frozen-coefficient approximate Jacobian: retention + storage + Darcy +
 * reciprocal Se-weighted Biot Schur. Derivatives of conductivity and weight
 * are omitted from the correction, but never from the accepted residual.
 * A small capacity floor is correction-only, not artificial fluid storage.
 */
function correction(model,now,dt,free,rhs,{linearTolerance,maxLinearIterations}){
  if(!free.length)return {dp:new Float64Array(model.n),iterations:0};
  const rows=Array.from({length:model.n},()=>new Map()),approx=new Float64Array(model.n);
  model.tets.forEach((t,e)=>{
    const {law,kr}=now.local[e];
    for(let a=0;a<4;a++){
      const i=t.ids[a],r=law[a];
      const cap=Math.max(t.volume*1e-12/4,t.volume*r.dTheta/4+r.dSe*now.localStrain[e][a]);
      add(rows,i,i,cap);approx[i]+=t.volume*(t.m.biot*r.Se)**2/(4*t.Kdr);
      for(let b=0;b<4;b++){
        const j=t.ids[b],s=law[b],storage=(now.p[i]>=0&&now.p[j]>=0)?t.m.intrinsicStorage*t.volume*(a===b?.1:.05):0;
        add(rows,i,j,storage+dt*kr*t.H[a][b]);
      }
    }
  });
  const A=csr(rows),Prows=rows.map((row,i)=>new Map(row));
  approx.forEach((v,i)=>add(Prows,i,i,v));
  const P=reduced(csr(Prows),free,model.n),lift=x=>{const y=new Float64Array(model.n);free.forEach((i,k)=>y[i]=x[k]);return y;};
  function apply(x){
    const dp=lift(x),force=new Float64Array(model.d);
    model.tets.forEach((t,e)=>{const law=now.local[e].law;for(let a=0;a<4;a++){const v=law[a].Se*dp[t.ids[a]];for(let j=0;j<30;j++)force[t.dofs[j]]+=v*t.Q[a][j];}});
    const du=model.solveK(force),y=mv(A,dp);
    model.tets.forEach((t,e)=>{const d=Float64Array.from(t.dofs,i=>du[i]);for(let a=0;a<4;a++)y[t.ids[a]]+=now.local[e].law[a].Se*dot(t.Q[a],d);});
    return Float64Array.from(free,i=>y[i]);
  }
  const pre=x=>solveSparseSystem(P,x,{tolerance:1e-10,maxIterations:2000}).x;
  const r=cg(apply,pre,rhs,linearTolerance,maxLinearIterations);
  return {dp:lift(r.x),iterations:r.iterations};
}
export function stepUnsaturatedBiot(model,previous,fSat,bc,{dt,fluidInput=null,tolerance=2e-7,maxIterations=80,verifyTolerance=2e-6,linearTolerance=1e-6,maxLinearIterations=160,initialPressure=null}={}){
  if(!valid(previous?.u,model.d)||!valid(previous?.p,model.n)||!valid(previous?.referenceU,model.d)||!valid(previous?.f,model.d)||!valid(fSat,model.d)||!bc||bc.length!==model.n||Array.from(bc).some(v=>!finite(v)&&!Number.isNaN(v))||!finite(dt)||dt<0||!finite(tolerance)||tolerance<1e-10||tolerance>1e-4||!finite(verifyTolerance)||verifyTolerance<tolerance||verifyTolerance>1e-4||!Number.isInteger(maxIterations)||maxIterations<1||maxIterations>400||!finite(linearTolerance)||linearTolerance<1e-10||linearTolerance>.01||!Number.isInteger(maxLinearIterations)||maxLinearIterations<1||maxLinearIterations>1000)throw Error('Invalid unsaturated step');
  const source=fluidInput===null?new Float64Array(model.n):Float64Array.from(fluidInput);if(!valid(source,model.n))throw Error('Invalid fluid volume');
  const free=Array.from({length:model.n},(_,i)=>i).filter(i=>Number.isNaN(bc[i]));
  const oldT=unsaturatedTerms(model,previous.p),old={...oldT,...contentTerms(model,oldT,previous.u,previous.referenceU)};
  let p=Float64Array.from(initialPressure??previous.p,(v,i)=>finite(bc[i])?bc[i]:v),now=evaluateUnsaturated(model,fSat,p,previous.referenceU),r=makeResidual(now,old,dt,source,free),trace=[],totalLinear=0;
  for(let k=0;k<=maxIterations;k++){
    trace.push({iteration:k,relative:r.relative,freeL2:r.norm});
    if(r.relative<=tolerance){
      // Independent absolute mechanical stress/reaction integration, then
      // rebuild fluid content from that recovered displacement.
      now=evaluateUnsaturated(model,fSat,p,previous.referenceU,{recover:true});r=makeResidual(now,old,dt,source,free);
      if(r.relative>verifyTolerance||now.mechanical.relativeResidual>1e-8||now.mechanical.reactionBalance>1e-6)throw Error('Independent unsaturated mechanical/fluid residual check failed: '+r.relative);
      let boundaryInflow=0;for(let i=0;i<model.n;i++)if(finite(bc[i]))boundaryInflow+=r.res[i];
      const storageChange=sum(now.content)-sum(old.content),balance=storageChange-sum(source)-boundaryInflow;
      if(Math.abs(balance)>Math.max(1e-9,verifyTolerance*r.scale))throw Error('Unsaturated total fluid balance failed');
      const {u,referenceU,content,stress}=now;
      return {state:{u,p:Float64Array.from(p),f:Float64Array.from(fSat),referenceU,content},stress,boundaryVolume:r.res,
        diagnostics:{dt,iterations:k,linearIterations:totalLinear,fluidRelative:r.relative,freeFluidL1:L1(r.freeVector),storageChange,boundaryInflow,sourceVolume:sum(source),balance,
          retentionChange:sum(now.retention)-sum(old.retention),compressionChange:sum(now.compression)-sum(old.compression),strainStorageChange:sum(now.strainContent)-sum(old.strainContent),
          mechanicalResidual:now.mechanical.relativeResidual,reactionBalance:now.mechanical.reactionBalance,supportReaction:now.mechanical.supportReaction,trace}};
    }
    if(k===maxIterations)break;
    const {dp,iterations}=correction(model,now,dt,free,Float64Array.from(r.freeVector,v=>-v),{linearTolerance,maxLinearIterations});totalLinear+=iterations;
    let accepted=false;
    for(let ls=0;ls<12;ls++){
      const a=2**(-ls),candidate=Float64Array.from(p,(v,i)=>finite(bc[i])?bc[i]:v+a*dp[i]);
      if(!candidate.every(finite)||candidate.some(v=>Math.abs(v)>1e5))continue;
      const v=evaluateUnsaturated(model,fSat,candidate,previous.referenceU),check=makeResidual(v,old,dt,source,free);
      if(check.norm<r.norm*(1-1e-4*a)||check.relative<=tolerance){p=candidate;now=v;r=check;trace.at(-1).alpha=a;accepted=true;break;}
    }
    if(!accepted)throw Error('Unsaturated residual line search stalled: '+r.relative);
  }
  throw Error('Unsaturated nonlinear iteration limit: '+r.relative);
}
export function stepAtmosphericUnsaturated(model,previous,f,boundary,options={}){
  const r=solveAtmosphericSet({n:model.n,fixed:boundary.fixed,eligible:boundary.eligible,initialPressure:previous.p,initialActive:options.initialActive,
    pressureTolerance:options.pressureTolerance,exchangeTolerance:options.exchangeTolerance,maxActiveIterations:options.maxActiveIterations,
    solve:bc=>{const a=stepUnsaturatedBiot(model,previous,f,bc,options);return {pressure:a.state.p,exchange:a.boundaryVolume,innerIterations:a.diagnostics.iterations,ans:a};}});
  const {ans,active,bc,audit,activeIterations,trace}=r;return {...ans,active,bc,audit,activeIterations,activeTrace:trace};
}
