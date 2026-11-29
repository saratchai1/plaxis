/** Independent external traction tests of pressure-weighted material. */
import {createDoubleHardeningFEM} from './double-hardening-fem.mjs';
import {confinedCube,cubeTraction,checkAffine} from './double-hardening-fem-study.mjs';
import {calibratePressureHardening,replayPressureTriaxial,probePressureOedometer} from './hs-pressure-hardening.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const iso=p=>[p,p,p,0,0,0];
export function pressureTriaxialPatch(c=calibratePressureHardening(),{confinement=100,N=1,loadSteps=16}={}){
 check(Number.isFinite(confinement)&&confinement>0&&Number.isInteger(loadSteps)&&loadSteps>=4&&loadSteps<=128,'Invalid pressure FEM path');
 const {material,controls}=c,ref=replayPressureTriaxial(c,confinement,{substeps:loadSteps,segments:[.5]}),
  {mesh,fixedDofs}=confinedCube(N),fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'elliptic-cap',material,initialStress:iso(confinement),capRatio:controls.triaxialCapRatio})),{fixedDofs});
 let state=fem.initialize(cubeTraction(mesh,iso(confinement))),maxForceResidual=0,maxMomentBalance=0,maxStressError=0,maxDisplacementError=0,maxScaledHistoryError=0,maxHistoryError=0;
 const steps=[],top=mesh.nodes.map((x,i)=>x[0]===1?i:-1).filter(i=>i>=0);
 for(let j=1;j<=loadSteps;j++){
  const row=ref.records[j],q=ref.qf*j/(2*loadSteps),stress=[confinement+q,confinement,confinement,0,0,0],lat=(row.volumetricStrain-row.axialStrain)/2;
  state=fem.step(state,cubeTraction(mesh,stress));
  const err=checkAffine(fem,state,{stress,strain:[row.axialStrain,lat,lat,0,0,0],shearHistory:row.shearHistory,capHistory:0}),
   scaledHistoryError=Math.max(...state.points.map(p=>Math.abs(p.scaledShearHistory-row.scaledShearHistory))),
   axialStrain=-top.reduce((s,i)=>s+state.u[3*i],0)/top.length;
  check(state.audit.accepted&&state.points.every(p=>p.scaledCapHistory===0&&p.capHistory===0&&p.capDeviatoricHistory===0),'Pressure FEM cap interference or unaccepted equilibrium');
  maxForceResidual=Math.max(maxForceResidual,state.audit.relativeResidual);maxMomentBalance=Math.max(maxMomentBalance,state.audit.momentBalance);
  maxStressError=Math.max(maxStressError,err.stressError);maxDisplacementError=Math.max(maxDisplacementError,err.displacementError);
  maxScaledHistoryError=Math.max(maxScaledHistoryError,scaledHistoryError);maxHistoryError=Math.max(maxHistoryError,err.shearHistoryError);
  steps.push({step:j,q,axialStrain,pointAxialStrain:row.axialStrain,forceResidual:state.audit.relativeResidual,scaledHistoryError,...err});
 }
 const final=steps.at(-1),E50=final.q/final.axialStrain;
 return {confinement,N,loadSteps,E50,targetE50:ref.E50Target,pointE50:ref.E50,maxForceResidual,maxMomentBalance,maxStressError,maxDisplacementError,maxScaledHistoryError,maxHistoryError,
  sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length},steps,mesh:{nodes:mesh.nodes,elements:mesh.elements},fields:fem.fields(state)};
}
export function pressureOedometerPatch(c=calibratePressureHardening(),{verticalStress=200,N=1,stressIncrement=.002}={}){
 check(Number.isFinite(verticalStress)&&verticalStress>0&&Number.isFinite(stressIncrement)&&stressIncrement>0&&stressIncrement<=.1,'Invalid pressure oedometer traction');
 const {material,controls}=c,k=controls.oedometerK0,v=verticalStress,initialStress=[k*v,v,k*v,0,0,0],probe=probePressureOedometer(c,v,{finiteStrain:.0001,substeps:8}),
  {mesh,fixedDofs}=confinedCube(N,'oedometer'),fem=createDoubleHardeningFEM(mesh,mesh.elements.map(()=>({kind:'elliptic-cap',material,initialStress,capRatio:probe.reference.R/probe.reference.p})),{fixedDofs}),
  base=fem.initialize(cubeTraction(mesh,initialStress)),state=fem.step(base,cubeTraction(mesh,[k*v,v+stressIncrement,k*v,0,0,0]),{tolerance:1e-10}),
  top=mesh.nodes.map((x,i)=>x[1]===1?i:-1).filter(i=>i>=0),axialStrain=-top.reduce((s,i)=>s+state.u[3*i+1],0)/top.length;
 check(state.audit.accepted&&state.points.every(p=>p.shearHistory===0&&p.scaledShearHistory===0&&p.capHistory>0&&p.scaledCapHistory>0),'Pressure oedometer cap-only verification failed');
 const maxVerticalStressError=Math.max(...state.points.map(p=>Math.abs(p.stress[1]-v-stressIncrement))),
  maxLateralStrain=Math.max(...state.points.map(p=>Math.max(Math.abs(p.strain[0]),Math.abs(p.strain[2])))),
  maxCapReconstructionError=Math.max(...state.points.map(p=>Math.abs(p.capPressure-(probe.initialCapPressure+material.capHardening*p.scaledCapHistory))));
 return {verticalStress,N,stressIncrement,axialStrain,Eoed:stressIncrement/axialStrain,targetEoed:probe.EoedTarget,pointEoed:probe.Eoed,maxVerticalStressError,maxLateralStrain,maxCapReconstructionError,
  audit:state.audit,diagnostics:state.diagnostics,sizes:{nodes:mesh.nodes.length,elements:mesh.elements.length,gaussPoints:state.points.length},mesh:{nodes:mesh.nodes,elements:mesh.elements},fields:fem.fields(state)};
}
