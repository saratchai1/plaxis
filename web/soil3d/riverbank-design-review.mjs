/** S6006 engineering review package. Four independent screening gates.
 * No result in this module is a certificate, construction release or
 * a native Slope/W reproduction. Trial data is never marked verified. */
import {searchSpencer} from './spencer-screen.mjs';
import {trialProject} from './stability-kernel.mjs';
import {currentRock,waveRock,toeEmbedment,verticalHeave,granularFilter,geotextile} from './riverbank-hydraulic-review.mjs';
import {diagnoseAcceptedBank} from './riverbank-gradient-review.mjs';
import {solveBeam,sectionScreen,pileAxialScreen} from './riverbank-structural-review.mjs';
export const RIVERBANK_REVIEW_VERSION='3.0-s6006-engineering-review-research';
const check=(v,m)=>{if(!v)throw Error(m);};
const finite=Number.isFinite;
export const SOURCE_RECORD=Object.freeze({
 project:'S6006 บ้านแดนเมือง ต.วัดหลวง อ.โพนพิสัย จ.หนองคาย',
 drawings:{url:'https://drive.google.com/file/d/1_4xSWK7Z0dGNkIuleaWB-cOOiFb7Hngc/view',section:'SD-02, PDF p36',beam:'SD-05, PDF p39'},
 calculations:{url:'https://drive.google.com/file/d/1rPYcaPaZLdxwgJ9XuI808WJnzTBlBTnh/view',hydraulics:'p2–3',stability:'p16–17'},
 geometry:{crest:101,toeCrown:88,slopeHV:2.5,armorThickness:.5,nominalRockRange:[.2,.5],minimumSandThickness:1,toeCrownWidth:1.5,toeMinimumDepth:2,toeSideSlopeHV:1.5,walkwayWidth:2.95},
 waterLevels:{drawing:{high:99.1,survey:97.3,low:87.4},calculationSection8:{high:128.16,survey:124.01,low:122.01}},
 reportedSlopeW:[{case:'existing bank',FS:3.378},{case:'designed revetment',FS:2.588},{case:'rapid drawdown',FS:2.164}],
 bf1:{widthMm:250,depthMm:500,barCountPerFace:2,barDiameterMm:12,stirrupDiameterMm:6,stirrupLegs:2,stirrupSpacingMm:200,pilePitchM:3,concreteKgfCm2:210,steelKgfCm2:4000,stirrupKgfCm2:2400,concreteTFm3:2.4},
 note:'Previously reviewed source register. Nominal rock range is not a measured D50; toe minimum depth is not a surveyed toe bottom elevation; water-level datum, station and revisions are unresolved.'
});
export const REVIEW_INPUT_KEYS=Object.freeze(['current','wave','toe','heave','granular','geotextile','section','beamCases','pileAxial']);
function suppliedObject(v,k){
 if(v===undefined||v===null)return {};
 check(typeof v==='object'&&!Array.isArray(v),'Invalid supplied input '+k);
 return v;
}
function blocked(missing,scope){return {status:'blocked',missing,scope};}
export function screenSiteInputs(siteInputs={}){
 check(siteInputs&&typeof siteInputs==='object'&&!Array.isArray(siteInputs)&&Object.keys(siteInputs).every(k=>REVIEW_INPUT_KEYS.includes(k)),'Unknown design review input');
 const get=k=>suppliedObject(siteInputs[k],k);
 const source=SOURCE_RECORD.bf1;
 // Actual design coverage needs confirmed cover, code/factors and material
 // records. Keep the previous workbook arithmetic separate as a trial.
 const trialSectionInputs={b:source.widthMm,h:source.depthMm,cover:40,barDiameter:source.barDiameterMm,barCount:source.barCountPerFace,
  stirrupDiameter:source.stirrupDiameterMm,stirrupLegs:source.stirrupLegs,spacing:source.stirrupSpacingMm,fc:source.concreteKgfCm2*.0980665,
  fy:source.steelKgfCm2*.0980665,fyv:source.stirrupKgfCm2*.0980665,Es:200000,phiM:.9,phiV:.75};
 const trialSection=sectionScreen(trialSectionInputs),L=source.pilePitchM,w=source.concreteTFm3*9.80665*(source.widthMm/1000)*(source.depthMm/1000),
  Egross=4700*Math.sqrt(trialSectionInputs.fc)*1000,I=(source.widthMm/1000)*(source.depthMm/1000)**3/12,
  trialBeam=solveBeam({nodes:[0,L],EI:Egross*I,distributedLoads:[1.4*w],supports:[0,1].map(node=>({node,verticalFixed:true,rotationFixed:false}))});
 const actualSection=sectionScreen(get('section'));
 const cases=siteInputs.beamCases??[];
 check(Array.isArray(cases)&&cases.length<=50,'Invalid beam load cases');
 const names=new Set();
 const beamCases=cases.map(c=>{
  check(c&&typeof c.name==='string'&&c.name.length>0&&!names.has(c.name)&&typeof c.basis==='string'&&c.basis.trim()&&['service','factored'].includes(c.kind),'Each beam case requires unique name, service/factored kind and explicit load/support basis');
  names.add(c.name);return {name:c.name,kind:c.kind,basis:c.basis,result:solveBeam(c.model)};
 });
 const factored=beamCases.filter(c=>c.kind==='factored');
 const envelope=factored.length?{maxPositiveMoment:Math.max(...factored.map(c=>c.result.maxPositiveMoment)),maxNegativeMoment:Math.min(...factored.map(c=>c.result.maxNegativeMoment)),
  maxAbsShear:Math.max(...factored.map(c=>c.result.maxAbsShear)),scope:'Only supplied factored cases; not proof that governing combinations are complete'}:null;
 const demand=beamCases.length?{status:'calculated-screening',cases:beamCases,envelope,scope:'Load cases and support conditions are user-supplied; no automatic load-combination generation or actual pile SSI'}:
  blocked(['confirmed-support-continuity','factored-load-cases','rail/traffic/wind/other-actions'],'Actual BF1 demand remains unavailable');
 return {hydraulic:{current:currentRock(get('current')),wave:waveRock(get('wave')),toe:toeEmbedment(get('toe'))},
  filter:{verticalHeave:verticalHeave(get('heave')),granular:granularFilter(get('granular')),geotextile:geotextile(get('geotextile'))},
  structural:{actualSection,demand,pile:pileAxialScreen(get('pileAxial')),
   trialBF1:{inputs:trialSectionInputs,section:trialSection,selfWeightKnPerM:w,assumedFactor:1.4,assumedSpanM:L,assumedGrossEKnM2:Egross*I,beam:trialBeam,
    status:'trial-only',note:'40 mm cover, gross elastic stiffness, simple support and 1.4D are illustrative assumptions; not the actual BF1 loading/support model. Historical formula screening, no code approval.'}}};
}
export function buildRiverbankReview({bankResults=[],siteInputs={},sliceCount=64}={}){
 check(Array.isArray(bankResults)&&bankResults.length<=10,'Invalid coupled result list');
 check(Number.isInteger(sliceCount)&&sliceCount>=16&&sliceCount<=256,'Invalid circular search resolution');
 const p=trialProject(),water=SOURCE_RECORD.waterLevels.drawing,
  cases=[{id:'high',label:'น้ำสูง',river:water.high,head:water.high},{id:'survey',label:'ระดับสำรวจ',river:water.survey,head:water.survey},{id:'low',label:'น้ำต่ำ',river:water.low,head:water.low},{id:'drawdown',label:'น้ำลด (head คงสูง)',river:water.low,head:water.high}];
 const stability=cases.map(c=>({...c,...searchSpencer({...p,river:c.river,head:c.head},{count:sliceCount})}));
 const gradients=bankResults.map(diagnoseAcceptedBank).sort((a,b)=>a.source.time-b.source.time);
 check(new Set(gradients.map(r=>r.source.time)).size===gradients.length,'Duplicate checkpoint times; provide one mesh study per report');
 const inputScreens=screenSiteInputs(siteInputs),levels=Object.fromEntries(['high','survey','low'].map(k=>[k,SOURCE_RECORD.waterLevels.calculationSection8[k]-water[k]]));
 return {version:RIVERBANK_REVIEW_VERSION,source:SOURCE_RECORD,siteInputs,waterDatumDifferences:levels,
  stability:{trialModel:p,sliceCount,cases:stability,scope:'Finite circular search using earlier trial section and mixed total/effective strength assumptions, hydrostatic internal heads, idealized loads; no calibrated geometry, coupled pore pressures, construction history, exact toe/rock loads, noncircular search or native Slope/W comparison.',certifiedFS:null},
  hydraulic:inputScreens.hydraulic,seepage:{checkpoints:gradients,certifiedPipingSafety:null,scope:'Independent accepted-checkpoint head-gradient diagnostics only. No field groundwater calibration, full exit path, suffusion, backward erosion or filter approval.'},filter:inputScreens.filter,
  structural:inputScreens.structural,readiness:{readyForDesign:false,certifiedFS:null,certifiedPipingSafety:null,structuralApproval:null,hydraulicApproval:null,
   gates:[
    {name:'Global stability',status:'research-verification',remaining:['Reconcile water datum/station','Actual section and layer geometry; measured strengths and groundwater','Native Slope/W or PLAXIS comparison with identical inputs','Noncircular and refined failure surfaces; construction history']},
    {name:'Riprap and toe',status:'input-gated',remaining:['Verified hydraulic design events, current/wave coefficient definitions and units','Actual D50/gradation and material quality','Scour design elevation and toe geometry, launch volume and edge details']},
    {name:'Seepage and filters',status:'research-verification',remaining:['Mesh/path convergence; actual groundwater and permeability','Confirmed saturated exit columns','Full adjacent-layer gradations and product-specific geotextile tests','Internal erosion and interface/installation review']},
    {name:'BF1 and piles',status:'input-gated',remaining:['Complete load combinations and support continuity','Cover, steel anchorage, bending/shear/serviceability and applicable code','Pile geometry, resistances, lateral response, group/settlement and scour-adjusted embedment']}
   ]},scope:'Separate engineering-review and screening module. Existing S6006 coupled MC and experimental double-hardening kernels remain unchanged.'};
}
