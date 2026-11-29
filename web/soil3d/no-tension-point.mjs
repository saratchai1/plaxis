/** Experimental, opt-in low-compression DP/elliptic cap with Rankine
 * zero tensile strength. Compression-positive stress/engineering strain.
 * Solve principal stress and all active plastic multipliers together.
 * Cohesionless cone apex uses a checked subgradient return. No general
 * uniqueness or native HS claim.
 */
import {normalizeEllipticCap,ellipticHardeningWeights} from './elliptic-cap-point.mjs';
import {doubleHardeningModuli,stressInvariants} from './double-hardening-point.mjs';
import {eigenSymmetric,spectralTensor,elasticIncrement} from './plastic-material.mjs';
export const NO_TENSION_VERSION='2.1-rankine-elliptic-research';
export const COHESIONLESS_VERSION='2.2-cohesionless-rankine-elliptic-research';
const finite=Number.isFinite,check=(v,m)=>{if(!v)throw Error(m);};
const sum=v=>v.reduce((a,b)=>a+b,0),norm=v=>Math.hypot(...v),maxAbs=v=>Math.max(0,...v.map(Math.abs));
const v6=v=>v&&v.length===6&&Array.from(v).every(finite);
const ratio=(a,h)=>a.initialShearRatio+(1-a.initialShearRatio)*h/(a.shearStrainScale+h);
const freeze=s=>Object.freeze({...s,stress:Object.freeze([...s.stress]),strain:Object.freeze([...s.strain]),plasticStrain:Object.freeze([...s.plasticStrain])});
const inv=x=>{const p=sum(x)/3,d=x.map(v=>v-p);return {p,d,q:Math.sqrt(1.5)*norm(d)};};
function solveLinear(A,b){
 const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
 for(let k=0;k<n;k++){
  let j=k;for(let i=k+1;i<n;i++)if(Math.abs(M[i][k])>Math.abs(M[j][k]))j=i;
  if(Math.abs(M[j][k])<1e-13)return null;
  [M[j],M[k]]=[M[k],M[j]];const a=M[k][k];for(let i=k;i<=n;i++)M[k][i]/=a;
  for(let i=0;i<n;i++)if(i!==k){const v=M[i][k];for(let j=k;j<=n;j++)M[i][j]-=v*M[k][j];}
 }
 return M.map(r=>r[n]);
}
/** At zero stress (c=0), q is nondifferentiable. The shear potential's
 * deviatoric subgradient n satisfies sum(n)=0, ||n||<=sqrt(3/2).
 * b is the dimensionless elastic-compliance trial strain. Require
 * b = y - L*d/3 - lambda_R, y=L*n, lambda_R>=0.
 * For a fixed L, the minimum-norm y under the lower bounds is a
 * three-dimensional water-fill projection. Feasibility is convex in L.
 * Choose the smallest admissible L (up to numerical tolerance), preferring
 * Rankine-only when possible. This selection is explicit; apex histories
 * are not necessarily unique for a nonassociated multi-surface law.
 */
