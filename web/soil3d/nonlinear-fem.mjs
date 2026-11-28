/** Experimental global plastic Tet10. No certified SSR/failure criterion. */
import { mcAlgorithmicTangent } from './plastic-tangent.mjs';
import { solveTangentKrylov } from './tangent-krylov.mjs';
import { solveSparseSystem } from './fem.mjs';
import { createTet10System } from './tet10.mjs';
import { buildAdvancedMesh } from './advanced-fem.mjs';
import { assembleTet10Forces } from './tet10-loads.mjs';
import { createAdvancedProject, normalizeAdvancedProject } from './advanced-project.mjs';
import { elasticIncrement, prepareMC, reduceStrength, returnMC } from './plastic-material.mjs';

export const NONLINEAR_VERSION='0.5-experimental';
const norm=a=>Math.sqrt(a.reduce((s,v)=>s+v*v,0));
const maxU=u=>{let m=0;for(let i=0;i<u.length;i+=3)m=Math.max(m,Math.hypot(u[i],u[i+1],u[i+2]));return m;};
function strainAt(tet,g,u){
  let xx=0,yy=0,zz=0,xy=0,yz=0,zx=0;
  for(let i=0;i<tet.ids.length;i++){
    const a=3*tet.ids[i],v=g[i],x=u[a],y=u[a+1],z=u[a+2];
    xx+=x*v[0];yy+=y*v[1];zz+=z*v[2];xy+=x*v[1]+y*v[0];yz+=y*v[2]+z*v[1];zx+=z*v[0]+x*v[2];
  }
  return [xx,yy,zz,xy,yz,zx];
}
export function zeroPlasticState(system){
  return {u:new Float64Array(system.mesh.nodes.length*3),stress:new Float64Array(system.tetrahedra.length*24),history:new Float64Array(system.tetrahedra.length*4),shearHistory:new Float64Array(system.tetrahedra.length*4),plastic:new Float64Array(system.tetrahedra.length*24),forces:new Float64Array(system.mesh.nodes.length*3),multiplier:1};
}
export function evaluatePlastic(system,previous,u,laws){
  const n=system.tetrahedra.length*4,du=Float64Array.from(u,(v,i)=>v-previous.u[i]);
  const stress=new Float64Array(n*6),history=new Float64Array(n),shearHistory=new Float64Array(n),plastic=new Float64Array(n*6),stepPlastic=new Float64Array(n),active=new Uint8Array(n),tension=new Uint8Array(n),internal=new Float64Array(u.length);
  let maxYield=-Infinity,idx=0;
  for(let e=0;e<system.tetrahedra.length;e++){
    const tet=system.tetrahedra[e],law=laws[e];
    for(const q of tet.quadrature){
      const a=idx*6,de=strainAt(tet,q.gradients,du),ds=elasticIncrement(de,law.E,law.nu);
      const trial=ds.map((v,i)=>v+previous.stress[a+i]),r=returnMC(trial,law),s=r.stress;
      stress.set(s,a);for(let i=0;i<6;i++)plastic[a+i]=previous.plastic[a+i]+r.plastic[i];
      history[idx]=previous.history[idx]+r.norm;shearHistory[idx]=previous.shearHistory[idx]+r.shearNorm;stepPlastic[idx]=r.norm;active[idx]=Number(r.active);tension[idx]=Number(r.tension);maxYield=Math.max(maxYield,r.yieldResidual);
      const w=tet.volume*q.weight;
      for(let i=0;i<10;i++){let g=q.gradients[i],o=3*tet.ids[i];internal[o]+=w*(g[0]*s[0]+g[1]*s[3]+g[2]*s[5]);internal[o+1]+=w*(g[0]*s[3]+g[1]*s[1]+g[2]*s[4]);internal[o+2]+=w*(g[0]*s[5]+g[1]*s[4]+g[2]*s[2]);}
      idx++;
    }
  }
  if(!internal.every(Number.isFinite)||!stress.every(Number.isFinite)||!history.every(Number.isFinite))throw Error('Nonfinite internal forces or plastic state');
  return {u,stress,history,shearHistory,plastic,stepPlastic,active,tension,internal,maxYield};
}
function prepareTangentAction(system,previous,u,laws,active){
  const du=Float64Array.from(u,(v,i)=>v-previous.u[i]),updates=[];
  let guarded=0,k=0;
  for(let e=0;e<system.tetrahedra.length;e++){
    const tet=system.tetrahedra[e],law=laws[e];
    for(const q of tet.quadrature){
      if(active[k]){
        const de=strainAt(tet,q.gradients,du),trial=elasticIncrement(de,law.E,law.nu).map((v,i)=>v+previous.stress[6*k+i]);
        const r=mcAlgorithmicTangent(trial,law);
        if(!r.available)guarded++;
        else {
          const elastic=Array.from({length:6},(_,i)=>elasticIncrement(Array.from({length:6},(_,j)=>Number(j===i)),law.E,law.nu));
          const delta=r.matrix.map((row,i)=>row.map((value,j)=>value-elastic[j][i]));
          updates.push({tet,q,delta});
        }
      }
      k++;
    }
  }
  return {smooth:updates.length,guarded,apply(reduced){
    const direction=new Float64Array(u.length),out=new Float64Array(u.length);
    system.freeDofs.forEach((dof,i)=>direction[dof]=reduced[i]);
    for(const {tet,q,delta} of updates){
      const de=strainAt(tet,q.gradients,direction),s=delta.map(row=>row.reduce((v,w,j)=>v+w*de[j],0)),w=tet.volume*q.weight;
      for(let i=0;i<tet.ids.length;i++){
        const g=q.gradients[i],o=3*tet.ids[i];
        out[o]+=w*(g[0]*s[0]+g[1]*s[3]+g[2]*s[5]);
        out[o+1]+=w*(g[0]*s[3]+g[1]*s[1]+g[2]*s[4]);
        out[o+2]+=w*(g[0]*s[5]+g[1]*s[4]+g[2]*s[2]);
      }
    }
    return Float64Array.from(system.freeDofs,i=>out[i]);
  }};
}
function diagnostics(system,ev,forces){
  const ext=[0,0,0],reaction=[0,0,0];for(let i=0;i<forces.length;i++){ext[i%3]+=forces[i];if(system.fixed[i])reaction[i%3]+=ev.internal[i]-forces[i];}
  const imbalance=ext.map((v,i)=>v+reaction[i]);
  const residual=Float64Array.from(system.freeDofs,i=>forces[i]-ev.internal[i]);
  const denominator=Math.max(1,norm(Float64Array.from(system.freeDofs,i=>forces[i])));
  return {residual,relativeResidual:norm(residual)/denominator,reactionBalance:norm(imbalance)/Math.max(1,norm(ext),norm(reaction)),externalForce:ext,supportReaction:reaction};
}
/** Elastic-tangent modified Newton. All local iterations are based on the
 * immutable last converged state, not plastic history from rejected iterates.
 * A nonzero prescribed vector is supported for zero-force displacement tests. */
