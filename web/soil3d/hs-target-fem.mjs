/** Confined traction verification with calibrated material parameters.
 * External tractions are independent of the material-point replay.
 */
import {createDoubleHardeningFEM} from './double-hardening-fem.mjs';
import {confinedCube,cubeTraction,checkAffine} from './double-hardening-fem-study.mjs';
import {calibrateReferenceTargets,replayTriaxial,probeOedometer} from './hs-target-calibration.mjs';
const iso=p=>[p,p,p,0,0,0];
const check=(v,m)=>{if(!v)throw Error(m);};
const maxAbs=a=>Math.max(...Array.from(a,Math.abs));
export function calibratedTriaxialPatch(calibration=calibrateReferenceTargets(),{N=1,loadSteps=16}={}){
 check(Number.isInteger(loadSteps)&&loadSteps>=4&&loadSteps<=128,'Invalid calibrated FEM load steps');
 const {material,target,controls}=calibration,p=target.pref,ref=replayTriaxial(calibration,p,{substeps:loadSteps,segments:[.5]}),
  qf=ref.qf,{mesh,fixedDofs}=confinedCube(N),
  fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'elliptic-cap',material,initialStress:iso(p),capRatio:controls.triaxialCapRatio})),{fixedDofs});
 let state=fem.initialize(cubeTraction(mesh,iso(p))),maxForceResidual=0,maxMomentBalance=0,maxStressError=0,maxDisplacementError=0,maxStrainError=0,maxHistoryError=0;
 const steps=[];
 for(let i=1;i<=loadSteps;i++){
  const row=ref.records[i],q=qf/2*i/loadSteps,stress=[p+q,p,p,0,0,0],lat=(row.volumetricStrain-row.axialStrain)/2,
   expected={stress,strain:[row.axialStrain,lat,lat,0,0,0],shearHistory:row.shearHistory,capHistory:0};
  state=fem.step(state,cubeTraction(mesh,stress));
  const err=checkAffine(fem,state,expected);
  check(state.audit.accepted&&state.points.every(s=>s.capHistory===0&&s.capDeviatoricHistory===0),'Calibrated triaxial FEM violated inactive-cap assumption');
  maxForceResidual=Math.max(maxForceResidual,state.audit.relativeResidual);maxMomentBalance=Math.max(maxMomentBalance,state.audit.momentBalance);
  maxStressError=Math.max(maxStressError,err.stressError);maxDisplacementError=Math.max(maxDisplacementError,err.displacementError);maxStrainError=Math.max(maxStrainError,err.strainError);maxHistoryError=Math.max(maxHistoryError,err.shearHistoryError);
  const top=mesh.nodes.map((x,i)=>x[0]===1?i:-1).filter(i=>i>=0),meanAxial=-top.reduce((s,i)=>s+state.u[3*i],0)/top.length;
  steps.push({step:i,q,axialStrain:meanAxial,pointAxialStrain:row.axialStrain,forceResidual:state.audit.relativeResidual,iterations:state.diagnostics.iterations,...err});
 }
 const final=steps.at(-1),E50=final.q/final.axialStrain;
 return {kind:'reference-triaxial-traction',N,loadSteps,mesh:{nodes:mesh.nodes,elements:mesh.elements},
  sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length},E50,pointE50:ref.E50,targetE50:target.E50ref,
  maxForceResidual,maxMomentBalance,maxStressError,maxDisplacementError,maxStrainError,maxHistoryError,steps,fields:fem.fields(state)};
}
export function calibratedOedometerPatch(calibration=calibrateReferenceTargets(),{N=1,stressIncrement=.002}={}){
 check(Number.isFinite(stressIncrement)&&stressIncrement>0&&stressIncrement<=.1,'Invalid reference oedometer stress increment');
 const {material,target,controls}=calibration,p=target.pref,k=controls.oedometerK0,initialStress=[k*p,p,k*p,0,0,0],cap=calibration.reference.Eoed,
  {mesh,fixedDofs}=confinedCube(N,'oedometer'),fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'elliptic-cap',material,initialStress,capRatio:cap.R/cap.p})),{fixedDofs}),
  base=fem.initialize(cubeTraction(mesh,initialStress)),stress=[k*p,p+stressIncrement,k*p,0,0,0],
  state=fem.step(base,cubeTraction(mesh,stress),{tolerance:1e-10});
 const top=mesh.nodes.map((x,i)=>x[1]===1?i:-1).filter(i=>i>=0),meanAxial=-top.reduce((s,i)=>s+state.u[3*i+1],0)/top.length;
 check(state.points.every(s=>s.shearHistory===0&&s.capHistory>0),'Calibrated oedometer FEM did not remain on cap alone');
 let maxVerticalStressError=0,maxLateralStrain=0;
 for(const s of state.points){maxVerticalStressError=Math.max(maxVerticalStressError,Math.abs(s.stress[1]-stress[1]));maxLateralStrain=Math.max(maxLateralStrain,Math.abs(s.strain[0]),Math.abs(s.strain[2]));}
 return {kind:'reference-oedometer-traction',N,mesh:{nodes:mesh.nodes,elements:mesh.elements},sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length},
  stressIncrement,axialStrain:meanAxial,Eoed:stressIncrement/meanAxial,targetEoed:target.Eoedref,pointProbe:probeOedometer(calibration,p,{finiteStrain:.0001,substeps:8}).Eoed,
  maxVerticalStressError,maxLateralStrain,audit:state.audit,diagnostics:state.diagnostics,fields:fem.fields(state)};
}
