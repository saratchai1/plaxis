import {DOUBLE_HARDENING_TRIAL,DOUBLE_HARDENING_VERSION,createDoubleHardeningPoint,doubleHardeningModuli,doubleHardeningYield,stressInvariants} from './double-hardening-point.mjs';
const iso=p=>[p,p,p,0,0,0];
const axial=(v,e)=>[v/3+e,v/3-e/2,v/3-e/2,0,0,0];
const finite=Number.isFinite;
function path(material,capRatio,increments,substeps){
 const point=createDoubleHardeningPoint(material,{initialStress:iso(100),capRatio});
 const row=(s,segment,step,d=null)=>{
   const y=doubleHardeningYield(material,s.stress,s.shearHistory,s.capPressure);
   return {segment,step,stress:s.stress,strain:s.strain,plasticStrain:s.plasticStrain,
    p:y.p,q:y.q,shearYield:y.shear,capYield:y.cap,shearRatio:y.shearRatio,
    shearHistory:s.shearHistory,capHistory:s.capHistory,capPressure:s.capPressure,endpointPlasticWork:s.endpointPlasticWork,
    branch:d?.branch??'initial',stressResidual:d?.stressResidual??0};
 };
 let state=point.initial;const rows=[row(state,0,0)];
 for(let i=0;i<increments.length;i++){
   const part=increments[i].map(v=>v/substeps);
   for(let j=1;j<=substeps;j++){
     const r=point.step(state,part);state=r.state;
     rows.push(row(state,i+1,j,r.diagnostics));
   }
 }
 return {capRatio,substeps,increments,rows,summary:{
  last:rows.at(-1),maxShearHistory:state.shearHistory,maxCapHistory:state.capHistory,
  maxYieldViolation:Math.max(0,...rows.map(r=>Math.max(r.shearYield,r.capYield))),
  maxStressResidual:Math.max(...rows.map(r=>r.stressResidual)),
  branches:Object.fromEntries(['elastic','shear','cap','shear+cap'].map(b=>[b,rows.filter(r=>r.branch===b).length]))
 }};
}
/** All values here are explicit trial inputs. This is a material-point
 * study, not a calibrated constitutive law or an S6006 calculation. */
export function buildDoubleHardeningStudy(material=DOUBLE_HARDENING_TRIAL,{substeps=40}={}){
 if(!Number.isInteger(substeps)||substeps<4||substeps>500)throw Error('Invalid study substeps');
 const shear={...material,dilationRatio:0},elastic={...material,m:.5,c:0,phi:30};
 const paths=[
  {name:'hydrostatic-nc',label:'Hydrostatic compression and unload/reload',...path(material,1,[axial(.006,0),axial(-.001,0),axial(.003,0)],substeps)},
  {name:'hydrostatic-oc',label:'Hydrostatic compression, cap ratio 2',...path(material,2,[axial(.006,0),axial(-.001,0),axial(.003,0)],substeps)},
  {name:'deviatoric',label:'Constant mean stress, zero dilation',...path(shear,3,[axial(0,.006),axial(0,-.0006),axial(0,.0018)],substeps),materialOverride:{dilationRatio:0}},
  {name:'mixed-3d',label:'Combined volumetric, axial and rotating shear',...path(material,1.2,[[.004,-.001,.001,.002,-.001,.0005],[-.0002,.0001,0,-.0001,.00005,0],[.0015,.001,.001,.0005,.001,-.0005]],substeps)}
 ];
 const model=createDoubleHardeningPoint(elastic,{initialStress:iso(100),capRatio:20}),Kref=doubleHardeningModuli(elastic,100).K,volumeStrain=.003,
  exact=100*(1+.5*Kref*volumeStrain/100)**2;
 const refinement=[8,64,512].map(n=>{
  const r=model.step(model.initial,axial(volumeStrain,0),{substeps:n}),p=stressInvariants(r.state.stress).p;
  return {substeps:n,p,exact,absoluteError:Math.abs(p-exact)};
 });
 const a={...material,m:0},sim=createDoubleHardeningPoint(a,{initialStress:iso(100),capRatio:1.2}),{K,G}=doubleHardeningModuli(a,100),M=sim.material.M,k=sim.material.cohesion,ls=.0017,lc=.0032,
  p=120+a.capHardening*lc,q=(a.initialShearRatio+(1-a.initialShearRatio)*ls/(a.shearStrainScale+ls))*(M*p+k),
  de=axial((p+K*lc-K*a.dilationRatio*ls-100)/K,(q+3*G*ls)/(3*G)),r=sim.step(sim.initial,de),t=sim.numericalTangent(sim.initial,de);
 return {version:DOUBLE_HARDENING_VERSION,material,substeps,paths,refinement,simultaneous:{
  expected:{p,q,shearHistory:ls,capHistory:lc},actual:{...r.diagnostics,shearHistory:r.state.shearHistory,capHistory:r.state.capHistory},
  tangent:t
 },applicability:'Research material point: invariant Drucker-Prager plus flat cap, not PLAXIS HS. Mean cap ratio is not oedometer OCR. No 3D FE or hydraulic integration, calibration or FS.'};
}
