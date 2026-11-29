/** Single-reference calibration with pressure-weighted histories.
 * This is a similarity construction for the separate DP/elliptic-cap law,
 * NOT an implementation of the proprietary/full HS yield functions.
 * All comparison curves are analytic scalar HS-inspired targets, not
 * measured laboratory data. No fitting of held-out pressures.
 */
import {HS_LAB_TRIAL,hsLabModuli,triaxialParameters,integratedComplianceFactor} from './hs-lab.mjs';
import {calibrateReferenceTargets} from './hs-target-calibration.mjs';
import {normalizeEllipticCap,createEllipticCapPoint,ellipticHardeningWeights} from './elliptic-cap-point.mjs';
import {doubleHardeningModuli,stressInvariants} from './double-hardening-point.mjs';
export const PRESSURE_HARDENING_VERSION='2.0-pressure-scaled-hardening-research';
const check=(ok,msg)=>{if(!ok)throw Error(msg);},finite=Number.isFinite;
const iso=p=>[p,p,p,0,0,0],axial=(v,e)=>[v/3+e,v/3-e/2,v/3-e/2,0,0,0];
const maxAbs=a=>Math.max(...Array.from(a,Math.abs));
const sum=a=>a.reduce((s,v)=>s+v,0);
const yieldRatio=(a,conf,q)=>q/(a.M*(conf+q/3)+a.cohesion);
function zAt(a,conf,q){
 const r=yieldRatio(a,conf,q);check(r<1,'Finite pressure hardening cannot reach ultimate strength envelope');
 return r<=a.initialShearRatio?0:(r-a.initialShearRatio)/(1-r);
}
function qAtZ(a,conf,z){
 const r=(a.initialShearRatio+z)/(1+z),den=1-r*a.M/3;
 check(den>0,'Invalid axisymmetric stress path inversion');
 return r*(a.M*conf+a.cohesion)/den;
}
// Continuous physical shear history for unit reference shear strain scale:
// integrate S(p(z)) dz, where z=kappa_s/hs_ref. Only used for calibration
// and analytical diagnostics. The production material uses old-state
// weights at each substep and must be independently replayed/refined.
function integralScale(a,conf,z,n){
 if(z===0)return 0;
 let total=0;
 for(let i=0;i<=n;i++){
  const q=qAtZ(a,conf,z*i/n),w=ellipticHardeningWeights(a,conf+q/3).shearScale;
  total+=(i===0||i===n?1:i%2?4:2)*w;
 }
 return total*z/(3*n);
}
function calibratedCapTangent(a,v,k){
 const p=v*(1+2*k)/3,q=v*(1-k),R=Math.hypot(p,q/a.capAspect),
  {E,K,G}=doubleHardeningModuli(a,p),H=a.capHardening*ellipticHardeningWeights(a,p).capScale,
  nv=p/R,nd=q/(a.capAspect*a.capAspect*R),Cax=K+4*G/3,Cn=K*nv+2*G*nd,nCn=K*nv*nv+3*G*nd*nd;
 return {verticalStress:v,K0:k,p,q,R,H,E,K,G,nv,nd,Cax,Cn,nCn,tangent:Cax-Cn*Cn/(nCn+H*nv),
  shearRatio:q/(a.M*p+a.cohesion)};
}
export function calibratePressureHardening(input=HS_LAB_TRIAL,options={}){
 const legacy=calibrateReferenceTargets(input,options),{target,controls}=legacy,
  a=normalizeEllipticCap({...legacy.material,hardeningScaling:'mean-pressure'}),
  conf=target.pref,q=legacy.reference.E50.q,z=zAt(a,conf,q),
  i=integralScale(a,conf,z,512),fine=integralScale(a,conf,z,1024);
 check(fine>0&&Math.abs(i-fine)/fine<1e-8,'Reference shear quadrature did not converge');
 const h=legacy.reference.E50.shearHistory,hs=h/fine,
  H=legacy.material.capHardening/ellipticHardeningWeights(a,legacy.reference.Eoed.p).capScale;
 const material=normalizeEllipticCap({...a,shearStrainScale:hs,capHardening:H});
 return {version:PRESSURE_HARDENING_VERSION,target,controls,material,legacyReference:legacy,
  reference:{E50:{confinement:conf,q,z,continuousPhysicalShearHistory:h,normalizedShearHistory:hs*z,
    integral:fine,quadratureRelativeDifference:Math.abs(i-fine)/fine,requested:target.E50ref},
   Eoed:{...calibratedCapTangent(material,target.pref,controls.oedometerK0),requested:target.Eoedref},
   Eur:{meanPressure:target.pref,requested:target.Eurref,predicted:doubleHardeningModuli(material,target.pref).E}},
  note:'One reference pressure fit. Shear scaling follows shifted-stress similitude; cap hardening modulus scales with mean-pressure elastic modulus. All other stress levels are untuned analytical holdouts.'};
}
function checkFit(c){check(c?.version===PRESSURE_HARDENING_VERSION&&c.material?.hardeningScaling==='mean-pressure'&&c.target&&c.controls,'Invalid pressure-hardening calibration');}
/** Independently prescribe the axisymmetric stress path, derive strain
 * increments using the OLD pressure weights, and replay through the
 * nonlinear forward return. No solve from an imposed target q inside
 * the material itself; all computed stress residuals are checked.
 */
