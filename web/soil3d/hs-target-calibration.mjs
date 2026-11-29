/**
 * Reference-target mapping for the distinct DP/elliptic-cap research law.
 * NOT native PLAXIS HS calibration or measured S6006 parameters.
 * All stresses and normal strains compression positive, kPa.
 * Fit two parameters to two explicitly different confined stress paths.
 */
import {HS_LAB_TRIAL,normalizeHSLabMaterial,hsLabModuli,triaxialParameters,integratedComplianceFactor} from './hs-lab.mjs';
import {createEllipticCapPoint,normalizeEllipticCap} from './elliptic-cap-point.mjs';
import {doubleHardeningModuli,stressInvariants} from './double-hardening-point.mjs';
export const HS_TARGET_VERSION='1.9-reference-target-calibration-research';
const finite=Number.isFinite,check=(ok,msg)=>{if(!ok)throw Error(msg);};
const iso=p=>[p,p,p,0,0,0];
const axial=(v,e)=>[v/3+e,v/3-e/2,v/3-e/2,0,0,0];
const maxAbs=a=>Math.max(...Array.from(a,Math.abs));
export const CALIBRATION_CONTROLS=Object.freeze({initialShearRatio:.35,dilationRatio:.12,capAspect:1.5,oedometerK0:.7,triaxialCapRatio:10});
function stiffnessRatio(a,p,q){return q/(a.M*p+a.cohesion);}
/** Match E50 via an inactive-cap, fixed confining-stress compression
 * path. Mean stress, not confinement, scales Eur in this 3D model.
 * Use the continuous elastic compliance integral as calibration target.
 */
function fitShear(target,a){
 const conf=target.pref,{qf}=triaxialParameters(target,conf),q=qf/2,p=conf+q/3,
  r=stiffnessRatio(a,p,q),elasticStrain=3*integratedComplianceFactor(target,conf,p)/target.Eurref,
  targetStrain=q/target.E50ref,plasticAxialFactor=1-a.dilationRatio/3,
  h=(targetStrain-elasticStrain)/plasticAxialFactor;
 check(r>a.initialShearRatio&&r<1,'E50 target point does not lie in the active shear-hardening range');
 check(plasticAxialFactor>0&&h>0,'E50 target requires nonpositive plastic shear history');
 const shearStrainScale=h*(1-r)/(r-a.initialShearRatio);
 check(finite(shearStrainScale)&&shearStrainScale>0,'Unreachable E50 target');
 return {confinement:conf,qf,q,p,ratio:r,elasticStrain,targetStrain,shearHistory:h,shearStrainScale};
}
/** Active cap with inactive shear, initial axial effective compression v,
 * equal lateral stress K0*v, and zero lateral strain increments.
 * The cap is initialized at its ellipse radius, NOT from a vertical OCR
 * rule or a simulated preceding geologic consolidation path.
 */
