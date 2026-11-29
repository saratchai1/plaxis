/**
 * Experimental monolithic unsaturated Mohr-Coulomb Tet10/Tet4.
 * Uses the exact PR30 water content and equivalent-pressure closure,
 * PR14/20 spectral return, and immutable previous accepted plastic state.
 * Matrix-free finite-difference Jacobian with sparse elastic/block pressure
 * preconditioner. No consistent tangent claim and no certified FS.
 */
import { unsaturatedTerms, contentTerms } from './unsaturated-biot.mjs';
import { zeroPlasticState, evaluatePlastic } from './nonlinear-fem.mjs';
import { prepareMC } from './plastic-material.mjs';
import { solveSparseSystem } from './fem.mjs';
import { solveTangentKrylov } from './tangent-krylov.mjs';
import { solveAtmosphericSet } from './biot-seepage-face.mjs';

export const COUPLED_PLASTIC_VERSION='1.0-coupled-elastoplastic-research';
const finite=Number.isFinite;
const sum=a=>a.reduce((s,v)=>s+v,0);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const norm=a=>Math.sqrt(dot(a,a));
const L1=a=>sum(Array.from(a,Math.abs));
const valid=(a,n)=>a&&a.length===n&&Array.from(a).every(finite);
export function coupledPlasticLaws(model){
  const cache=new Map();return model.materials.map(m=>{if(!cache.has(m.id))cache.set(m.id,prepareMC(m));const law=cache.get(m.id);if(['E','nu','c','phi','psi','ft'].some(k=>law[k]!==m[k]))throw Error('Inconsistent plastic material ID');return law;});
}
export function zeroCoupledPlastic(model,p){
  if(!valid(p,model.n))throw Error('Invalid initial coupled pressure');
  const solid=zeroPlasticState(model.system),referenceU=new Float64Array(model.d),t=unsaturatedTerms(model,p);
  return {...solid,p:Float64Array.from(p),fSat:new Float64Array(model.d),referenceU,content:contentTerms(model,t,solid.u,referenceU).content};
}
export function rebaseCoupledPlastic(model,state){
  const referenceU=new Float64Array(state.u),t=unsaturatedTerms(model,state.p);
  return {...state,referenceU,content:contentTerms(model,t,state.u,referenceU).content};
}
function csr(rows){
  const rp=new Int32Array(rows.length+1),col=[],val=[],diag=new Float64Array(rows.length);
  rows.forEach((r,i)=>{for(const [j,v] of [...r].sort((a,b)=>a[0]-b[0]))if(v!==0){col.push(j);val.push(v);if(j===i)diag[i]=v;}rp[i+1]=col.length;});
  return {rowPtr:rp,colIndex:Int32Array.from(col),values:Float64Array.from(val),diagonal:diag};
}
function add(rows,i,j,v){rows[i].set(j,(rows[i].get(j)||0)+v);}
function forceAudit(model,solid,force){
  const ext=[0,0,0],reaction=[0,0,0];
  for(let i=0;i<model.d;i++){ext[i%3]+=force[i];if(model.system.fixed[i])reaction[i%3]+=solid.internal[i]-force[i];}
  const residual=Float64Array.from(model.system.freeDofs,i=>force[i]-solid.internal[i]);
  return {residual,relative:norm(residual)/Math.max(1,norm(Float64Array.from(model.system.freeDofs,i=>force[i]))),
    reactionBalance:norm(ext.map((v,i)=>v+reaction[i]))/Math.max(1,norm(ext),norm(reaction)),supportReaction:reaction,externalForce:ext};
}
function evaluate(model,previous,fSat,u,p,laws,old,dt,source,freeP){
  const terms=unsaturatedTerms(model,p),force=Float64Array.from(fSat,(v,i)=>v+terms.rhs[i]),solid=evaluatePlastic(model.system,previous,u,laws);
  const content=contentTerms(model,terms,u,previous.referenceU),mechanical=forceAudit(model,solid,force);
  const fluid=Float64Array.from(content.content,(v,i)=>v-old.content[i]+dt*terms.flux[i]-source[i]),freeFluid=Float64Array.from(freeP,i=>fluid[i]);
  const scale=Math.max(1e-8,L1(Float64Array.from(terms.retention,(v,i)=>v-old.retention[i]))+L1(Float64Array.from(terms.compression,(v,i)=>v-old.compression[i]))+L1(Float64Array.from(content.strainContent,(v,i)=>v-old.strainContent[i]))+dt*L1(terms.flux)+L1(source));
  return {u,p,terms,force,solid,...content,mechanical,fluid,freeFluid,fluidRelative:L1(freeFluid)/scale,fluidScale:scale};
}
function buildPreconditioner(model,now,dt,freeP){
  const freeU=model.system.freeDofs,k=freeU.length,l=freeP.length,idx=new Int32Array(model.n).fill(-1);
  freeP.forEach((v,i)=>idx[v]=i);
  const rows=Array.from({length:l},()=>new Map());
  model.tets.forEach((t,e)=>{
    const {law,kr}=now.terms.local[e];
    for(let a=0;a<4;a++){
      const i=idx[t.ids[a]],r=law[a];if(i<0)continue;
      const cap=Math.max(t.volume*1e-12/4,t.volume*r.dTheta/4+r.dSe*now.localStrain[e][a]);
      add(rows,i,i,cap+t.volume*(t.m.biot*r.Se)**2/(4*t.Kdr)+(now.p[t.ids[a]]>=0?t.m.intrinsicStorage*t.volume/4:0));
      for(let b=0;b<4;b++){const j=idx[t.ids[b]];if(j>=0)add(rows,i,j,dt*kr*t.H[a][b]);}
    }
  });
  const P=csr(rows),expand=x=>{const y=new Float64Array(model.d);freeU.forEach((i,j)=>y[i]=x[j]);return y;};
  const invK=x=>solveSparseSystem(model.system,x,{tolerance:1e-7,maxIterations:6000}).x;
  function B(u){
    const y=new Float64Array(l);
    model.tets.forEach((t,e)=>{const d=Float64Array.from(t.dofs,i=>u[i]);for(let a=0;a<4;a++){const i=idx[t.ids[a]];if(i>=0)y[i]+=now.terms.local[e].law[a].Se*dot(t.Q[a],d);}});
    return y;
  }
  function Bt(p){
    const f=new Float64Array(model.d);
    model.tets.forEach((t,e)=>{for(let a=0;a<4;a++){const i=idx[t.ids[a]];if(i<0)continue;const v=p[i]*now.terms.local[e].law[a].Se;for(let j=0;j<30;j++)f[t.dofs[j]]+=v*t.Q[a][j];}});
    return Float64Array.from(freeU,i=>f[i]);
  }
  // Physical scaling of unknowns, not the acceptance criteria. All returned
  // residuals are still checked in original force / fluid units.
  const uScale=.01,pScale=100;
  function pre(rU,rP){
    const u0=invK(rU);let dp=new Float64Array(l),du=u0;
    if(l){const b=B(expand(u0));dp=solveSparseSystem(P,Float64Array.from(rP,(v,i)=>v-b[i]),{tolerance:1e-9,maxIterations:2000}).x;
      const corr=invK(Bt(dp));du=Float64Array.from(u0,(v,i)=>v+corr[i]);}
    const out=new Float64Array(k+l);du.forEach((v,i)=>out[i]=v/uScale);dp.forEach((v,i)=>out[k+i]=v/pScale);return out;
  }
  function shift(u,p,v,alpha){
    const a=new Float64Array(u),b=new Float64Array(p);
    freeU.forEach((i,j)=>a[i]+=alpha*uScale*v[j]);freeP.forEach((i,j)=>b[i]+=alpha*pScale*v[k+j]);return {u:a,p:b};
  }
  return {pre,shift};
}
function validatePrevious(model,s){
  const n=model.system.tetrahedra.length*4;
  if(!valid(s?.u,model.d)||!valid(s?.p,model.n)||!valid(s?.referenceU,model.d)||!valid(s?.stress,6*n)||!valid(s?.plastic,6*n)||!valid(s?.history,n)||!valid(s?.shearHistory,n)||!valid(s?.fSat,model.d)||!valid(s?.content,model.n))throw Error('Invalid committed coupled plastic state');
  if(s.stressOrigin!==undefined&&!valid(s.stressOrigin,6*n))throw Error('Invalid committed stress origin');
  if(model.system.fixed.some((v,i)=>v&&Math.abs(s.u[i])>1e-12))throw Error('Committed displacement violates zero support');
}
/** No nested partial mechanical commit. Each trial uses the same previous
 * stress, plastic strain and history. Only returned accepted states advance. */
