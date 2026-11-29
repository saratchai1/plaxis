/** Safety *continuation*, not a certified factor of safety.
 * Imports only complete, accepted PR32 bank checkpoints. Both supported
 * paths have zero elapsed physical time, fixed external mechanical loads.
 * frozen-pressure: prescribed pressure at every node (artificial supply).
 * sealed-fluid: no Darcy transport and conserved nodal fluid content.
 */
import { buildBiotBank } from './biot-bank.mjs';
import { atmosphericBoundary } from './biot-seepage-face.mjs';
import { attachUnsaturatedLaw, unsaturatedTerms, contentTerms } from './unsaturated-biot.mjs';
import { coupledPlasticLaws, stepCoupledPlastic, COUPLED_PLASTIC_VERSION } from './coupled-plastic.mjs';
import { elasticIncrement, eigenSymmetric, prepareMC, reduceStrength } from './plastic-material.mjs';
import { sha256Text } from './advanced-project.mjs';
import { buildLocalizationTopology, safetyLocalization, shearHistoryDifference } from './safety-localization.mjs';
import { inspectKinematics, summarizeKinematics, kinematicControls } from './safety-kinematics.mjs';
import { buildBankK0Seed } from './geostatic-k0.mjs';

export const COUPLED_SAFETY_VERSION='1.3-safety-applicability-research';
const sum=a=>a.reduce((s,v)=>s+v,0);
const norm=a=>Math.sqrt(sum(Array.from(a,v=>v*v)));
const maxAbs=a=>a.reduce((s,v)=>Math.max(s,Math.abs(v)),0);
const finite=Number.isFinite;
const valid=(a,n)=>a&&a.length===n&&Array.from(a).every(finite);
const same=(a,b,t=0)=>a&&b&&a.length===b.length&&Array.from(a).every((v,i)=>finite(v)&&finite(b[i])&&Math.abs(v-b[i])<=t);
const exactNested=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>Array.isArray(v)?exactNested(v,b[i]):v===b[i]);
const difference=(a,b)=>Float64Array.from(a,(v,i)=>v-b[i]);
const maxDelta=(a,b)=>{let m=0;for(let i=0;i<a.length;i+=3)m=Math.max(m,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]));return m;};
const tensorNorm=v=>Math.sqrt(v[0]**2+v[1]**2+v[2]**2+2*(v[3]**2+v[4]**2+v[5]**2));
function stride(v,a,b){return Array.from(v.subarray(a,b));}
export function safetyLaws(model,M){
  if(!finite(M)||M<1||M>5)throw Error('Invalid strength multiplier');
  const cache=new Map();
  return model.materials.map(m=>{
    if(!cache.has(m.id))cache.set(m.id,prepareMC(reduceStrength(m,M)));
    return cache.get(m.id);
  });
}
/** Reconstruct strain, stress, yield and integrated mechanical residual from
 * an absolute accepted displacement + plastic tensor. Do not return-map
 * an invalid imported stress to make it pass. Tensor shear is not engineering
 * shear until the stored plastic components have been multiplied by two.
 */