function capTangent(a,v,K0,H){
 const p=v*(1+2*K0)/3,q=v*(1-K0),R=Math.hypot(p,q/a.capAspect),
  {E,K,G}=doubleHardeningModuli(a,p),nv=p/R,nd=q/(a.capAspect*a.capAspect*R),
  Cax=K+4*G/3,Cn=K*nv+2*G*nd,nCn=K*nv*nv+3*G*nd*nd;
 return {v,K0,p,q,R,E,K,G,nv,nd,Cax,Cn,nCn,
  shearRatio:stiffnessRatio(a,p,q),minimumTangent:Cax-Cn*Cn/nCn,
  tangent:Cax-Cn*Cn/(nCn+H*nv)};
}
export function calibrateReferenceTargets(input=HS_LAB_TRIAL,options={}){
 check(options&&typeof options==='object'&&!Array.isArray(options)&&Object.keys(options).every(k=>Object.hasOwn(CALIBRATION_CONTROLS,k)),'Unknown calibration control');
 const target=normalizeHSLabMaterial(input),controls={...CALIBRATION_CONTROLS,...options};
 const {initialShearRatio,dilationRatio,capAspect,oedometerK0,triaxialCapRatio}=controls;
 check(finite(oedometerK0)&&oedometerK0>0&&oedometerK0<=1&&finite(triaxialCapRatio)&&triaxialCapRatio>=1&&triaxialCapRatio<=20,'Invalid calibration path controls');
 const base={Eurref:target.Eurref,nuUr:target.nuUr,pref:target.pref,m:target.m,c:target.c,phi:target.phi,
  initialShearRatio,dilationRatio,capAspect,shearStrainScale:1,capHardening:1};
 const a=normalizeEllipticCap(base),shear=fitShear(target,a);
 check(Math.hypot(shear.p,shear.q/capAspect)<triaxialCapRatio*target.pref,'E50 target intersects cap; choose explicit larger cap ratio');
 const cap=capTangent(a,target.pref,oedometerK0,1);
 check(cap.shearRatio<initialShearRatio-1e-8,'Oedometer reference stress is not strictly inside initial shear surface');
 check(target.Eoedref>cap.minimumTangent&&target.Eoedref<cap.Cax,'Eoed target outside reachable active-cap tangent interval ('+cap.minimumTangent+', '+cap.Cax+') kPa');
 const H=(cap.Cn*cap.Cn/(cap.Cax-target.Eoedref)-cap.nCn)/cap.nv;
 check(finite(H)&&H>0,'Unreachable Eoed target: nonpositive cap hardening');
 const material=normalizeEllipticCap({...base,shearStrainScale:shear.shearStrainScale,capHardening:H});
 const fitted=capTangent(material,target.pref,oedometerK0,H);
 return {version:HS_TARGET_VERSION,target,controls,material,reference:{
  E50:{...shear,requested:target.E50ref,predicted:shear.q/(shear.elasticStrain+(1-material.dilationRatio/3)*material.shearStrainScale*(shear.ratio-material.initialShearRatio)/(1-shear.ratio))},
  Eoed:{...fitted,requested:target.Eoedref,predicted:fitted.tangent},
  Eur:{meanPressure:target.pref,requested:target.Eurref,predicted:doubleHardeningModuli(material,target.pref).E}},
  assumptions:['E50: fixed reference confinement; inactive elliptical cap','Eoed: infinitesimal constrained compression from specified stress ratio on active cap, inactive shear','Eur: mean effective reference pressure, not a fixed-confinement unload modulus across the entire path','Rf is retained only in the scalar HS laboratory comparator; not mapped to the rational 3D shear hardening law','No fitted field data; initial yield ratio, dilation, aspect and lateral stress ratio are user-selectable trial controls']};
}
function checkCalibration(c){
 check(c?.version===HS_TARGET_VERSION&&c.target&&c.material&&c.controls,'Invalid calibration object');
}
/** Analytic inverse strain increments on a prescribed axisymmetric stress
 * path, replayed through the actual nonlinear 3D material. The target
 * stress is independently specified; actual computed stresses, strains,
 * histories and residuals are exported. Cap must remain inactive.
 */