function apexReturn(b,d,tol){
 const B=sum(b),size=Math.max(1,...b.map(Math.abs)),eps=1e-14*size;
 if(B>eps||b.every(v=>v<=0))return null;
 function minimumY(L){
  const lower=b.map(v=>v+d*L/3);
  if(sum(lower)>eps)return null;
  for(let k=0;k<=2;k++){
   const tau=-sum(lower.slice(0,k))/(3-k);
   if((k===0||lower[k-1]>=tau-eps)&&lower[k]<=tau+eps){
    const y=lower.map((v,i)=>i<k?v:tau);
    return {y,g:norm(y)-Math.sqrt(1.5)*L};
   }
  }
  return null;
 }
 let L,r;
 if(d===0){
  r=minimumY(0);if(!r)return null;
  L=norm(r.y)/Math.sqrt(1.5);r=minimumY(L);
 }else{
  const upper=Math.max(0,-B/d);
  if(!finite(upper)||upper===0)return null;
  // g(L) is convex: distance from zero to the lower-bounded
  // zero-sum plane minus a linear function of L. Locate its
  // minimum on the feasible volume interval, then the left root.
  let lo=0,hi=upper;
  const g=x=>minimumY(x)?.g??Infinity;
  for(let i=0;i<90;i++){
   const x=lo+(hi-lo)/3,y=hi-(hi-lo)/3;
   if(g(x)<=g(y))hi=y;else lo=x;
  }
  let right=(lo+hi)/2;
  if(g(upper)<g(right))right=upper;
  if(g(right)>eps)return null;
  let left=0;
  for(let i=0;i<100;i++){
   const mid=(left+right)/2;
   if(g(mid)<=eps)right=mid;else left=mid;
  }
  L=right;r=minimumY(L);
 }
 if(!r||!(L>0)||!finite(L))return null;
 const ns=r.y.map(v=>v/L-d/3),station=ns.map((v,i)=>L*v-b[i]),devSub=r.y.map(v=>v/L);
 if(station.some(v=>v< -tol)||Math.abs(sum(devSub))>1e-10||norm(devSub)>Math.sqrt(1.5)+1e-10)return null;
 return {L,ns,station,subgradientNorm:norm(devSub)};
}