export function replayPressureTriaxial(c,conf,{substeps=256,segments=[.5,.25,.5,.75]}={}){
 checkFit(c);
 check(finite(conf)&&conf>0&&Number.isInteger(substeps)&&substeps>=4&&substeps<=4096&&Array.isArray(segments)&&segments.length>0&&segments.length<=32&&segments.every(x=>finite(x)&&x>=0&&x<1),'Invalid pressure triaxial replay');
 const {material:a,target,controls}=c,{qf}=triaxialParameters(target,conf),law=createEllipticCapPoint(a,{initialStress:iso(conf),capRatio:controls.triaxialCapRatio});
 let s=law.initial,qOld=0,zOld=0,peak=0,raw=0,maxStressError=0,maxHistoryError=0,maxScaledHistoryError=0,maxYieldViolation=0;
 const records=[{segment:0,step:0,p:conf,q:0,qTarget:0,axialStrain:0,volumetricStrain:0,shearHistory:0,scaledShearHistory:0,capHistory:0,scaledCapHistory:0,branch:'initial',stressError:0}],endpoints=[];
 for(let seg=0;seg<segments.length;seg++){
  const start=qOld,end=qf*segments[seg];
  for(let j=1;j<=substeps;j++){
   const q=j===substeps?end:start+(end-start)*j/substeps,p=conf+q/3,pOld=conf+qOld/3,dq=q-qOld;
   peak=Math.max(peak,q);const z=zAt(a,conf,peak),dk=a.shearStrainScale*(z-zOld),dh=ellipticHardeningWeights(a,pOld).shearScale*dk;
   raw+=dh;
   check(Math.hypot(p,q/a.capAspect)<law.initialCapPressure,'Pressure triaxial cap interference');
   const {K,G}=doubleHardeningModuli(a,pOld),r=law.step(s,axial(dq/(3*K)-a.dilationRatio*dh,dq/(3*G)+dh));s=r.state;
   const actual=stressInvariants(s.stress),error=maxAbs(s.stress.map((v,i)=>v-(i===0?conf+q:i<3?conf:0))),
    hError=Math.abs(s.shearHistory-raw),kError=Math.abs(s.scaledShearHistory-a.shearStrainScale*z);
   maxStressError=Math.max(maxStressError,error);maxHistoryError=Math.max(maxHistoryError,hError);maxScaledHistoryError=Math.max(maxScaledHistoryError,kError);
   maxYieldViolation=Math.max(maxYieldViolation,r.diagnostics.maxYieldViolation);
   check(s.capHistory===0&&s.capDeviatoricHistory===0&&s.scaledCapHistory===0&&error<=2e-6*Math.max(1,conf,qf)&&hError<1e-7&&kError<1e-7,'Pressure triaxial stress/history replay audit failed');
   records.push({segment:seg+1,step:j,p:actual.p,q:actual.q,qTarget:q,axialStrain:s.strain[0],volumetricStrain:sum(s.strain.slice(0,3)),
    shearHistory:s.shearHistory,scaledShearHistory:s.scaledShearHistory,capHistory:s.capHistory,scaledCapHistory:s.scaledCapHistory,branch:r.diagnostics.branch,stressError:error});
   qOld=q;zOld=z;
  }
  endpoints.push({...records.at(-1),targetFraction:segments[seg]});
 }
 const half=endpoints.find(x=>x.targetFraction===.5),E50=half?half.q/half.axialStrain:null,expected=hsLabModuli(target,conf).E50,
  qHalf=qf/2,continuousElastic=3*integratedComplianceFactor(target,conf,conf+qHalf/3)/target.Eurref,
  continuousPlastic=(1-a.dilationRatio/3)*a.shearStrainScale*integralScale(a,conf,zAt(a,conf,qHalf),1024);
 return {confinement:conf,qf,substeps,segments,records,endpoints,E50,E50Target:expected,E50RelativeError:E50===null?null:(E50-expected)/expected,
  continuousE50:qHalf/(continuousElastic+continuousPlastic),maxStressError,maxHistoryError,maxScaledHistoryError,maxYieldViolation};
}
export function probePressureOedometer(c,v,{strainIncrement=1e-7,finiteStrain=.002,substeps=80}={}){
 checkFit(c);
 check(finite(v)&&v>0&&finite(strainIncrement)&&strainIncrement>=1e-8&&strainIncrement<=1e-5&&finite(finiteStrain)&&finiteStrain>strainIncrement&&finiteStrain<=.02&&Number.isInteger(substeps)&&substeps>=4&&substeps<=4096,'Invalid pressure oedometer probe');
 const {material:a,target,controls}=c,k=controls.oedometerK0,ref=calibratedCapTangent(a,v,k),initialStress=[v,k*v,k*v,0,0,0];
 check(ref.shearRatio<a.initialShearRatio-1e-8,'Oedometer reference outside inactive shear domain');
 const law=createEllipticCapPoint(a,{initialStress,capRatio:ref.R/ref.p}),r=law.step(law.initial,[strainIncrement,0,0,0,0,0]);
 check(r.diagnostics.branch==='cap','Pressure oedometer tangent did not activate cap alone');
 const Eoed=(r.state.stress[0]-v)/strainIncrement,EoedTarget=hsLabModuli(target,v).Eoed;
 let state=law.initial,maxYieldViolation=0;
 function row(branch){return {strain:state.strain[0],verticalStress:state.stress[0],lateralStress:state.stress[1],shearHistory:state.shearHistory,scaledShearHistory:state.scaledShearHistory,
  capHistory:state.capHistory,scaledCapHistory:state.scaledCapHistory,capDeviatoricHistory:state.capDeviatoricHistory,capPressure:state.capPressure,branch};}
 const records=[row('initial')];
 for(const de of [finiteStrain,-finiteStrain/4,finiteStrain/4])for(let i=0;i<substeps;i++){
  const x=law.step(state,[de/substeps,0,0,0,0,0]);state=x.state;maxYieldViolation=Math.max(maxYieldViolation,x.diagnostics.maxYieldViolation);
  records.push(row(x.diagnostics.branch));
 }
 return {verticalStress:v,K0:k,initialStress,initialCapPressure:law.initialCapPressure,reference:ref,Eoed,EoedTarget,EoedRelativeError:(Eoed-EoedTarget)/EoedTarget,
  analyticalTangent:ref.tangent,tangentProbeError:Eoed-ref.tangent,records,loaded:records[substeps],unloaded:records[2*substeps],reloaded:records.at(-1),maxYieldViolation};
}
export function buildPressureHardeningStudy(input=HS_LAB_TRIAL,options={}){
 const calibration=calibratePressureHardening(input,options),pref=calibration.target.pref,factors=[.25,.5,.75,1,1.5,2,4];
 return {version:PRESSURE_HARDENING_VERSION,calibration,triaxial:factors.map(f=>replayPressureTriaxial(calibration,pref*f)),
  oedometer:factors.map(f=>probePressureOedometer(calibration,pref*f)),refinement:[16,128,512].map(substeps=>{
   const r=replayPressureTriaxial(calibration,pref,{substeps,segments:[.5]});return {substeps,E50:r.E50,target:r.E50Target,error:r.E50RelativeError,maxStressError:r.maxStressError};
  }),certifiedFS:null,
  applicability:'Pressure-weighted DP/ellipse similarity model; only a single reference stress calibration, analytical scalar holdouts (not experimental observations). No full commercial HS or site/FE bank validation.'};
}
