/** Explicit S6006 revetment/filter checks. SI units. Source formulas
 * are arithmetic checks, NOT a hydraulic model, new design criteria or
 * field approval. A missing input is never replaced by zero. */
const finite=Number.isFinite,check=(v,m)=>{if(!v)throw Error(m);};
const missing=(o,keys)=>keys.filter(k=>o?.[k]===undefined||o?.[k]===null);
const blocked=(fields,scope)=>({status:'blocked',missing:fields,scope});
const rad=Math.PI/180;
function requireFinite(o,keys){check(keys.every(k=>finite(o[k])),'Nonfinite or nonnumeric hydraulic input');}
export function currentRock(input={}){
 const keys=['relativeSubmergedDensity','ucr','phiOverPsi','KT','Kh','Ks','gravity'],m=missing(input,keys);
 if(m.length)return blocked(m,'S6006 calculation PDF p2 current equation; coefficient definitions and applicability must be verified');
 requireFinite(input,keys);const {relativeSubmergedDensity:D,ucr,phiOverPsi,KT,Kh,Ks,gravity:g}=input;
 check(D>0&&ucr>=0&&phiOverPsi>0&&KT>0&&Kh>0&&Ks>0&&g>0,'Invalid source-current parameters');
 const requiredDiameter=.035*phiOverPsi*(KT*Kh/Ks)*ucr**2/(2*g*D);
 return {status:'calculated-screening',requiredDiameter,formula:'0.035*(phi/psi)*(KT*Kh/Ks)*ucr^2/(2*g*Delta_m)',scope:'Transcribed source equation only; D convention not assumed to equal armor thickness or D50.'};
}
export function waveRock(input={}){
 const keys=['relativeSubmergedDensity','significantWaveHeight','phi','zetaZ','slopeAngleDegrees'],m=missing(input,keys);
 if(m.length)return blocked(m,'S6006 calculation PDF p3 wave equation; coefficient definitions and validity must be verified');
 requireFinite(input,keys);const {relativeSubmergedDensity:D,significantWaveHeight:Hs,phi,zetaZ,slopeAngleDegrees:alpha}=input;
 check(D>0&&Hs>=0&&phi>0&&zetaZ>0&&alpha>=0&&alpha<90,'Invalid source-wave parameters');
 return {status:'calculated-screening',requiredDiameter:Hs*Math.sqrt(zetaZ)/(D*phi*Math.cos(alpha*rad)),formula:'Hs*sqrt(zeta_z)/(Delta_m*phi*cos(alpha))',scope:'Transcribed source equation, not a wave model or verified rock gradation.'};
}
export function toeEmbedment(input={}){
 const keys=['surveyBedElevation','designScouredBedElevation','toeBottomElevation','requiredResidualEmbedment'],m=missing(input,keys);
 if(m.length)return blocked(m,'Geometric check only; requires surveyed bed and independently established design scour');
 requireFinite(input,keys);const {surveyBedElevation:b,designScouredBedElevation:s,toeBottomElevation:t,requiredResidualEmbedment:e}=input;
 check(s<=b&&e>=0,'Invalid scour/embedding elevations');
 return {status:'calculated-screening',scourDepth:b-s,remainingEmbedment:s-t,requiredResidualEmbedment:e,margin:s-t-e,meetsInputGeometry:s-t>=e,
  scope:'Elevation geometry only; no scour prediction, launching apron volume, hydraulic stability or bearing/sliding verification.'};
}
export function verticalHeave(input={}){
 const keys=['gammaSat','gammaW','upperHead','lowerHead','verticalLength','targetRatio'],m=missing(input,keys);
 if(m.length)return blocked(m,'Saturated vertical soil column only; actual exit path and threshold required');
 requireFinite(input,keys);const {gammaSat,gammaW,upperHead,lowerHead,verticalLength:L,targetRatio}=input;
 check(gammaSat>gammaW&&gammaW>0&&L>0&&targetRatio>0,'Invalid saturated vertical gradient input');
 if(input.saturated!==true)return blocked(['confirmed-saturated-column'],'Heave expression not valid for unconfirmed saturation');
 const upwardGradient=(lowerHead-upperHead)/L,criticalGradient=(gammaSat-gammaW)/gammaW,ratio=upwardGradient>0?criticalGradient/upwardGradient:null;
 return {status:'calculated-screening',upwardGradient,criticalGradient,ratio,targetRatio,meetsInputRatio:ratio===null?null:ratio>=targetRatio,
  scope:'Vertical heave/flotation screen, not piping initiation, backward erosion or internal erosion approval. No upward gradient: ratio undefined, not infinite safety.'};
}
export function granularFilter(input={}){
 const keys=['finerD15','finerD85','coarserD15','coarserD85','coarserPercentPassing075mm'],m=missing(input,keys);
 if(m.length)return blocked(m,'Historical HEC-11 §4.4.1 granular adjacent-layer screen');
 requireFinite(input,keys);const {finerD15:a,finerD85:b,coarserD15:c,coarserD85:d,coarserPercentPassing075mm:f}=input;
 check(a>0&&b>=a&&c>=a&&d>=c&&f>=0&&f<=100,'Invalid gradation sizes or fines percentage');
 const retention=c/b,permeabilityProxy=c/a,checks={retention:retention<5,permeabilityAndUniformity:permeabilityProxy>5&&permeabilityProxy<40,fines:f<=5};
 return {status:'calculated-screening',retention,permeabilityProxy,checks,meetsHistoricalRatios:Object.values(checks).every(Boolean),
  scope:'Archived FHWA HEC-11 criteria; not applicable to every dispersive, gap-graded or cohesive soil. Requires full gradation, internal stability and project-approved filter criteria.'};
}
/** Compare tested product values against explicitly chosen project criteria,
 * not inferred AOS/permittivity limits. Include all four independent gates. */
export function geotextile(input={}){
 const keys=['AOSmm','maxAOSmm','permittivityPerS','minPermittivityPerS','punctureN','minPunctureN','gradientRatio','maxGradientRatio'],m=missing(input,keys);
 if(m.length)return blocked(m,'Requires project-specific retention, hydraulic, survivability and clogging criteria/test data');
 requireFinite(input,keys);check(keys.every(k=>input[k]>0),'Invalid geotextile test/criterion');
 if(!input.criteriaBasis||!input.testBasis)return blocked(['criteriaBasis','testBasis'],'Identify accepted project criteria and test conditions');
 const checks={retention:input.AOSmm<=input.maxAOSmm,flow:input.permittivityPerS>=input.minPermittivityPerS,puncture:input.punctureN>=input.minPunctureN,clogging:input.gradientRatio<=input.maxGradientRatio};
 return {status:'calculated-screening',checks,meetsInputCriteria:Object.values(checks).every(Boolean),criteriaBasis:input.criteriaBasis,testBasis:input.testBasis,scope:'Product screening only; no assurance of interface shear, cyclic flow, installation, seams, durability or field performance.'};
}