export function equilibratePlastic(system,previous,forces,laws,{maxIter=70,tol=1e-5,prescribed=null,useTangent=false,onProgress=()=>{}}={}){
  if(!Number.isInteger(maxIter)||maxIter<1||maxIter>400||!Number.isFinite(tol)||tol<1e-8||tol>.01||forces.length!==previous.u.length||!Array.from(forces).every(Number.isFinite)||laws.length!==system.tetrahedra.length)throw Error('Invalid nonlinear settings/force vector');
  if(prescribed&& (prescribed.length!==forces.length||!Array.from(prescribed).every(Number.isFinite)))throw Error('Invalid prescribed displacement');
  if(typeof useTangent!=='boolean')throw Error('Tangent option must be boolean');
  if(useTangent&&laws.some((law,e)=>law.E!==system.tetrahedra[e].material.E||law.nu!==system.tetrahedra[e].material.nu))
    throw Error('Tangent option requires the constitutive and elastic-preconditioner moduli to match');
  let tangentSteps=0,guardedPoints=0;
  let u=new Float64Array(previous.u);if(prescribed)for(let i=0;i<u.length;i++)if(system.fixed[i])u[i]=prescribed[i];
  const evalAt=v=>{const ev=evaluatePlastic(system,previous,v,laws);return {ev,d:diagnostics(system,ev,forces)};};
  let cur;try{cur=evalAt(u);}catch(e){return {ok:false,reason:'constitutive: '+e.message,iterations:0,residual:null};}
  for(let it=0;it<=maxIter;it++){
    const {ev,d}=cur;
    onProgress({iteration:it,residual:d.relativeResidual});
    if(d.relativeResidual<=tol&&d.reactionBalance<=Math.max(5e-5,10*tol)){
      return {ok:true,iterations:it,tangentSteps,guardedPoints,residual:d.relativeResidual,reactionBalance:d.reactionBalance,
        externalForce:d.externalForce,supportReaction:d.supportReaction,activePoints:ev.active.reduce((a,b)=>a+b,0),tensionPoints:ev.tension.reduce((a,b)=>a+b,0),
        maxYield:ev.maxYield,maxDisplacement:maxU(u),state:{...ev,forces:new Float64Array(forces)}};
    }
    if(it===maxIter)return {ok:false,reason:'iteration limit',iterations:it,tangentSteps,guardedPoints,residual:d.relativeResidual};
    let step;try{step=solveSparseSystem(system,d.residual,{tolerance:Math.max(1e-8,tol*.05),maxIterations:6000}).x;}catch(e){return {ok:false,reason:'linear correction: '+e.message,iterations:it,tangentSteps,guardedPoints,residual:d.relativeResidual};}
    let next=null,nextU=null,lastReason='';
    if(useTangent&&it>=3&&(it-3)%3===0&&ev.active.some(Boolean)){
      try{
        const action=prepareTangentAction(system,previous,u,laws,ev.active);guardedPoints=Math.max(guardedPoints,action.guarded);
        const preconditioned=v=>{
          const d=solveSparseSystem(system,action.apply(v),{tolerance:3e-4,maxIterations:3000}).x;
          return Float64Array.from(v,(x,i)=>x+d[i]);
        };
        const proposal=action.smooth?solveTangentKrylov(preconditioned,step):null;
        if(proposal&&norm(proposal)<=30*norm(step))for(let ls=0;ls<6;ls++){
          const alpha=2**(-ls),v=new Float64Array(u);system.freeDofs.forEach((dof,i)=>v[dof]+=alpha*proposal[i]);
          try{const candidate=evalAt(v);if(candidate.d.relativeResidual<d.relativeResidual*.9||candidate.d.relativeResidual<=tol){next=candidate;nextU=v;tangentSteps++;break;}}catch{}
        }
      }catch{} // The existing elastic direction remains available for rejected proposals.
    }
    for(let ls=0;!next&&ls<8;ls++){
      const alpha=2**(-ls),v=new Float64Array(u);system.freeDofs.forEach((dof,i)=>v[dof]+=alpha*step[i]);
      try{const c=evalAt(v);if(c.d.relativeResidual<d.relativeResidual*(1-1e-5*alpha)||c.d.relativeResidual<=tol){next=c;nextU=v;break;}}catch(e){lastReason=e.message;}
    }
    if(!next)return {ok:false,reason:'line search stalled'+(lastReason?': '+lastReason:''),iterations:it,tangentSteps,guardedPoints,residual:d.relativeResidual};
    cur=next;u=nextU;
  }
  throw Error('Unexpected solver exit');
}
export function advanceLoad(system,state,target,laws,options={}){
  const origin=new Float64Array(state.forces),log=[];
  let fraction=0,step=1/(options.loadSteps||4),current=state;
  while(fraction<1-1e-10){
    const next=Math.min(1,fraction+step),F=Float64Array.from(target,(v,i)=>origin[i]+next*(v-origin[i]));
    const r=equilibratePlastic(system,current,F,laws,options);
    log.push({fraction:next,accepted:r.ok,iterations:r.iterations,tangentSteps:r.tangentSteps??0,guardedPoints:r.guardedPoints??0,residual:r.residual,reason:r.reason??null,activePoints:r.activePoints??null});
    options.onStep?.({type:'load',...log.at(-1)});
    if(r.ok){current={...r.state,multiplier:1};fraction=next;step=Math.min(1-fraction,step*1.5);}
    else{step/=2;if(step<1/128||log.length>=64)return {ok:false,state:current,fraction,log,reason:r.reason};}
    if(log.length>=64&&fraction<1-1e-10)return {ok:false,state:current,fraction,log,reason:'load step cap'};
  }
  return {ok:true,state:current,fraction,log};
}
export function safetyContinuation(system,base,materials,{maxMultiplier=2,step=.1,minStep=.025,maxIter=60,tol=1e-5,onStep=()=>{},onProgress=()=>{}}={}){
  if(base.multiplier!==1||!Number.isFinite(maxMultiplier)||maxMultiplier<1||maxMultiplier>5||!Number.isFinite(step)||step<=0||step>.5||!Number.isFinite(minStep)||minStep<=0||minStep>step)throw Error('Invalid strength continuation settings');
  let state=base,M=1,delta=step,firstFailed=null;const log=[{multiplier:1,accepted:true,baseline:true,maxIncrement:0,activePoints:base.active?.reduce((a,b)=>a+b,0)??0}];
  const fullForces=base.forces;
  while(M<maxMultiplier-1e-10&&log.length<40){
    const next=Math.min(maxMultiplier,M+delta);
    const map=new Map(),laws=materials.map(m=>{if(!map.has(m.id))map.set(m.id,prepareMC(reduceStrength(m,next)));return map.get(m.id);});
    const r=equilibratePlastic(system,state,fullForces,laws,{maxIter,tol,onProgress});
    const row={multiplier:next,accepted:r.ok,iterations:r.iterations,residual:r.residual,reason:r.reason??null};
    if(r.ok){row.maxIncrement=maxU(Float64Array.from(r.state.u,(v,i)=>v-state.u[i]));row.maxFromService=maxU(Float64Array.from(r.state.u,(v,i)=>v-base.u[i]));row.activePoints=r.activePoints;row.tensionPoints=r.tensionPoints;row.reactionBalance=r.reactionBalance;row.maxYield=r.maxYield;state={...r.state,multiplier:next};M=next;firstFailed=null;}
    else{firstFailed=next;delta/=2;}
    log.push(row);onStep({type:'strength',...row});
    if(!r.ok&&delta<minStep-1e-12)break;
  }
  return {state,log,lastConverged:M,firstUnresolved:firstFailed,termination:M>=maxMultiplier-1e-10?'requested ceiling reached':log.length>=40?'step cap':'numerical stopping interval',certifiedFS:null};
}
export function trialNonlinearProject(){
  const p=createAdvancedProject();p.analysis.elementType='tet10';p.analysis.mesh='coarse';
  // Independent, illustrative effective-strength model: never convert unknown
  // original clay c or su into c-prime. Associated default for algorithm testing.
  const values={'sand-fill':[5,32],'cl-medium':[15,25],'cl-very-stiff':[35,28],'cl-hard':[100,32],'riprap':[0,36],'clay-effective-trial':[5,25]};
  return {project:p,materials:p.materials.map(m=>{const [c,phi]=values[m.id]||[10,25];return {id:m.id,E:m.E,nu:m.nu,c,phi,psi:phi,ft:0,gammaDry:m.gammaDry,gammaSat:m.gammaSat,source:'Explicit effective-strength trial; not calibrated; original clay c/su not used'};}),scenario:'service',resolution:'preview',maxMultiplier:1.5,step:.1,maxIter:55,tol:2e-4,loadSteps:4};
}
export function buildPlasticModel(config){
  const p=normalizeAdvancedProject(config.project);
  if(p.analysis.elementType!=='tet10')throw Error('Nonlinear solver requires Tet10');
  if(!['preview','coarse','standard'].includes(config.resolution))throw Error('Unknown nonlinear mesh');
  p.analysis.mesh=config.resolution==='preview'?'coarse':config.resolution;
  const map=new Map();
  for(const m of config.materials){if(map.has(m.id))throw Error('Duplicate material');prepareMC(m);if(![m.gammaDry,m.gammaSat].every(Number.isFinite)||m.gammaDry<0||m.gammaSat<m.gammaDry)throw Error('Invalid unit weight');map.set(m.id,{...m});}
  p.materials=p.materials.map(m=>{const t=map.get(m.id);if(!t)throw Error('Missing trial material '+m.id);return {...m,...t};});
  const mesh=buildAdvancedMesh(p,config.resolution==='preview'?[8,5,2]:null),materials=mesh.elementMaterialIds.map(id=>map.get(id));
  const system=createTet10System(mesh,materials);
  const lookup=new Map(),laws=materials.map(m=>{if(!lookup.has(m.id))lookup.set(m.id,prepareMC(m));return lookup.get(m.id);});
  const phaseMap=new Map(p.phases.filter(s=>s.enabled!==false).map(s=>[s.id,s]));
  let s=phaseMap.get(config.scenario);if(!s)throw Error('Unknown target phase');
  const path=[],seen=new Set();while(s){if(seen.has(s.id))throw Error('Circular phase history');seen.add(s.id);path.unshift(s);if(s.parentId&&!phaseMap.has(s.parentId))throw Error('Missing enabled parent phase');s=s.parentId?phaseMap.get(s.parentId):null;}
  const reference={id:'reference',label:'Stress-free gravity initialization',riverLevel:p.water.referenceRiver,groundwaterLevel:p.water.referenceGround,surchargeFactor:p.initial?.surchargeFactor??0,rockFactor:p.initial?.rockFactor??0};
  const phases=[reference,...path].map(s=>({id:s.id,label:s.label,forces:assembleTet10Forces({...p,geometry:{...p.geometry,rockThickness:p.geometry.rockThickness*s.rockFactor},loads:{...p.loads,surcharge:p.loads.surcharge*s.surchargeFactor}},mesh,s,system.tetrahedra)}));
  return {system,materials,laws,phases};
}
function fields(system,state,service=null){
  const points=[];let maxHistory=0,maxStep=0;
  const deltaU=Float64Array.from(state.u,(v,i)=>v-(service?.u[i]??0));
  for(let i=0;i<system.tetrahedra.length;i++)for(let j=0;j<4;j++){
    const k=4*i+j,h=state.history[k],d=h-(service?.history[k]??0),sp=state.stepPlastic?.[k]??0;
    maxHistory=Math.max(maxHistory,h);maxStep=Math.max(maxStep,d);
    points.push({element:i,gauss:j,xyz:system.tetrahedra[i].quadrature[j].point,stress:Array.from(state.stress.subarray(k*6,k*6+6)),plasticNorm:h,shearNorm:state.shearHistory[k],incrementSinceService:d,lastIncrement:sp,active:Boolean(state.active?.[k]),tension:Boolean(state.tension?.[k])});
  }
  return {nodes:system.mesh.nodes,elements:system.mesh.elements,surface:system.mesh.surface.map(f=>({nodes:f.nodes,element:f.element,kind:f.kind})),materialIds:system.mesh.elementMaterialIds,displacement:Array.from(state.u),deltaDisplacement:Array.from(deltaU),gauss:points,maxHistory,maxPlasticSinceService:maxStep,maxDisplacement:maxU(state.u),maxDeltaDisplacement:maxU(deltaU)};
}
export function runNonlinear(config,{onStep=()=>{},onProgress=()=>{}}={}){
  if(!Number.isInteger(config.loadSteps)||config.loadSteps<1||config.loadSteps>16||!Number.isInteger(config.maxIter)||config.maxIter<1||config.maxIter>400||!Number.isFinite(config.tol)||config.tol<1e-8||config.tol>.01)throw Error('Invalid analysis controls');
  const {system,materials,laws,phases}=buildPlasticModel(config);
  let state=zeroPlasticState(system),loadLog=[],completed=[];
  for(const phase of phases){
    const r=advanceLoad(system,state,phase.forces,laws,{loadSteps:config.loadSteps,maxIter:config.maxIter,tol:config.tol,onProgress:v=>onProgress({phase:phase.id,...v}),onStep:v=>onStep({phase:phase.id,...v})});
    loadLog.push({phase:phase.id,label:phase.label,accepted:r.ok,fraction:r.fraction,steps:r.log,reason:r.reason??null});
    if(!r.ok)return {version:NONLINEAR_VERSION,status:'base-not-converged',lastCompleted:completed.at(-1)??null,loadLog,certifiedFS:null,mesh:{nodes:system.mesh.nodes.length,elements:system.mesh.elements.length},output:null};
    state=r.state;completed.push(phase.id);
  }
  const service=state;
  const r=safetyContinuation(system,service,materials,{maxMultiplier:config.maxMultiplier,step:config.step,minStep:config.step/4,maxIter:config.maxIter,tol:config.tol,onStep,onProgress:v=>onProgress({phase:'strength',...v})});
  const {state:final,...safety}=r;
  return {version:NONLINEAR_VERSION,status:'strength-study',loadLog,lastCompleted:completed.at(-1),safety,certifiedFS:null,mesh:{nodes:system.mesh.nodes.length,elements:system.mesh.elements.length},output:fields(system,final,service)};
}
