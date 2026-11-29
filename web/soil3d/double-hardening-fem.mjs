/**
 * Confined effective-stress Tet10 pilot for the independent DP/flat-cap
 * double-hardening material. NOT full HS, a free-surface bank, or Biot.
 * FEM coordinates/displacements use tension-positive engineering strain;
 * the point kernel uses compression-positive stress AND strain tensors.
 * Both normal and shear signs are reversed at the bridge.
 */
import {createTet10System} from './tet10.mjs';
import {solveSparseSystem} from './fem.mjs';
import {solveTangentKrylov} from './tangent-krylov.mjs';
import {createDoubleHardeningPoint,doubleHardeningModuli,doubleHardeningYield} from './double-hardening-point.mjs';
import {createEllipticCapPoint} from './elliptic-cap-point.mjs';
import {createNoTensionPoint} from './no-tension-point.mjs';

export const DOUBLE_HARDENING_FEM_VERSION='1.7-confined-double-hardening-fem-research';
const finite=Number.isFinite;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const valid=(a,n)=>a&&a.length===n&&Array.from(a).every(finite);
const norm=a=>Math.sqrt(a.reduce((s,v)=>s+v*v,0));
const freeze=a=>Object.freeze(Array.from(a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function strainAt(t,q,u){
 const g=Array.from({length:3},()=>[0,0,0]);
 for(let a=0;a<10;a++)for(let i=0;i<3;i++)for(let j=0;j<3;j++)g[i][j]+=(u[3*t.ids[a]+i]-u[3*t.ids[0]+i])*q.gradients[a][j];
 return [-g[0][0],-g[1][1],-g[2][2],-g[0][1]-g[1][0],-g[1][2]-g[2][1],-g[2][0]-g[0][2]];
}
function internalForces(system,points){
 const f=new Float64Array(system.mesh.nodes.length*3);
 let k=0;
 for(const t of system.tetrahedra)for(const q of t.quadrature){
   const s=points[k++].stress,w=-t.volume*q.weight;
   for(let a=0;a<10;a++){
     const [x,y,z]=q.gradients[a],i=3*t.ids[a];
     f[i]+=w*(x*s[0]+y*s[3]+z*s[5]);
     f[i+1]+=w*(x*s[3]+y*s[1]+z*s[4]);
     f[i+2]+=w*(x*s[5]+y*s[4]+z*s[2]);
   }
 }
 check(f.every(finite),'Nonfinite assembled double-hardening force');
 return f;
}
function audit(model,u,points,forces,tolerance){
 const {system,n,laws}=model,internal=internalForces(system,points),residual=Float64Array.from(system.freeDofs,i=>forces[i]-internal[i]);
 const scale=Math.max(1,norm(Float64Array.from(system.freeDofs,i=>forces[i]))),relativeResidual=norm(residual)/scale;
 const reactions=new Float64Array(n),total=[0,0,0],moment=[0,0,0];
 let forceScale=0,momentScale=0;
 for(let i=0;i<n;i++)if(system.fixed[i])reactions[i]=internal[i]-forces[i];
 for(let i=0;i<system.mesh.nodes.length;i++){
   const f=Array.from({length:3},(_,j)=>forces[3*i+j]+reactions[3*i+j]),x=system.mesh.nodes[i],m=cross(x,f);
   const ext=forces.slice(3*i,3*i+3),r=reactions.slice(3*i,3*i+3);
   forceScale+=norm(ext)+norm(r);momentScale+=norm(cross(x,ext))+norm(cross(x,r));
   for(let j=0;j<3;j++){total[j]+=f[j];moment[j]+=m[j];}
 }
 let maxYieldViolation=0,maxStrainMismatch=0,minMeanStress=Infinity,meanDomainAccepted=true,k=0;
 for(const t of system.tetrahedra)for(const q of t.quadrature){
   const s=points[k],actual=strainAt(t,q,u),y=laws[k].auditYield?laws[k].auditYield(s):laws[k].yieldAt?laws[k].yieldAt(s.stress,s.shearHistory,s.capPressure):doubleHardeningYield(laws[k].material,s.stress,s.shearHistory,s.capPressure);
   maxYieldViolation=Math.max(maxYieldViolation,y.shear,y.cap,y.tension??0);
   meanDomainAccepted=meanDomainAccepted&&(laws[k].allowZeroMean?y.p>=-1e-8:y.p>0);
   minMeanStress=Math.min(minMeanStress,y.p);
   maxStrainMismatch=Math.max(maxStrainMismatch,...actual.map((v,i)=>Math.abs(v-s.strain[i])));
   k++;
 }
 const reactionBalance=norm(total)/Math.max(1,forceScale),momentBalance=norm(moment)/Math.max(1,momentScale);
 return {relativeResidual,reactionBalance,momentBalance,maxYieldViolation,maxStrainMismatch,minMeanStress,
   accepted:relativeResidual<=tolerance&&reactionBalance<=tolerance&&momentBalance<=tolerance&&maxYieldViolation<=1e-5&&maxStrainMismatch<=1e-10&&meanDomainAccepted,
   residual,reactions};
}
const publicAudit=a=>{const {residual,reactions,...rest}=a;return {...rest,reactions:freeze(reactions)};};
/**
 * A record per element: {material, initialStress, capRatio}. Initial
 * compression stress must already be admissible. The caller supplies the
 * actual independently assembled prestress load; it must balance at u=0.
 * No synthetic force ramp is silently applied.
 */
export function createDoubleHardeningFEM(mesh,records,{fixedDofs}={}){
 check(Array.isArray(mesh?.elements)&&mesh.elements.length&&mesh.elements.every(e=>e.length===10)&&Array.isArray(records)&&records.length===mesh.elements.length&&Array.isArray(fixedDofs)&&fixedDofs.length>0,'Invalid confined Tet10 input');
 const elementLaws=records.map(r=>{
  const kind=r.kind??'flat-cap';
  check(['flat-cap','elliptic-cap','no-tension-elliptic-cap'].includes(kind),'Unknown confined material kind');
  return (kind==='no-tension-elliptic-cap'?createNoTensionPoint:kind==='elliptic-cap'?createEllipticCapPoint:createDoubleHardeningPoint)(r.material,{initialStress:r.initialStress,capRatio:r.capRatio,initialCapPressure:r.initialCapPressure});
 });
 const preconditioner=elementLaws.map(l=>{const p=l.initial.stress.slice(0,3).reduce((s,v)=>s+v,0)/3;return {E:(l.moduliAt?l.moduliAt(p):doubleHardeningModuli(l.material,p)).E,nu:l.material.nuUr};});
 const system=createTet10System(mesh,preconditioner,{fixedDofs}),n=mesh.nodes.length*3;
 const laws=elementLaws.flatMap(l=>Array(4).fill(l)),lengthScale=Math.max(...[0,1,2].map(k=>{
   const x=mesh.nodes.map(p=>p[k]);return Math.max(...x)-Math.min(...x);
 }));
 check(lengthScale>0&&finite(lengthScale),'Invalid FEM length scale');
 const model={system,n,laws,lengthScale},owned=new WeakSet();
 function commit(u,points,forces,a,diagnostics){
   const state=Object.freeze({u:freeze(u),points:Object.freeze([...points]),forces:freeze(forces),audit:Object.freeze(publicAudit(a)),diagnostics:Object.freeze(diagnostics)});
   owned.add(state);return state;
 }
 function initialize(forces,{tolerance=1e-8}={}){
   check(valid(forces,n)&&finite(tolerance)&&tolerance>=1e-10&&tolerance<=1e-5,'Invalid prestress load/tolerance');
   const u=new Float64Array(n),points=laws.map(l=>l.initial),a=audit(model,u,points,forces,tolerance);
   check(a.accepted,'Initial confined prestress is not in equilibrium: '+a.relativeResidual);
   return commit(u,points,forces,a,{iterations:0,initial:true});
 }
 function evaluate(previous,u,substeps){
   const du=Float64Array.from(u,(v,i)=>v-previous.u[i]),points=[],branches={elastic:0,shear:0,cap:0,'shear+cap':0};
   let k=0,stressResidual=0,maxYieldViolation=0;
   for(const t of system.tetrahedra)for(const q of t.quadrature){
     const r=laws[k].step(previous.points[k],strainAt(t,q,du),{substeps});
     points.push(r.state);branches[r.diagnostics.branch]=(branches[r.diagnostics.branch]??0)+1;
     stressResidual=Math.max(stressResidual,r.diagnostics.maxStressResidual);
     maxYieldViolation=Math.max(maxYieldViolation,r.diagnostics.maxYieldViolation);k++;
   }
   return {u,points,internal:internalForces(system,points),branches,stressResidual,maxYieldViolation};
 }
 /** Every residual trial integrates from the same immutable prior state.
  * Pressure-dependent stiffness is the material's frozen-substep rule;
  * the global Newton direction uses a finite-difference residual Jacobian
  * and an elastic sparse preconditioner. No symmetric tangent assumption.
  */
 function step(previous,forces,{tolerance=1e-8,maxIterations=60,materialSubsteps=1,krylovLimit=32,krylovTarget=.08,fdStep=1e-7}={}){
   check(owned.has(previous),'Unrecognized committed double-hardening FEM state');
   check(valid(forces,n)&&finite(tolerance)&&tolerance>=1e-10&&tolerance<=1e-5&&Number.isInteger(maxIterations)&&maxIterations>=1&&maxIterations<=200&&Number.isInteger(materialSubsteps)&&materialSubsteps>=1&&materialSubsteps<=256&&Number.isInteger(krylovLimit)&&krylovLimit>=1&&krylovLimit<=80&&finite(krylovTarget)&&krylovTarget>0&&krylovTarget<1&&finite(fdStep)&&fdStep>=1e-9&&fdStep<=1e-4,'Invalid confined FEM solver controls');
   const free=system.freeDofs,scale=Math.max(1,norm(Float64Array.from(free,i=>forces[i]))),trace=[];
   const ev=u=>{const r=evaluate(previous,u,materialSubsteps);r.residual=Float64Array.from(free,i=>forces[i]-r.internal[i]);r.relative=norm(r.residual)/scale;return r;};
   const pre=r=>norm(r)===0?new Float64Array(r.length):solveSparseSystem(system,r,{tolerance:1e-10,maxIterations:5000}).x;
   const shift=(u,v,a)=>{const x=Float64Array.from(u);free.forEach((d,i)=>x[d]+=a*v[i]);return x;};
   let now=ev(Float64Array.from(previous.u)),krylovSteps=0,elasticSteps=0;
   for(let iteration=0;iteration<=maxIterations;iteration++){
     trace.push({iteration,relativeResidual:now.relative,branches:now.branches});
     if(now.relative<=tolerance){
       // Re-evaluate all material points from the prior committed history,
       // then integrate an independent full-vector force/strain audit.
       const final=ev(now.u),a=audit(model,final.u,final.points,forces,tolerance);
       check(a.accepted&&final.maxYieldViolation<=1e-5,'Confined FEM final equilibrium/yield/strain audit failed');
       for(let i=0;i<final.points.length;i++)check(final.points[i].shearHistory>=previous.points[i].shearHistory&&final.points[i].capHistory>=previous.points[i].capHistory&&(final.points[i].capDeviatoricHistory??0)>=(previous.points[i].capDeviatoricHistory??0)&&(final.points[i].scaledShearHistory??0)>=(previous.points[i].scaledShearHistory??0)&&(final.points[i].scaledCapHistory??0)>=(previous.points[i].scaledCapHistory??0)&&(final.points[i].tensionHistory??0)>=(previous.points[i].tensionHistory??0)&&final.points[i].endpointPlasticWork+1e-12>=previous.points[i].endpointPlasticWork,'Committed material history reversed');
       return commit(final.u,final.points,forces,a,{iterations:iteration,krylovSteps,elasticSteps,materialSubsteps,branches:final.branches,maxLocalStressResidual:final.stressResidual,trace});
     }
     if(iteration===maxIterations)break;
     const rhs=pre(now.residual),h=fdStep*lengthScale;
     const apply=v=>{
       let z;
       try{z=ev(shift(now.u,v,h));return pre(Float64Array.from(now.residual,(r,i)=>(r-z.residual[i])/h));}
       catch(e){z=ev(shift(now.u,v,-h));return pre(Float64Array.from(now.residual,(r,i)=>(z.residual[i]-r)/h));}
     };
     let next=null,method='',alphaUsed=0;
     function search(direction,tag){
       if(!direction||!valid(direction,free.length))return;
       for(let ls=0;ls<14;ls++){
         const alpha=2**(-ls);
         try{const z=ev(shift(now.u,direction,alpha));if(z.relative<=tolerance||z.relative<now.relative*(1-1e-4*alpha)){next=z;method=tag;alphaUsed=alpha;return;}}catch{}
       }
     }
     try{search(solveTangentKrylov(apply,rhs,{limit:krylovLimit,target:krylovTarget}),'jfnk');}catch{}
     if(!next)search(rhs,'elastic-fallback');
     check(next,'Confined FEM line search stalled: '+now.relative);
     trace.at(-1).method=method;trace.at(-1).alpha=alphaUsed;
     if(method==='jfnk')krylovSteps++;else elasticSteps++;
     now=next;
   }
   throw Error('Confined FEM iteration limit: '+now.relative);
 }
 /** Proportional load continuation with rollback. A failed trial is
  * logged but never returned as a committed state. */
 function advance(previous,target,{loadSteps=4,minFraction=1/128,maxAttempts=100,solver={}}={}){
   check(owned.has(previous)&&valid(target,n)&&Number.isInteger(loadSteps)&&loadSteps>=1&&loadSteps<=128&&finite(minFraction)&&minFraction>0&&minFraction<=1/loadSteps&&Number.isInteger(maxAttempts)&&maxAttempts>=1&&maxAttempts<=1000,'Invalid confined FEM continuation controls');
   const origin=previous.forces,log=[];let state=previous,fraction=0,size=1/loadSteps;
   while(fraction<1-1e-12&&log.length<maxAttempts){
     const f=Math.min(1,fraction+size),forces=Float64Array.from(target,(v,i)=>origin[i]+f*(v-origin[i]));
     try{const next=step(state,forces,solver);log.push({fraction:f,accepted:true,relativeResidual:next.audit.relativeResidual,iterations:next.diagnostics.iterations});state=next;fraction=f;size=Math.min(1-fraction,size*1.5);}
     catch(e){log.push({fraction:f,accepted:false,reason:e.message});size/=2;if(size<minFraction)break;}
   }
   return {ok:fraction>=1-1e-12,fraction,state,log,reason:fraction>=1-1e-12?null:(log.at(-1)?.reason??'attempt cap')};
 }
 function fields(state){
   check(owned.has(state),'Unrecognized committed double-hardening FEM state');
   return {displacement:[...state.u],gauss:system.tetrahedra.flatMap((t,e)=>t.quadrature.map((q,j)=>{
     const s=state.points[4*e+j];return {element:e,gauss:j,xyz:q.point,compressionStress:s.stress,compressionEngineeringStrain:s.strain,compressionPlasticEngineeringStrain:s.plasticStrain,shearHistory:s.shearHistory,capHistory:s.capHistory,...(s.capDeviatoricHistory===undefined?{}:{capDeviatoricHistory:s.capDeviatoricHistory}),...(s.scaledShearHistory===undefined?{}:{scaledShearHistory:s.scaledShearHistory,scaledCapHistory:s.scaledCapHistory}),...(s.tensionHistory===undefined?{}:{tensionHistory:s.tensionHistory}),capPressure:s.capPressure,endpointPlasticWork:s.endpointPlasticWork};
   }))};
 }
 return Object.freeze({version:DOUBLE_HARDENING_FEM_VERSION,model,initialize,step,advance,fields,applicability:'Confined effective-stress DP with explicit flat-cap or elliptic-cap pilot only. Not HS, not saturated/unsaturated Biot or bank solver; no design FS.'});
}