export function auditSafetyState(model,s,laws,{forceTolerance=1e-6}={}){
  const ng=model.tets.length*4;
  if(!valid(s?.u,model.d)||!valid(s?.referenceU,model.d)||!valid(s?.p,model.n)||!valid(s?.fSat,model.d)||!valid(s?.content,model.n)||!valid(s?.stress,6*ng)||!valid(s?.plastic,6*ng)||!valid(s?.history,ng)||!valid(s?.shearHistory,ng)||!Array.isArray(laws)||laws.length!==model.tets.length||!finite(forceTolerance)||forceTolerance<1e-8||forceTolerance>1e-4)throw Error('Invalid safety checkpoint arrays or audit tolerance');
  if(s.stressOrigin!==undefined&&!valid(s.stressOrigin,6*ng))throw Error('Invalid safety stress origin');
  if(model.system.fixed.some((v,i)=>v&&(Math.abs(s.u[i])>1e-12||Math.abs(s.referenceU[i])>1e-12)))throw Error('Safety checkpoint violates mechanical supports');
  const terms=unsaturatedTerms(model,s.p),c=contentTerms(model,terms,s.u,s.referenceU),f=Float64Array.from(s.fSat,(v,i)=>v+terms.rhs[i]),internal=new Float64Array(model.d);
  let stressError=0,maxStress=1,maxYield=-Infinity,historyError=0,k=0;
  for(let e=0;e<model.system.tetrahedra.length;e++){
    const t=model.system.tetrahedra[e],l=laws[e];
    if(l.E!==model.materials[e].E||l.nu!==model.materials[e].nu)throw Error('Safety law elastic moduli mismatch');
    for(const q of t.quadrature){
      const g=Array.from({length:3},()=>[0,0,0]),a=6*k;
      for(let i=0;i<10;i++)for(let j=0;j<3;j++)for(let b=0;b<3;b++)g[j][b]+=s.u[3*t.ids[i]+j]*q.gradients[i][b];
      const strain=[g[0][0],g[1][1],g[2][2],g[0][1]+g[1][0],g[1][2]+g[2][1],g[2][0]+g[0][2]],plastic=stride(s.plastic,a,a+6),stress=stride(s.stress,a,a+6);
      const expected=elasticIncrement(strain.map((v,i)=>v-plastic[i]*(i<3?1:2)),l.E,l.nu).map((v,i)=>v+(s.stressOrigin?.[a+i]??0));
      stressError=Math.max(stressError,maxAbs(difference(stress,expected)));maxStress=Math.max(maxStress,maxAbs(stress));
      historyError=Math.max(historyError,tensorNorm(plastic)-s.history[k],-s.history[k],-s.shearHistory[k],s.shearHistory[k]-Math.sqrt(2/3)*s.history[k]);
      const principal=eigenSymmetric(stress.map(v=>-v)).values;
      for(const plane of l.planes)maxYield=Math.max(maxYield,plane.a.reduce((v,x,i)=>v+x*principal[i],0)-plane.k);
      const w=t.volume*q.weight;
      for(let j=0;j<10;j++){
        const v=q.gradients[j],i=3*t.ids[j];
        internal[i]+=w*(v[0]*stress[0]+v[1]*stress[3]+v[2]*stress[5]);
        internal[i+1]+=w*(v[0]*stress[3]+v[1]*stress[1]+v[2]*stress[4]);
        internal[i+2]+=w*(v[0]*stress[5]+v[1]*stress[4]+v[2]*stress[2]);
      }
      k++;
    }
  }
  const ext=[0,0,0],reaction=[0,0,0];for(let i=0;i<model.d;i++){ext[i%3]+=f[i];if(model.system.fixed[i])reaction[i%3]+=internal[i]-f[i];}
  const forceResidual=norm(Float64Array.from(model.system.freeDofs,i=>f[i]-internal[i]))/Math.max(1,norm(Float64Array.from(model.system.freeDofs,i=>f[i])));
  const reactionBalance=norm(ext.map((v,i)=>v+reaction[i]))/Math.max(1,norm(ext),norm(reaction));
  const contentError=maxAbs(difference(c.content,s.content));
  if(stressError>1e-8*maxStress||historyError>1e-9||maxYield>1e-5||contentError>1e-9||forceResidual>forceTolerance||reactionBalance>1e-6)
    throw Error('Safety state audit failed: '+JSON.stringify({stressError,historyError,maxYield,contentError,forceResidual,reactionBalance}));
  return {stressError,historyError,maxYield,contentError,forceResidual,reactionBalance,supportReaction:reaction,fluidContent:sum(c.content)};
}
/** Verify lineage and mesh against a freshly rebuilt input, then independently
 * audit absolute stress and water content. The prior time-step flux cannot
 * be recomputed from a single exported checkpoint; its logged acceptance
 * is checked, but this is not a cryptographic signature of authenticity.
 */
