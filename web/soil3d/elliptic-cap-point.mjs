/**
 * Experimental DP / elliptic-cap effective-stress double hardening.
 * Distinct from the flat-cap kernel, and NOT the full PLAXIS HS law.
 * Compression-positive stress and engineering strain; tensor shear stress.
 * Associated cap: R=sqrt(p^2+(q/A)^2), f_c=R-pc.
 * Independent shear multiplier history and cap volumetric plastic strain.
 */
import {normalizeDoubleHardening,stressInvariants,doubleHardeningModuli} from './double-hardening-point.mjs';
export const ELLIPTIC_CAP_VERSION='1.8-elliptic-cap-point-research';
const finite=Number.isFinite,check=(ok,msg)=>{if(!ok)throw Error(msg);};
const v6=a=>a&&a.length===6&&Array.from(a).every(finite);
const sum=a=>a.reduce((s,v)=>s+v,0);
const trace=v=>v[0]+v[1]+v[2];
const strainNorm=v=>Math.sqrt(v[0]**2+v[1]**2+v[2]**2+.5*(v[3]**2+v[4]**2+v[5]**2));
const maxAbs=v=>Math.max(...Array.from(v,Math.abs));
const freeze6=v=>Object.freeze(Array.from(v));
const ratio=(a,h)=>a.initialShearRatio+(1-a.initialShearRatio)*h/(a.shearStrainScale+h);
const strength=(a,p,h)=>ratio(a,h)*(a.M*p+a.cohesion);
const radius=(a,p,q)=>Math.hypot(p,q/a.capAspect);
function elastic(de,K,G){const v=trace(de);return de.map((x,i)=>i<3?K*v+2*G*(x-v/3):G*x);}
function freezeState(s){return Object.freeze({...s,stress:freeze6(s.stress),strain:freeze6(s.strain),plasticStrain:freeze6(s.plasticStrain)});}
export function normalizeEllipticCap(input){
 const a=normalizeDoubleHardening(input),A=input?.capAspect;
 check(finite(A)&&A>=.1&&A<=10,'Invalid elliptic cap aspect ratio');
 const hardeningScaling=input?.hardeningScaling??'constant';
 check(['constant','mean-pressure'].includes(hardeningScaling),'Invalid hardening scaling mode');
 return Object.freeze({...a,capAspect:A,...(hardeningScaling==='constant'?{}:{hardeningScaling})});
}
// Frozen old-state weights. Physical strain history is not reinterpreted
// when pressure changes. The cap weight is the same factor as Eur;
// the shear strain scale is stress / stiffness scaling.
function weights(a,p){
 check(finite(p)&&p>0,'Invalid pressure for hardening weights');
 if(a.hardeningScaling!=='mean-pressure')return {shearScale:1,capScale:1};
 const w=(a.c*a.cos+p*a.sin)/(a.c*a.cos+a.pref*a.sin),
  shearScale=w**(1-a.m),capScale=w**a.m;
 check(finite(shearScale)&&finite(capScale)&&shearScale>0&&capScale>0,'Invalid pressure hardening weights');
 return {shearScale,capScale};
}
export function ellipticHardeningWeights(input,p){return weights(normalizeEllipticCap(input),p);}
/** shearHistory argument means the yield-driving history (weighted when
 * pressure scaling is enabled); use point.auditYield(state) for raw state. */
export function ellipticCapYield(input,stress,shearHistory,capPressure){
 const a=normalizeEllipticCap(input),{p,q}=stressInvariants(stress);
 check(finite(shearHistory)&&shearHistory>=0&&finite(capPressure)&&capPressure>0,'Invalid elliptic-cap history');
 return {p,q,shear:q-strength(a,p,shearHistory),cap:radius(a,p,q)-capPressure,shearRatio:ratio(a,shearHistory)};
}
/** capRatio is pc0/p0, NOT vertical OCR. Non-isotropic initial stress
 * must already satisfy the complete elliptical surface.
 */