export function stepCoupledPlastic(model,previous,fSat,bc,laws,{dt,fluidInput=null,mechanicalTolerance=1e-6,fluidTolerance=1e-7,verifyTolerance=2e-6,maxIterations=60,krylovLimit=32,krylovTarget=.12,fdStep=1e-5,initialU=null,initialPressure=null,prescribed=null}={}){
  validatePrevious(model,previous);
  if(!valid(fSat,model.d)||!bc||bc.length!==model.n||Array.from(bc).some(v=>!finite(v)&&!Number.isNaN(v))||!finite(dt)||dt<0||!Array.isArray(laws)||laws.length!==model.tets.length||
     laws.some((l,e)=>l.E!==model.materials[e].E||l.nu!==model.materials[e].nu)||!finite(mechanicalTolerance)||mechanicalTolerance<1e-8||mechanicalTolerance>1e-4||
     !finite(fluidTolerance)||fluidTolerance<1e-10||fluidTolerance>1e-4||!finite(verifyTolerance)||verifyTolerance<fluidTolerance||verifyTolerance>1e-4||
     !Number.isInteger(maxIterations)||maxIterations<1||maxIterations>300||!Number.isInteger(krylovLimit)||krylovLimit<1||krylovLimit>80||!finite(krylovTarget)||krylovTarget<=0||krylovTarget>=1||!finite(fdStep)||fdStep<1e-8||fdStep>1e-3)throw Error('Invalid coupled step controls');
  if(prescribed&&(!valid(prescribed,model.d)||model.system.fixed.some((v,i)=>v&&Math.abs(prescribed[i])>1e-12)))throw Error('Only homogeneous mechanical supports are supported');
  const source=fluidInput===null?new Float64Array(model.n):Float64Array.from(fluidInput);if(!valid(source,model.n))throw Error('Invalid integrated fluid input');
  const freeP=Array.from({length:model.n},(_,i)=>i).filter(i=>Number.isNaN(bc[i])),oldT=unsaturatedTerms(model,previous.p),old={...oldT,...contentTerms(model,oldT,previous.u,previous.referenceU)};
  let u=Float64Array.from(initialU??previous.u,(v,i)=>model.system.fixed[i]?0:v),p=Float64Array.from(initialPressure??previous.p,(v,i)=>finite(bc[i])?bc[i]:v);
  const ev=(u,p)=>evaluate(model,previous,fSat,u,p,laws,old,dt,source,freeP);
  let now=ev(u,p),trace=[],krylovSteps=0,blockSteps=0;
  const merit=v=>Math.hypot(v.mechanical.relative/mechanicalTolerance,v.fluidRelative/fluidTolerance);
  const passes=v=>v.mechanical.relative<=mechanicalTolerance&&v.fluidRelative<=fluidTolerance&&v.mechanical.reactionBalance<=1e-6;
  for(let k=0;k<=maxIterations;k++){
    trace.push({iteration:k,forceResidual:now.mechanical.relative,fluidResidual:now.fluidRelative,activePoints:sum(now.solid.active),maxYield:now.solid.maxYield});
    if(passes(now)){
      // Re-evaluate from the immutable accepted state; recover full B^T stress
      // and both residuals. No elastic recovery of plastic stress is allowed.
      now=ev(u,p);
      if(!passes(now)||now.fluidRelative>verifyTolerance||now.solid.maxYield>1e-5)throw Error('Coupled final residual or yield audit failed');
      let boundaryInflow=0;for(let i=0;i<model.n;i++)if(finite(bc[i]))boundaryInflow+=now.fluid[i];
      const storageChange=sum(now.content)-sum(old.content),balance=storageChange-sum(source)-boundaryInflow;
      if(Math.abs(balance)>Math.max(1e-9,verifyTolerance*now.fluidScale))throw Error('Coupled water balance audit failed');
      const {solid,mechanical,terms}=now;
      return {state:{...solid,...(previous.stressOrigin===undefined?{}:{stressOrigin:previous.stressOrigin}),forces:now.force,p:new Float64Array(p),fSat:new Float64Array(fSat),referenceU:previous.referenceU,content:now.content,multiplier:previous.multiplier??1},boundaryVolume:now.fluid,
        diagnostics:{dt,iterations:k,krylovSteps,blockSteps,mechanicalResidual:mechanical.relative,reactionBalance:mechanical.reactionBalance,supportReaction:mechanical.supportReaction,fluidRelative:now.fluidRelative,freeFluidL1:L1(now.freeFluid),storageChange,sourceVolume:sum(source),boundaryInflow,balance,
          retentionChange:sum(terms.retention)-sum(old.retention),compressionChange:sum(terms.compression)-sum(old.compression),strainStorageChange:sum(now.strainContent)-sum(old.strainContent),
          activePoints:sum(solid.active),tensionPoints:sum(solid.tension),maxYield:solid.maxYield,maxPlasticIncrement:Math.max(...solid.stepPlastic),trace}};
    }
    if(k===maxIterations)break;
    const pre=buildPreconditioner(model,now,dt,freeP),rhs=pre.pre(now.mechanical.residual,Float64Array.from(now.freeFluid,v=>-v));
    // Jacobian of [internal-force(p,u)-load; fluid residual], applied by
    // directional differencing. Every derivative includes the actual return
    // mapping, VG storage, mobility, weight and deformation feedback.
    const apply=v=>{
      const q=pre.shift(u,p,v,fdStep),z=ev(q.u,q.p);
      return pre.pre(Float64Array.from(now.mechanical.residual,(x,i)=>(x-z.mechanical.residual[i])/fdStep),
        Float64Array.from(now.freeFluid,(x,i)=>(z.freeFluid[i]-x)/fdStep));
    };
    // For an instantaneous content-conserving step, fluidScale is a norm
    // of the *unknown change*. At the unchanged starting state it is almost
    // zero. The change-normalized residual is a valid final audit but a
    // discontinuous globalization merit: even a good first direction can
    // change it from zero to order one. Use the norm of the true residual
    // under this iteration's FIXED block preconditioner instead. Neither
    // the physical acceptance tolerances nor the fluid balance are changed.
    const zeroTimeCoupled=dt===0&&freeP.length>0;
    const trialMerit=v=>zeroTimeCoupled
      ?norm(pre.pre(v.mechanical.residual,Float64Array.from(v.freeFluid,x=>-x)))
      :merit(v);
    const oldMerit=zeroTimeCoupled?norm(rhs):merit(now);
    let next=null,method='',alphaUsed=0,acceptedMerit=null;
    function search(direction,tag,required){
      if(!direction||!Array.from(direction).every(finite))return;
      for(let ls=0;ls<12;ls++){
        const alpha=2**(-ls),q=pre.shift(u,p,direction,alpha);
        if(q.p.some(v=>Math.abs(v)>1e5)||q.u.some(v=>Math.abs(v)>100))continue;
        try{
          const z=ev(q.u,q.p),value=trialMerit(z);
          if(passes(z)||value<oldMerit*(1-required*alpha)){next=z;method=tag;alphaUsed=alpha;acceptedMerit=value;return;}
        }catch{}
      }
    }
    // Cheap block step for easy elastic regions; JFNK otherwise. A failed
    // Krylov direction never bypasses true coupled residual acceptance.
    if(!now.solid.active.some(Boolean))search(rhs,'elastic-block',.3);
    if(!next){
      try{const v=solveTangentKrylov(apply,rhs,{limit:krylovLimit,target:krylovTarget});search(v,'coupled-jfnk',1e-4);}catch{}
    }
    if(!next)search(rhs,'elastic-block-fallback',1e-4);
    if(!next)throw Error('Coupled plastic residual line search stalled: force '+now.mechanical.relative+' fluid '+now.fluidRelative);
    if(method==='coupled-jfnk')krylovSteps++;else blockSteps++;
    trace.at(-1).method=method;trace.at(-1).alpha=alphaUsed;
    trace.at(-1).globalization=zeroTimeCoupled?'fixed-block-residual':'relative-residual';
    trace.at(-1).meritBefore=oldMerit;trace.at(-1).meritAfter=acceptedMerit;
    now=next;u=now.u;p=now.p;
  }
  throw Error('Coupled plastic iteration limit: force '+now.mechanical.relative+' fluid '+now.fluidRelative);
}
export function stepAtmosphericCoupledPlastic(model,previous,f,boundary,laws,options={}){
  const r=solveAtmosphericSet({n:model.n,fixed:boundary.fixed,eligible:boundary.eligible,initialPressure:previous.p,initialActive:options.initialActive,
    pressureTolerance:options.pressureTolerance,exchangeTolerance:options.exchangeTolerance,maxActiveIterations:options.maxActiveIterations,
    solve:bc=>{const a=stepCoupledPlastic(model,previous,f,bc,laws,options);return {pressure:a.state.p,exchange:a.boundaryVolume,innerIterations:a.diagnostics.iterations,ans:a};}});
  const {ans,active,bc,audit,activeIterations,trace}=r;return {...ans,active,bc,audit,activeIterations,activeTrace:trace};
}