export function restoreBankSafety(result){
  if(result?.version!==COUPLED_PLASTIC_VERSION||result.status!=='complete'||!result.inputs||result.certifiedFS!==null||
     result.inputHash!==sha256Text(JSON.stringify(result.inputs)))throw Error('Safety source must be a complete matching coupled-plastic result');
  const input=result.inputs,c=result.checkpoint,snapshot=result.snapshots?.at(-1),last=result.steps?.at(-1);
  if(!c||!snapshot||!last||!last.accepted||!finite(c.time)||c.time<=0||
     Math.abs(c.time-input.flow.durationDays)>1e-9||Math.abs(c.time-result.lastTime)>1e-9||Math.abs(c.time-snapshot.time)>1e-9||Math.abs(c.time-last.time)>1e-9||
     !finite(last.mechanicalResidual)||last.mechanicalResidual>input.mechanicalTolerance||!finite(last.fluidRelative)||last.fluidRelative>input.fluidTolerance||!finite(last.reactionBalance)||last.reactionBalance>1e-6||
     !finite(last.faceAudit?.inward)||last.faceAudit.inward>input.exchangeTolerance||!finite(last.faceAudit?.maxPositivePressure)||last.faceAudit.maxPositivePressure>input.pressureTolerance||result.initialAudit?.initialLoadFraction!==1)
    throw Error('Safety source checkpoint is not an accepted completed time state');
  const bank=buildBiotBank(input),model=attachUnsaturatedLaw(bank.model,input.flow.hydraulics),mesh=bank.mesh;
  if(!exactNested(result.mesh?.nodes,mesh.nodes)||!exactNested(result.mesh?.elements,mesh.elements)||!exactNested(result.mesh?.pressureNodes,mesh.nodes.slice(0,model.n))||
     !exactNested(result.mesh?.pressureElements,mesh.cornerElements)||!exactNested(result.mesh?.materialIds,mesh.elementMaterialIds))throw Error('Safety source mesh differs from rebuilt model');
  const records=[...new Map(model.materials.map(m=>[m.id,m])).values()];
  if(!Array.isArray(result.materialRecords)||result.materialRecords.length!==records.length)throw Error('Safety source material records missing');
  for(const m of records){
    const r=result.materialRecords.find(v=>v.id===m.id),h=model.hydraulics.find(v=>v.id===m.id);
    if(!r||['E','nu','c','phi','psi','ft','gammaDry','gammaSat','biot','intrinsicStorage'].some(k=>r[k]!==m[k])||
       !same(r.mobility,m.mobility)||JSON.stringify(r.hydraulic)!==JSON.stringify(h))throw Error('Safety source material mismatch: '+m.id);
  }
  const level=bank.river(c.time),force=bank.forces(level);
  if(!finite(snapshot.river)||Math.abs(snapshot.river-level)>1e-9||!same(c.fSat,force,1e-8))throw Error('Safety source load or river schedule mismatch');
  const ng=model.tets.length*4,arrays={u:[c.absoluteDisplacement,model.d],referenceU:[c.referenceU,model.d],p:[c.pressure,model.n],fSat:[c.fSat,model.d],content:[c.content,model.n],stress:[c.stress,ng*6],plastic:[c.plastic,ng*6],history:[c.history,ng],shearHistory:[c.shearHistory,ng]};
  const state={multiplier:1};
  for(const [k,[v,n]] of Object.entries(arrays)){if(!valid(v,n))throw Error('Safety source invalid '+k);state[k]=Float64Array.from(v);}
  if(input.initialStress!==undefined){
    const seed=buildBankK0Seed(model,bank.p,input.flow.initialRiver,input.initialStress);
    if(!same(c.stressOrigin,seed.stress,1e-10)||result.initialStress?.relaxationStatus!=='accepted'||JSON.stringify(result.initialStress.records)!==JSON.stringify(seed.records))throw Error('Safety source K0 stress origin mismatch');
    state.stressOrigin=seed.stress;
  }else if(c.stressOrigin!==undefined||result.initialStress!==undefined)throw Error('Unexpected initial stress origin in stress-free result');
  if(!same(snapshot.pressure,state.p,1e-10)||!same(snapshot.displacement,difference(state.u,state.referenceU),1e-10)||
     !same(c.activeFace,snapshot.active)||c.activeFace.length!==model.n||c.activeFace.some(v=>v!==0&&v!==1)||snapshot.fields?.gauss?.length!==ng)throw Error('Safety checkpoint differs from last snapshot');
  const boundary=atmosphericBoundary(bank.boundary(level));
  for(let i=0;i<model.n;i++){
    if(finite(boundary.fixed[i])&&Math.abs(state.p[i]-boundary.fixed[i])>input.pressureTolerance)throw Error('Safety source reservoir head mismatch');
    if(c.activeFace[i]&&(!boundary.eligible[i]||Math.abs(state.p[i])>input.pressureTolerance))throw Error('Safety source active atmosphere mismatch');
    if(boundary.eligible[i]&&state.p[i]>input.pressureTolerance)throw Error('Safety source exposed positive pressure');
  }
  for(let i=0;i<ng;i++){
    const g=snapshot.fields.gauss[i];
    if(g.element!==Math.floor(i/4)||g.gauss!==i%4||!same(g.effectiveStress,stride(state.stress,6*i,6*i+6),1e-10)||!same(g.plasticTensor,stride(state.plastic,6*i,6*i+6),1e-12)||!finite(g.plasticNorm)||Math.abs(g.plasticNorm-state.history[i])>1e-12)throw Error('Safety source Gauss record mismatch at '+i);
  }
  const audit=auditSafetyState(model,state,coupledPlasticLaws(model),{forceTolerance:input.mechanicalTolerance});
  const checkpointHash=sha256Text(JSON.stringify({inputHash:result.inputHash,mesh:result.mesh,checkpoint:c}));
  return {model,state,source:{inputHash:result.inputHash,checkpointHash,time:c.time,river:level,probe:result.probe,audit,previousTimeStepAudit:'logged acceptance; previous full fluid state not present in checkpoint'}};
}
function metrics(model,state,baseline,previous,topology){
  const ng=model.tets.length*4;let plasticPoints=0,maxPlastic=0,plasticVolume=0,active=0;
  for(let i=0;i<ng;i++){
    const h=state.history[i]-baseline.history[i];
    if(h>1e-12)plasticPoints++;maxPlastic=Math.max(maxPlastic,h);if(state.active?.[i])active++;
    const t=model.system.tetrahedra[Math.floor(i/4)],q=t.quadrature[i%4];
    plasticVolume+=t.volume*q.weight*sum([0,1,2].map(j=>state.plastic[6*i+j]-baseline.plastic[6*i+j]));
  }
  const dp=difference(state.p,baseline.p),dc=difference(state.content,baseline.content);
  return {maxDisplacementMm:maxDelta(state.u,baseline.u)*1000,maxStepDisplacementMm:maxDelta(state.u,previous.u)*1000,
    maxPressureChangeKPa:maxAbs(dp),minPressureKPa:Math.min(...state.p),maxPressureKPa:Math.max(...state.p),
    plasticPoints,maxPlastic,activePoints:active,integratedPlasticVolumetricStrain:plasticVolume,
    netFluidContentChange:sum(dc),maxNodalFluidContentChange:maxAbs(dc),fluidContentChangeL1:sum(Array.from(dc,Math.abs)),localization:safetyLocalization(topology,state,baseline,previous)};
}
/** Strength continuation under explicitly selected zero-duration hydraulics.
 * Fixed pressure is not a drained-time simulation; sealed fluid locks the
 * entire domain and is not an exposed seepage-face time step. Never mix
 * their results or treat a solver stopping multiplier as certified FS.
 */