export function createEllipticCapPoint(input,{initialStress,capRatio=1}={}){
 const a=normalizeEllipticCap(input),A=a.capAspect,A2=A*A,scaled=a.hardeningScaling==='mean-pressure';
 check(v6(initialStress)&&finite(capRatio)&&capRatio>=1&&capRatio<=20,'Invalid elliptic-cap initial state');
 const {p:p0,q:q0}=stressInvariants(initialStress),pc0=p0*capRatio;
 doubleHardeningModuli(a,p0);
 check(finite(pc0)&&q0<=strength(a,p0,0)+1e-10*Math.max(1,p0)&&radius(a,p0,q0)<=pc0+1e-10*Math.max(1,pc0),'Initial stress outside elliptic-cap or shear surface');
 const key=JSON.stringify([ELLIPTIC_CAP_VERSION,a,Array.from(initialStress),capRatio]),zero=Array(6).fill(0);
 const initial=freezeState({key,stress:initialStress,strain:zero,plasticStrain:zero,shearHistory:0,capHistory:0,capDeviatoricHistory:0,capPressure:pc0,endpointPlasticWork:0,...(scaled?{scaledShearHistory:0,scaledCapHistory:0}:{})});
 const yieldAt=(stress,h,pc)=>ellipticCapYield(a,stress,h,pc);
 const auditYield=s=>yieldAt(s.stress,scaled?s.scaledShearHistory:s.shearHistory,s.capPressure);
 function validate(s){
  check(s?.key===key&&v6(s.stress)&&v6(s.strain)&&v6(s.plasticStrain)&&[s.shearHistory,s.capHistory,s.capDeviatoricHistory,s.capPressure,s.endpointPlasticWork].every(finite)&&
   s.shearHistory>=0&&s.capHistory>=0&&s.capDeviatoricHistory>=0&&s.endpointPlasticWork>=0,'Invalid committed elliptic-cap history');
  if(scaled){
   check([s.scaledShearHistory,s.scaledCapHistory].every(finite)&&s.scaledShearHistory>=0&&s.scaledCapHistory>=0&&
    (s.shearHistory===0?s.scaledShearHistory===0:s.scaledShearHistory>0)&&(s.capHistory===0?s.scaledCapHistory===0:s.scaledCapHistory>0),
    'Invalid pressure-weighted hardening history');
  }
  check(Math.abs(s.capPressure-(pc0+a.capHardening*(scaled?s.scaledCapHistory:s.capHistory)))<=1e-9*Math.max(1,s.capPressure),'Elliptic-cap pressure reconstruction failed');
  const vol=trace(s.plasticStrain),dev=s.plasticStrain.map((v,i)=>i<3?v-vol/3:v);
  check(Math.abs(vol-(s.capHistory-a.dilationRatio*s.shearHistory))<=1e-10*Math.max(1,s.capHistory,s.shearHistory)&&
    Math.sqrt(2/3)*strainNorm(dev)<=s.shearHistory+s.capDeviatoricHistory+1e-10*Math.max(1,s.shearHistory+s.capDeviatoricHistory),'Elliptic-cap plastic history reconstruction failed');
  const y=auditYield(s);
  check(y.p>0&&Math.max(y.shear,y.cap)<=1e-8*Math.max(1,y.p,y.q,s.capPressure),'Committed stress violates elliptic-cap domain');
 }
 /** At fixed shear multiplier ls, t=lc/R (1/kPa) scales the associated
  * cap potential. Solve cap equality by a bounded scalar root in x=K*t.
  * p=(pt+K*d*ls)/(1+x), q=(qt-3G*ls)/(1+3G*x/(K*A^2)).
  * pc=pc_old+Hc*x*p/K. At positive trial p, the cap radius decreases
  * and pc increases with x. Outer bracket enforces shear equality
  * after the cap correction, not a sequential return to separate surfaces.
  */
 function substep(old,de){
  const {p:oldP}=stressInvariants(old.stress),{E,K,G}=doubleHardeningModuli(a,oldP);
  const ds=elastic(de,K,G),trial=old.stress.map((v,i)=>v+ds[i]),{p:pt,q:qt,s:dev}=stressInvariants(trial);
  check(pt>0,'Nonpositive trial mean compression; elliptic-cap tension domain unsupported');
  const {shearScale,capScale}=weights(a,oldP),H=a.capHardening*capScale,d=a.dilationRatio,scale=Math.max(1,pt,qt,old.capPressure,a.cohesion),tol=1e-11*scale;
  let capEvaluations=0,capRootIterations=0;
  function capAt(ls){
   const pn=pt+K*d*ls,qn=Math.max(0,qt-3*G*ls),h=(scaled?old.scaledShearHistory:old.shearHistory)+ls/shearScale;
   const at=x=>{
    capEvaluations++;
    const p=pn/(1+x),q=qn/(1+(3*G/(K*A2))*x),t=x/K,hc=t*p,hd=t*q/A2,pc=old.capPressure+H*hc;
    return {x,t,p,q,h,hc,hd,pc,ls,fc:radius(a,p,q)-pc,fs:q-strength(a,p,h)};
   };
   let r=at(0);
   if(r.fc<=tol)return r;
   let lo=0,hi=1;
   for(let i=0;at(hi).fc>0;i++){check(i<100,'Elliptic-cap bracket overflow');hi*=2;}
   for(let i=0;i<120;i++){
    capRootIterations++;r=at((lo+hi)/2);
    if(Math.abs(r.fc)<=tol)return r;
    if(r.fc>0)lo=r.x;else hi=r.x;
   }
   throw Error('Elliptic-cap return iteration limit');
  }
  let r=capAt(0),shearIterations=0;
  if(r.fs>tol){
   let lo=0,hi=qt/(3*G);
   check(hi>0&&capAt(hi).fs<=tol,'No shear/cap return bracket');
   for(let i=0;i<120;i++){
    shearIterations++;r=capAt((lo+hi)/2);
    if(Math.abs(r.fs)<=tol)break;
    if(r.fs>0)lo=r.ls;else hi=r.ls;
   }
  }
  const shearActive=r.ls>0,capActive=r.x>0,branch=shearActive?(capActive?'shear+cap':'shear'):(capActive?'cap':'elastic');
  check(r.p>0&&r.fs<=4*tol&&r.fc<=4*tol&&(!shearActive||Math.abs(r.fs)<=4*tol)&&(!capActive||Math.abs(r.fc)<=4*tol),'Elliptic-cap complementarity audit failed');
  // Total cap deviatoric multiplier hd is independent of shear history.
  const equiv=r.ls+r.hd,vol=r.hc-d*r.ls,returned=dev.map((v,i)=>(qt>0?v*r.q/qt:0)+(i<3?r.p:0)),
   dp=dev.map((v,i)=>(qt>0?equiv*(i<3?1.5:3)*v/qt:0)+(i<3?vol/3:0));
  const reconstructed=elastic(de.map((v,i)=>v-dp[i]),K,G).map((v,i)=>old.stress[i]+v);
  const stressResidual=maxAbs(returned.map((v,i)=>v-reconstructed[i])),work=sum(returned.map((v,i)=>v*dp[i])),
   expectedWork=(r.q-d*r.p)*r.ls+r.t*(r.p*r.p+r.q*r.q/A2);
  check(stressResidual<=1e-9*scale&&work>=-1e-12*scale&&Math.abs(work-expectedWork)<=1e-10*scale,'Elliptic-cap stress reconstruction or work audit failed');
  const next=freezeState({key,stress:returned,strain:old.strain.map((v,i)=>v+de[i]),plasticStrain:old.plasticStrain.map((v,i)=>v+dp[i]),
   shearHistory:old.shearHistory+r.ls,capHistory:old.capHistory+r.hc,capDeviatoricHistory:old.capDeviatoricHistory+r.hd,capPressure:r.pc,
   ...(scaled?{scaledShearHistory:r.h,scaledCapHistory:old.scaledCapHistory+capScale*r.hc}:{}),
   endpointPlasticWork:old.endpointPlasticWork+Math.max(0,work)});
  validate(next);
  return {state:next,diagnostics:{branch,E,K,G,p:r.p,q:r.q,capPressure:r.pc,shearYield:r.fs,capYield:r.fc,stressResidual,
   deltaShear:r.ls,deltaCap:r.hc,deltaCapDeviatoric:r.hd,capMultiplier:r.t*radius(a,r.p,r.q),
   ...(scaled?{oldMeanPressure:oldP,shearScale,capScale,localCapHardening:H,deltaScaledShear:r.ls/shearScale,deltaScaledCap:capScale*r.hc}:{}),
   endpointPlasticWork:work,shearIterations,capRootIterations,capEvaluations}};
 }
 function step(old,de,{substeps=1}={}){
  validate(old);check(v6(de)&&Number.isInteger(substeps)&&substeps>=1&&substeps<=4096,'Invalid elliptic-cap increment/substeps');
  const part=Array.from(de,v=>v/substeps),branches={elastic:0,shear:0,cap:0,'shear+cap':0},branchSequence=[];
  let state=old,last,maxStressResidual=0,maxYieldViolation=0,totalCapEvaluations=0;
  for(let i=0;i<substeps;i++){
   const r=substep(state,part);state=r.state;last=r.diagnostics;branches[last.branch]++;branchSequence.push(last.branch);
   maxStressResidual=Math.max(maxStressResidual,last.stressResidual);maxYieldViolation=Math.max(maxYieldViolation,last.shearYield,last.capYield);
   totalCapEvaluations+=last.capEvaluations;
  }
  return {state,diagnostics:{...last,substeps,branches,branchSequence,maxStressResidual,maxYieldViolation,totalCapEvaluations}};
 }
 function numericalTangent(old,de,{substeps=1,perturbation=1e-7}={}){
  check(finite(perturbation)&&perturbation>=1e-10&&perturbation<=1e-4,'Invalid elliptic-cap tangent perturbation');
  const center=step(old,de,{substeps}),sig=center.diagnostics.branchSequence.join(',');
  function matrix(h){
   const C=Array.from({length:6},()=>Array(6).fill(0));
   for(let j=0;j<6;j++){
    const plus=Array.from(de),minus=Array.from(de);plus[j]+=h;minus[j]-=h;
    const a=step(old,plus,{substeps}),b=step(old,minus,{substeps});
    if(a.diagnostics.branchSequence.join(',')!==sig||b.diagnostics.branchSequence.join(',')!==sig)return null;
    for(let i=0;i<6;i++)C[i][j]=(a.state.stress[i]-b.state.stress[i])/(2*h);
   }
   return C;
  }
  let C,D;try{C=matrix(perturbation);D=matrix(perturbation/2);}catch(e){return {available:false,reason:'perturbation-outside-domain',detail:e.message};}
  if(!C||!D)return {available:false,reason:'active-branch-change'};
  let delta=0,mag=1,asym=0;
  for(let i=0;i<6;i++)for(let j=0;j<6;j++){delta=Math.max(delta,Math.abs(D[i][j]-C[i][j]));mag=Math.max(mag,Math.abs(D[i][j]));asym=Math.max(asym,Math.abs(D[i][j]-D[j][i]));}
  const refinementError=delta/mag;
  if(refinementError>1e-3)return {available:false,reason:'finite-difference-refinement-failed',refinementError};
  return {available:true,kind:'guarded numerical algorithmic tangent',branch:center.diagnostics.branch,matrix:D,refinementError,relativeAsymmetry:asym/mag};
 }
 return Object.freeze({version:ELLIPTIC_CAP_VERSION,material:a,initial,initialCapPressure:pc0,capRatio,yieldAt,auditYield,step,numericalTangent});
}
export const ELLIPTIC_CAP_TRIAL=Object.freeze({Eurref:60000,nuUr:.2,pref:100,m:.5,c:1,phi:35,initialShearRatio:.35,shearStrainScale:.003,capHardening:10000,dilationRatio:.12,capAspect:1.5});