export function replayTriaxial(calibration,conf,{substeps=128,segments=[.5,.25,.5,.75]}={}){
 checkCalibration(calibration);
 check(finite(conf)&&conf>0&&Number.isInteger(substeps)&&substeps>=4&&substeps<=4096&&Array.isArray(segments)&&segments.length&&segments.length<=32&&segments.every(v=>finite(v)&&v>=0&&v<1),'Invalid triaxial replay schedule');
 const {material:a,target,controls}=calibration,{qf}=triaxialParameters(target,conf),law=createEllipticCapPoint(a,{initialStress:iso(conf),capRatio:controls.triaxialCapRatio});
 const history=q=>{
  const r=stiffnessRatio(a,conf+q/3,q);
  check(r<1,'Ultimate shear envelope is not a finite hardening-history target');
  return r<=a.initialShearRatio?0:a.shearStrainScale*(r-a.initialShearRatio)/(1-r);
 };
 let s=law.initial,qOld=0,hOld=0,peak=0,maxStressError=0,maxHistoryError=0,maxYieldViolation=0;
 const records=[{segment:0,step:0,qTarget:0,p:conf,q:0,axialStrain:0,volumetricStrain:0,shearHistory:0,capHistory:0,branch:'initial',stressError:0}],endpoints=[];
 for(let seg=0;seg<segments.length;seg++){
  const start=qOld,end=qf*segments[seg];
  for(let j=1;j<=substeps;j++){
   const q=j===substeps?end:start+(end-start)*j/substeps;
   peak=Math.max(peak,q);
   const h=history(peak),dh=h-hOld,p=conf+q/3,{K,G}=doubleHardeningModuli(a,conf+qOld/3),dq=q-qOld;
   check(Math.hypot(p,q/a.capAspect)<law.initialCapPressure,'Triaxial replay intersects the cap; inactive-cap inverse no longer valid');
   const de=axial(dq/(3*K)-a.dilationRatio*dh,dq/(3*G)+dh),r=law.step(s,de);
   s=r.state;
   const actual=stressInvariants(s.stress),stressError=maxAbs(s.stress.map((v,i)=>v-(i===0?conf+q:i<3?conf:0)));
   maxStressError=Math.max(maxStressError,stressError);maxHistoryError=Math.max(maxHistoryError,Math.abs(s.shearHistory-h));
   maxYieldViolation=Math.max(maxYieldViolation,r.diagnostics.maxYieldViolation);
   check(s.capHistory===0&&s.capDeviatoricHistory===0&&stressError<=2e-6*Math.max(1,conf,qf)&&Math.abs(s.shearHistory-h)<1e-7,'Triaxial inverse replay failed stress or history audit');
   const row={segment:seg+1,step:j,qTarget:q,p:actual.p,q:actual.q,axialStrain:s.strain[0],volumetricStrain:s.strain.slice(0,3).reduce((x,y)=>x+y,0),
    shearHistory:s.shearHistory,capHistory:s.capHistory,branch:r.diagnostics.branch,stressError};
   records.push(row);qOld=q;hOld=h;
  }
  endpoints.push({...records.at(-1),targetFraction:segments[seg]});
 }
 const half=endpoints.find(x=>x.targetFraction===.5),expectedHalf=hsLabModuli(target,conf).E50,
  E50=half?half.q/half.axialStrain:null;
 const continuousElastic=3*integratedComplianceFactor(target,conf,conf+qf/6)/target.Eurref,
  continuousHalfStrain=continuousElastic+(1-a.dilationRatio/3)*history(qf/2);
 return {confinement:conf,qf,substeps,segments,records,endpoints,maxStressError,maxHistoryError,maxYieldViolation,
  E50,E50Target:expectedHalf,E50RelativeError:E50===null?null:(E50-expectedHalf)/expectedHalf,
  continuousE50:(qf/2)/continuousHalfStrain,
  note:'Inverse stress-path strain increments validated by the forward 3D material; left-endpoint stress-dependent stiffness converges with smaller steps. Cap deliberately inactive.'};
}
/** Constrained-compression material probe. Fit only the reference
 * infinitesimal active-cap tangent; finite strains and other stress levels
 * are validation outputs, not targets or presumed exact HS matches.
 */