export function continueCoupledSafety(model,base,{mode='frozen-pressure',maxMultiplier=1.5,increment=.1,minIncrement=.025,maxAttempts=30,mechanicalTolerance=1e-6,fluidTolerance=1e-7,verifyTolerance=2e-6,maxIterations=60,krylovLimit=32,krylovTarget=.12,fdStep=1e-5,kinematicPolicy='stop',warningGradient=.02,limitGradient=.05,onStep=()=>{}}={}){
  if(!['frozen-pressure','sealed-fluid'].includes(mode)||!finite(maxMultiplier)||maxMultiplier<1||maxMultiplier>5||
     !finite(increment)||increment<=0||increment>.5||!finite(minIncrement)||minIncrement<=0||minIncrement>increment||
     !Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>100)throw Error('Invalid coupled safety controls');
  if(base.multiplier!==1)throw Error('Safety continuation requires an unreduced accepted baseline');
  if(!['stop','report'].includes(kinematicPolicy))throw Error('Invalid kinematic policy');
  const kinControls=kinematicControls({warningGradient,limitGradient});
  const baselineAudit=auditSafetyState(model,base,safetyLaws(model,1),{forceTolerance:mechanicalTolerance});
  const topology=buildLocalizationTopology(model);
  let state=base,lastPrevious=base,M=1,step=increment,unresolved=null,attempts=[];
  let lastKinematics=inspectKinematics(model,base.u,base.u,kinControls),lastWithin=lastKinematics.withinScreen?1:null,firstOutside=lastKinematics.withinScreen?null:1;
  let screenState=lastKinematics.withinScreen?base:null,screenKinematics=lastKinematics.withinScreen?lastKinematics:null;
  const fixed=mode==='frozen-pressure'?new Float64Array(base.p):new Float64Array(model.n).fill(NaN),force=new Float64Array(base.fSat);
  const round=v=>Math.round(v*1e12)/1e12;
  const accepted=[{multiplier:1,...metrics(model,base,base,base,topology),audit:baselineAudit,kinematics:summarizeKinematics(lastKinematics)}];
  while(M<maxMultiplier-1e-10&&attempts.length<maxAttempts&&!(kinematicPolicy==='stop'&&firstOutside!==null)){
    const next=Math.min(maxMultiplier,round(M+step));
    if(next<=M)break;
    try{
      const laws=safetyLaws(model,next),r=stepCoupledPlastic(model,state,force,fixed,laws,{dt:0,mechanicalTolerance,fluidTolerance,verifyTolerance,maxIterations,krylovLimit,krylovTarget,fdStep});
      const candidate={...r.state,multiplier:next};
      const audit=auditSafetyState(model,candidate,laws,{forceTolerance:mechanicalTolerance}),m=metrics(model,candidate,base,state,topology);
      if(!same(candidate.fSat,base.fSat,1e-10))throw Error('Strength reduction changed external loads');
      if(candidate.history.some((v,i)=>v+1e-12<state.history[i]))throw Error('Strength reduction lost committed plastic history');
      if(mode==='frozen-pressure'&&!same(candidate.p,base.p))throw Error('Frozen pressure changed');
      if(mode==='sealed-fluid'&&(Math.abs(r.diagnostics.boundaryInflow)>1e-12||m.fluidContentChangeL1>1e-5))throw Error('Sealed fluid content not conserved from baseline');
      const kinematics=inspectKinematics(model,candidate.u,base.u,kinControls);
      const {trace,...diag}=r.diagnostics,row={multiplier:next,accepted:true,...diag,...m,audit,kinematics:summarizeKinematics(kinematics)};
      accepted.push(row);attempts.push(row);lastPrevious=state;state=candidate;M=next;unresolved=null;lastKinematics=kinematics;
      if(firstOutside===null){if(kinematics.withinScreen){lastWithin=M;screenState=state;screenKinematics=kinematics;}else firstOutside=M;}
      onStep(row);
    }catch(e){
      const row={multiplier:next,accepted:false,reason:e.message};attempts.push(row);unresolved=next;onStep(row);step=round(step/2);
      if(step<minIncrement-1e-12)break;
    }
  }
  const shearSinceBase=shearHistoryDifference(state,base,topology.pointCount),shearLast=shearHistoryDifference(state,lastPrevious,topology.pointCount);
  const fields=model.system.tetrahedra.flatMap((t,e)=>t.quadrature.map((q,j)=>{
    const i=4*e+j,a=6*i;return {element:e,gauss:j,xyz:q.point,pressure:sum(q.bary.map((v,k)=>v*state.p[t.cornerIds[k]])),
      effectiveStress:stride(state.stress,a,a+6),plasticTensor:stride(state.plastic,a,a+6),plasticSinceBase:state.history[i]-base.history[i],equivalentPlasticShearSinceBase:shearSinceBase[i],equivalentPlasticShearLastIncrement:shearLast[i],active:Boolean(state.active?.[i])};
  }));
  return {version:COUPLED_SAFETY_VERSION,mode,elapsedTimeDays:0,requestedCeiling:maxMultiplier,lastConverged:M,firstUnresolved:unresolved,
    termination:kinematicPolicy==='stop'&&firstOutside!==null?(firstOutside===1?'baseline outside kinematic screen':'kinematic screen limit reached'):M>=maxMultiplier-1e-10?'requested ceiling reached':attempts.length>=maxAttempts?'attempt cap':'numerical stopping interval',
    lastWithinKinematicScreen:lastWithin,firstOutsideKinematicScreen:firstOutside,kinematicPolicy,
    certifiedFS:null,certifiedFailureMechanism:false,attempts,accepted,baselineAudit,
    controls:{increment,minIncrement,maxAttempts,mechanicalTolerance,fluidTolerance,verifyTolerance,maxIterations,krylovLimit,krylovTarget,fdStep,kinematicPolicy,...kinControls},
    topology:{domainVolume:topology.domainVolume,pressureElements:topology.tets.length,gaussPoints:topology.pointCount,exteriorFaces:topology.exteriorFaces,unlabelledExteriorFaces:topology.unlabelledExteriorFaces},
    output:{pressure:Array.from(state.p),deltaDisplacement:Array.from(difference(state.u,base.u)),absoluteDisplacement:Array.from(state.u),baselineDisplacement:Array.from(base.u),gauss:fields,kinematics:lastKinematics},
    lastWithinScreenOutput:screenState?{multiplier:lastWithin,pressure:Array.from(screenState.p),absoluteDisplacement:Array.from(screenState.u),deltaDisplacement:Array.from(difference(screenState.u,base.u)),kinematics:screenKinematics}:null,
    applicability:mode==='frozen-pressure'?'All nodal pressures fixed; fluid content exchange needed to maintain them is a diagnostic, not physical seepage. No elapsed time or verified collapse.':'All fluid DOFs sealed, dt=0; hypothetical instantaneous content-conserving strength reduction, not the operating reservoir boundary. No verified collapse.'};
}