export function normalizeNoTension(input){
 const a=normalizeEllipticCap(input),pFloor=input?.pFloor;
 // normalizeEllipticCap already requires c>0 or phi>0; the latter
 // includes cohesionless sand without inserting fictitious cohesion.
 check(finite(pFloor)&&pFloor>0&&pFloor<=a.pref,'Invalid explicit stiffness pressure floor');
 return Object.freeze({...a,pFloor});
}
export function noTensionModuli(input,p){
 const a=normalizeNoTension(input);check(finite(p)&&p>=-1e-8,'Invalid committed mean compression');
 const effectivePressure=Math.max(a.pFloor,p);
 return {...doubleHardeningModuli(a,effectivePressure),...ellipticHardeningWeights(a,effectivePressure),effectivePressure};
}
export function createNoTensionPoint(input,{initialStress,initialCapPressure,capRatio}={}){
 const a=normalizeNoTension(input),scaled=a.hardeningScaling==='mean-pressure',A2=a.capAspect**2;
 check(v6(initialStress),'Invalid initial no-tension stress');
 const origin=[...initialStress],{p:p0,q:q0}=stressInvariants(origin),principal=eigenSymmetric(origin).values;
 check(initialCapPressure===undefined||capRatio===undefined,'Specify cap pressure or cap ratio, not both');
 const pc0=initialCapPressure??(p0*(capRatio??1));
 check(finite(pc0)&&pc0>0&&(capRatio===undefined||(finite(capRatio)&&capRatio>=1&&capRatio<=20)),'Explicit positive initial cap pressure required at zero mean stress');
 const version=a.c===0?COHESIONLESS_VERSION:NO_TENSION_VERSION,key=JSON.stringify([version,a,origin,pc0]),zero=Array(6).fill(0);
 function auditYield(s){
  const {p,q}=stressInvariants(s.stress),minPrincipal=Math.min(...eigenSymmetric(s.stress).values),h=scaled?s.scaledShearHistory:s.shearHistory;
  return {p,q,minPrincipal,tension:minPrincipal===0?0:-minPrincipal,shear:q-ratio(a,h)*(a.M*p+a.cohesion),cap:Math.hypot(p,q/a.capAspect)-s.capPressure};
 }
 const initial=freeze({key,stress:origin,strain:zero,plasticStrain:zero,shearHistory:0,capHistory:0,capDeviatoricHistory:0,scaledShearHistory:0,scaledCapHistory:0,tensionHistory:0,capPressure:pc0,endpointPlasticWork:0});
 function validate(s){
  check(s?.key===key&&v6(s.stress)&&v6(s.strain)&&v6(s.plasticStrain)&&['shearHistory','capHistory','capDeviatoricHistory','scaledShearHistory','scaledCapHistory','tensionHistory','endpointPlasticWork'].every(k=>finite(s[k])&&s[k]>=0)&&finite(s.capPressure)&&s.capPressure>0,'Invalid no-tension committed state');
  const vol=sum(s.plasticStrain.slice(0,3)),dev=s.plasticStrain.map((x,i)=>i<3?x-vol/3:x),devEq=Math.sqrt(2/3)*Math.sqrt(sum(dev.map((x,i)=>x*x*(i<3?1:.5))));
  check(Math.abs(s.capPressure-(pc0+a.capHardening*s.scaledCapHistory))<=1e-9*Math.max(1,s.capPressure),'No-tension cap history reconstruction failed');
  check(Math.abs(vol-(s.capHistory-a.dilationRatio*s.shearHistory-s.tensionHistory))<=1e-10*Math.max(1,s.capHistory,s.shearHistory,s.tensionHistory)&&devEq<=s.shearHistory+s.capDeviatoricHistory+2*s.tensionHistory/3+1e-10,'No-tension plastic history reconstruction failed');
  if(!scaled)check(Math.abs(s.scaledShearHistory-s.shearHistory)<1e-10&&Math.abs(s.scaledCapHistory-s.capHistory)<1e-10,'Constant hardening history mismatch');
  const y=auditYield(s),tol=1e-8*Math.max(1,y.q,Math.abs(y.p),s.capPressure);
  check(y.p>=-tol&&Math.max(y.tension,y.shear,y.cap)<=tol,'No-tension committed yield/domain violation');
 }
 validate(initial);
 /** Dimensionless stationarity in trial principal basis:
  * E D^-1 (sigma-trial)/scale + L n_s + T n_cap = lambda_R E/scale.
  * L=lambda_s E/scale, T=t E, t=lambda_cap/R.
  * Rankine multipliers are eliminated by fixing trailing principal
  * stresses at zero. Enumerate active sets, solve smooth equations,
  * and independently check full complementarity, not sequential clipping.
  */
 function substep(old,de){
  const oldP=stressInvariants(old.stress).p,{E,K,G,shearScale:S,capScale:F,effectivePressure}=noTensionModuli(a,oldP),
   trial=old.stress.map((v,i)=>v+elasticIncrement(de,E,a.nuUr)[i]),{values:trialPrincipal,vectors}=eigenSymmetric(trial),
   scale=Math.max(1,maxAbs(trialPrincipal),old.capPressure,a.cohesion),tr=trialPrincipal.map(v=>v/scale),nu=a.nuUr,
   b=tr.map(v=>(1+nu)*v-nu*sum(tr)),d=a.dilationRatio,H=a.capHardening,
   h0=old.scaledShearHistory,pc=old.capPressure/scale,tol=2e-11;
  // Exact elastic orthant projection seed for each Rankine active set.
  function seed(n){
   const s=sum(b.slice(0,n))/(1+nu-nu*n);
   return b.slice(0,n).map(v=>(v+nu*s)/(1+nu));
  }
  function calc(n,sa,ca,z){
   const x=[...z.slice(0,n),...Array(3-n).fill(0)],{p,d:dev,q}=inv(x),L=sa?z[n]:0,T=ca?z[n+Number(sa)]:0;
   if(!x.every(finite)||!finite(L)||!finite(T)||L<0||T<0||p<0||(sa&&q<1e-13))return null;
   const ls=L*scale/E, t=T/E, hc=T*p*scale/E,hd=T*q*scale/(E*A2),h=h0+ls/S,newPc=pc+H*F*hc/scale;
   const ns=dev.map(v=>sa?1.5*v/q-d/3:0),nc=dev.map(v=>p/3+1.5*v/A2);
   const station=x.map((v,i)=>(1+nu)*v-nu*sum(x)-b[i]+L*ns[i]+T*nc[i]);
   const fs=q-ratio(a,h)*(a.M*p+a.cohesion/scale),fc=Math.hypot(p,q/a.capAspect)-newPc;
   const residual=[...station.slice(0,n),...(sa?[fs]:[]),...(ca?[fc]:[])];
   return {x,p,q,dev,L,T,ls,t,hc,hd,h,newPc,ns,nc,station,fs,fc,residual,sa,ca,n};
  }
  function passes(r){
   return r&&r.x.every(v=>v>=0)&&r.x[0]+tol>=r.x[1]&&r.x[1]+tol>=r.x[2]&&
    r.station.slice(r.n).every(v=>v>=-tol)&&maxAbs(r.residual)<=tol*4&&r.fs<=tol*4&&r.fc<=tol*4;
  }
  let bestN=3,projection=null;
  for(let n=3;n>=0;n--){
   const r=calc(n,false,false,seed(n));
   if(r&&r.x.every(v=>v>=0)&&r.station.slice(n).every(v=>v>=-tol)){
    bestN=n;projection=r;break;
   }
  }
  let found=passes(projection)?projection:null,iterations=0,attempts=0;
  // At c=0, the stress-free cone apex is admissible for appropriate
  // increments. Solve the subgradient equations, not q/0 or clipping.
  // Rankine-only projection takes priority; a feasible minimum-shear
  // apex takes priority over the smooth nonassociated candidate sets.
  if(!found&&a.c===0){
   const ar=apexReturn(b,d,tol);
   if(ar){
    const r=calc(0,false,false,[]),ls=ar.L*scale/E;
    found={...r,...ar,ls,h:h0+ls/S,sa:true,apex:true};
   }
  }
  // Try closest Rankine set first, then other sets. Every accepted
  // result must independently satisfy ALL inactive and active surfaces.
  const ns=[3,2,1].sort((a,b)=>Math.abs(a-bestN)-Math.abs(b-bestN));
  const patterns=projection?.fs>tol&&projection?.fc>tol?[[true,true],[true,false],[false,true]]:projection?.fc>tol?[[false,true],[true,true],[true,false]]:[[true,false],[true,true],[false,true]];
  if(!found)outer:for(const n of ns)for(const [sa,ca] of patterns){
   attempts++;
   let z=seed(n).map(v=>Math.max(1e-7,v)),r=calc(n,false,false,z);
   if(sa){if(r.q<1e-10)continue;z.push(Math.max(1e-8,r.fs/(3*G/E+1)));}
   if(ca)z.push(Math.max(1e-8,r.fc/Math.max(.1,r.p+r.q)));
   r=calc(n,sa,ca,z);if(!r)continue;
   for(let k=0;k<70;k++){
    iterations++;
    if(passes(r)){found=r;break outer;}
    if(maxAbs(r.residual)<=tol*4)break; // wrong inactive set, not a root to accept
    const size=z.length,J=Array.from({length:size},()=>Array(size).fill(0));
    let valid=true;
    for(let j=0;j<size;j++){
     const h=1e-6*Math.max(1,Math.abs(z[j])),v=[...z];v[j]+=h;
     const plus=calc(n,sa,ca,v);
     if(!plus){valid=false;break;}
     for(let i=0;i<size;i++)J[i][j]=(plus.residual[i]-r.residual[i])/h;
    }
    if(!valid)break;
    const step=solveLinear(J,r.residual.map(v=>-v));
    if(!step||!step.every(finite))break;
    let next=null;
    for(let j=0;j<24;j++){
     const f=2**(-j),v=z.map((x,i)=>x+f*step[i]);
     // Keep the candidate within its declared positive principal domain.
     if(v.some(x=>x<0))continue;
     const a1=calc(n,sa,ca,v);
     if(a1&&norm(a1.residual)<norm(r.residual)*(1-1e-4*f)){next=a1;z=v;break;}
    }
    if(!next)break;
    r=next;
   }
  }
  check(found&&passes(found),'No admissible simultaneous Rankine/shear/cap return found');
  const r=found,lambda=r.station.map((v,i)=>i<r.n?0:Math.max(0,v)*scale/E),tension=sum(lambda),
   dPrincipal=r.ns.map((v,i)=>r.ls*v+r.T*scale/E*r.nc[i]-lambda[i]),
   stress=spectralTensor(r.x.map(v=>v*scale),vectors),dp=spectralTensor(dPrincipal,vectors).map((v,i)=>i<3?v:2*v),
   expected=elasticIncrement(de.map((v,i)=>v-dp[i]),E,nu).map((v,i)=>v+old.stress[i]),
   stressResidual=maxAbs(stress.map((v,i)=>v-expected[i])),work=sum(stress.map((v,i)=>v*dp[i])),
   p=r.p*scale,q=r.q*scale,expectedWork=(q-d*p)*r.ls+r.t*(p*p+q*q/A2);
  check(stressResidual<=1e-8*scale&&work>=-1e-11*scale&&Math.abs(work-expectedWork)<=1e-9*scale,'No-tension incremental stress/work audit failed');
  const state=freeze({key,stress,strain:old.strain.map((v,i)=>v+de[i]),plasticStrain:old.plasticStrain.map((v,i)=>v+dp[i]),
   shearHistory:old.shearHistory+r.ls,capHistory:old.capHistory+r.hc,capDeviatoricHistory:old.capDeviatoricHistory+r.hd,
   scaledShearHistory:r.h,scaledCapHistory:old.scaledCapHistory+F*r.hc,tensionHistory:old.tensionHistory+tension,
   capPressure:r.newPc*scale,endpointPlasticWork:old.endpointPlasticWork+Math.max(0,work)});
  validate(state);const y=auditYield(state),branch=[r.sa?'shear':'',r.ca?'cap':'',tension>1e-13?'tension':''].filter(Boolean).join('+')||'elastic';
  return {state,diagnostics:{branch,p,q,stressResidual,maxStressResidual:stressResidual,maxYieldViolation:Math.max(0,y.shear,y.cap,y.tension),
   minPrincipal:y.minPrincipal,apex:Boolean(r.apex),...(r.apex?{apexSubgradientNorm:r.subgradientNorm,apexSelection:'minimum-shear-multiplier'}:{}),deltaShear:r.ls,deltaCap:r.hc,deltaCapDeviatoric:r.hd,deltaTension:tension,principalTensionMultipliers:lambda,
   shearYield:y.shear,capYield:y.cap,tensionYield:y.tension,E,K,G,stiffnessPressure:effectivePressure,iterations,attempts,endpointPlasticWork:work}};
 }
 function step(old,de,{substeps=1}={}){
  validate(old);check(v6(de)&&Number.isInteger(substeps)&&substeps>=1&&substeps<=4096,'Invalid no-tension strain increment');
  let state=old,last,maxStressResidual=0,maxYieldViolation=0;const branches={},branchSequence=[];
  const part=Array.from(de,v=>v/substeps);
  for(let j=0;j<substeps;j++){
   const r=substep(state,part);state=r.state;last=r.diagnostics;branches[last.branch]=(branches[last.branch]??0)+1;branchSequence.push(last.branch);
   maxStressResidual=Math.max(maxStressResidual,last.stressResidual);maxYieldViolation=Math.max(maxYieldViolation,last.maxYieldViolation);
  }
  return {state,diagnostics:{...last,substeps,branches,branchSequence,maxStressResidual,maxYieldViolation}};
 }
 return Object.freeze({version,material:a,initial,initialCapPressure:pc0,auditYield,moduliAt:p=>noTensionModuli(a,p),allowZeroMean:true,step});
}
export const NO_TENSION_TRIAL=Object.freeze({Eurref:60000,nuUr:.2,pref:100,m:.5,c:15,phi:35,initialShearRatio:.35,shearStrainScale:.00484789284137909,capHardening:3621.755885133197,dilationRatio:.12,capAspect:1.5,hardeningScaling:'mean-pressure',pFloor:1});