export function probeOedometer(calibration,verticalStress,{strainIncrement=1e-7,finiteStrain=.002,substeps=80}={}){
 checkCalibration(calibration);
 check(finite(verticalStress)&&verticalStress>0&&finite(strainIncrement)&&strainIncrement>=1e-8&&strainIncrement<=1e-5&&finite(finiteStrain)&&finiteStrain>strainIncrement&&finiteStrain<=.02&&Number.isInteger(substeps)&&substeps>=4&&substeps<=4096,'Invalid oedometer probe');
 const {material:a,target,controls}=calibration,K0=controls.oedometerK0,initialStress=[verticalStress,K0*verticalStress,K0*verticalStress,0,0,0],ref=capTangent(a,verticalStress,K0,a.capHardening);
 check(ref.shearRatio<a.initialShearRatio-1e-8,'Oedometer held-out state outside inactive shear domain');
 const law=createEllipticCapPoint(a,{initialStress,capRatio:ref.R/ref.p}),r=law.step(law.initial,[strainIncrement,0,0,0,0,0]);
 check(r.diagnostics.branch==='cap','Oedometer tangent probe did not activate cap alone');
 const tangent=(r.state.stress[0]-verticalStress)/strainIncrement,expected=hsLabModuli(target,verticalStress).Eoed;
 let s=law.initial,maxYieldViolation=0;const records=[{strain:0,verticalStress,lateralStress:initialStress[1],shearHistory:0,capHistory:0,capDeviatoricHistory:0,branch:'initial'}];
 function segment(de,n){
  for(let i=0;i<n;i++){
   const x=law.step(s,[de/n,0,0,0,0,0]);s=x.state;maxYieldViolation=Math.max(maxYieldViolation,x.diagnostics.maxYieldViolation);
   records.push({strain:s.strain[0],verticalStress:s.stress[0],lateralStress:s.stress[1],shearHistory:s.shearHistory,capHistory:s.capHistory,capDeviatoricHistory:s.capDeviatoricHistory,branch:x.diagnostics.branch});
  }
 }
 segment(finiteStrain,substeps);const loaded=records.at(-1);
 segment(-finiteStrain/4,substeps);const unloaded=records.at(-1);
 segment(finiteStrain/4,substeps);
 return {verticalStress,K0,initialStress,capPressure:law.initial.capPressure,strainIncrement,finiteStrain,substeps,
  Eoed:tangent,EoedTarget:expected,EoedRelativeError:(tangent-expected)/expected,analyticalTangent:ref.tangent,
  tangentProbeError:tangent-ref.tangent,records,loaded,unloaded,reloaded:records.at(-1),maxYieldViolation,
  note:'Finite compression and unload/reload response not fitted; K0 is an explicit reference stress ratio, not calibrated site initial stress.'};
}
export function probeEur(c,{dq=1e-3}={}){
 checkCalibration(c);check(finite(dq)&&dq>0,'Invalid Eur probe increment');const p=c.target.pref,{K,G}=doubleHardeningModuli(c.material,p),law=createEllipticCapPoint(c.material,{initialStress:iso(p),capRatio:c.controls.triaxialCapRatio});
 const de=axial(dq/(3*K),dq/(3*G)),r=law.step(law.initial,de),u=law.step(r.state,de.map(v=>-v));
 check(r.diagnostics.branch==='elastic'&&u.diagnostics.branch==='elastic','Eur probe left elastic range');
 return {target:c.target.Eurref,measured:(r.state.stress[0]-p)/r.state.strain[0],unloadMeasured:(r.state.stress[0]-u.state.stress[0])/(r.state.strain[0]-u.state.strain[0]),
  residualStress:maxAbs(u.state.stress.map((v,i)=>v-(i<3?p:0))),note:'Small elastic loading at p=pref, finite unloading uses pressure-dependent modulus at the loaded stress.'};
}
export function buildHSTargetStudy(input=HS_LAB_TRIAL,options={}){
 const calibration=calibrateReferenceTargets(input,options),p=calibration.target.pref;
 return {version:HS_TARGET_VERSION,calibration,Eur:probeEur(calibration),
  triaxial:[.5,1,2].map(f=>replayTriaxial(calibration,p*f)),oedometer:[.5,1,2].map(f=>probeOedometer(calibration,p*f)),
  refinement:[16,128,512].map(substeps=>{const r=replayTriaxial(calibration,p,{substeps,segments:[.5]});return {substeps,E50:r.E50,target:r.E50Target,error:r.E50-r.E50Target,maxStressError:r.maxStressError};}),
  applicability:'Explicit reference-path mapping of DP/elliptic cap, not native Hardening Soil. Held-out analytical scalar HS targets are comparisons, not real experimental data. No S6006 calibration, tensile/free-surface or coupled-flow integration.',certifiedFS:null};
}
