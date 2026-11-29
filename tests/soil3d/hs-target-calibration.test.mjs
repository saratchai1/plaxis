import test from 'node:test';
import assert from 'node:assert/strict';
import {HS_LAB_TRIAL,hsLabModuli} from '../../web/soil3d/hs-lab.mjs';
import {calibrateReferenceTargets,replayTriaxial,probeOedometer,probeEur,buildHSTargetStudy} from '../../web/soil3d/hs-target-calibration.mjs';
import {calibratedTriaxialPatch,calibratedOedometerPatch} from '../../web/soil3d/hs-target-fem.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
test('reference parameters reconstruct targets with independent quadrature and cap consistency',()=>{
 const c=calibrateReferenceTargets(),a=c.material,s=c.reference.E50,cap=c.reference.Eoed;
 // Independent midpoint integration of elastic compliance at fixed sigma3.
 let elastic=0;const n=10000,dq=s.q/n;
 for(let i=0;i<n;i++){
  const p=s.confinement+(i+.5)*dq/3,F=((a.c*a.cos+p*a.sin)/(a.c*a.cos+a.pref*a.sin))**a.m;
  elastic+=dq/(a.Eurref*F);
 }
 const h=a.shearStrainScale*(s.ratio-a.initialShearRatio)/(1-s.ratio);
 near(s.q/(elastic+(1-a.dilationRatio/3)*h),c.target.E50ref,1e-5);
 near(cap.Cax-cap.Cn**2/(cap.nCn+a.capHardening*cap.nv),c.target.Eoedref,1e-8);
 near(probeEur(c).measured,c.target.Eurref,1e-4);
 assert.ok(a.shearStrainScale>0&&a.capHardening>0);
});
test('forward triaxial replay fits reference secant and converges under material increment refinement',()=>{
 const c=calibrateReferenceTargets(),r=[16,128,512].map(substeps=>replayTriaxial(c,c.target.pref,{substeps,segments:[.5]}));
 const e=r.map(s=>Math.abs(s.E50RelativeError));
 assert.ok(e[1]<e[0]/6&&e[2]<e[1]/3&&e[2]<1e-4,JSON.stringify(e));
 assert.ok(r.every(s=>s.maxStressError<1e-6&&s.maxHistoryError<1e-9&&s.records.every(x=>x.capHistory===0)));
});
test('unload/reload retains shear history and nonzero irreversible axial strain',()=>{
 const c=calibrateReferenceTargets(),r=replayTriaxial(c,100,{segments:[.5,0,.5,.75],substeps:128}),[a,b,d,e]=r.endpoints;
 near(b.shearHistory,a.shearHistory,1e-10);near(d.shearHistory,a.shearHistory,1e-10);
 assert.ok(b.axialStrain>0&&b.axialStrain<a.axialStrain&&e.shearHistory>d.shearHistory);
 assert.ok(Math.abs(d.axialStrain-a.axialStrain)<1e-5);
});
test('active-cap oedometer one-sided tangent verified at two perturbation sizes; finite path not assumed identical',()=>{
 const c=calibrateReferenceTargets(),a=probeOedometer(c,100,{strainIncrement:1e-6}),b=probeOedometer(c,100,{strainIncrement:1e-7});
 assert.ok(Math.abs(b.tangentProbeError)<Math.abs(a.tangentProbeError)/5&&Math.abs(b.EoedRelativeError)<1e-4);
 assert.ok(b.loaded.capHistory>0&&b.loaded.shearHistory>0);
 near(b.unloaded.capHistory,b.loaded.capHistory,1e-10);near(b.unloaded.shearHistory,b.loaded.shearHistory,1e-10);
 near(b.reloaded.capHistory,b.loaded.capHistory,1e-10);near(b.reloaded.shearHistory,b.loaded.shearHistory,1e-10);
 assert.ok(Math.abs(b.reloaded.verticalStress-b.loaded.verticalStress)<.1); // hypoelastic integration error, not exact closed loop
});
test('held-out stress levels report mismatch without refitting parameters',()=>{
 const s=buildHSTargetStudy(),[lo,ref,hi]=s.triaxial,[ol,or,oh]=s.oedometer;
 near(lo.E50Target,hsLabModuli(HS_LAB_TRIAL,50).E50);near(hi.E50Target,hsLabModuli(HS_LAB_TRIAL,200).E50);
 assert.ok(lo.E50RelativeError<-.15&&hi.E50RelativeError>.15);
 assert.ok(ol.EoedRelativeError>.03&&oh.EoedRelativeError<-.03);
 assert.ok(Math.abs(ref.E50RelativeError)<.001&&Math.abs(or.EoedRelativeError)<.001);
 assert.equal(s.certifiedFS,null);
});
test('unreachable calibration, cap interference and invalid input fail closed',()=>{
 assert.throws(()=>calibrateReferenceTargets({...HS_LAB_TRIAL,Eoedref:1000}),/outside reachable/);
 assert.throws(()=>calibrateReferenceTargets(HS_LAB_TRIAL,{initialShearRatio:.8}),/active shear-hardening/);
 assert.throws(()=>calibrateReferenceTargets(HS_LAB_TRIAL,{oedometerK0:.43}),/inside initial shear/);
 assert.throws(()=>calibrateReferenceTargets(HS_LAB_TRIAL,{triaxialCapRatio:1.2}),/intersects cap/);
 assert.throws(()=>calibrateReferenceTargets(HS_LAB_TRIAL,{extra:1}),/Unknown calibration/);
 const c=calibrateReferenceTargets();
 assert.throws(()=>replayTriaxial(c,100,{segments:[1]}),/Invalid triaxial replay/);
 assert.throws(()=>probeEur(c,{dq:0}),/Invalid Eur/);
});
test('independent confined Tet10 triaxial tractions reproduce finite-step reference secant',()=>{
 const c=calibrateReferenceTargets(),r=calibratedTriaxialPatch(c,{N:1,loadSteps:16});
 assert.ok(r.maxDisplacementError<1e-7&&r.maxStressError<1e-4&&r.maxStrainError<1e-7&&r.maxHistoryError<1e-7,JSON.stringify(r.steps.at(-1)));
 assert.ok(r.maxForceResidual<=1e-8&&r.maxMomentBalance<=1e-8);
 assert.ok(Math.abs(r.E50-r.pointE50)/r.pointE50<1e-5);
 assert.ok(Math.abs(r.E50-r.targetE50)/r.targetE50<.003);
});
test('laterally restrained Tet10 oedometer traction independently verifies fitted tangent',()=>{
 const r=calibratedOedometerPatch();
 assert.ok(r.audit.accepted&&r.diagnostics.branches.cap===r.sizes.gaussPoints);
 assert.ok(r.maxVerticalStressError<1e-6&&r.maxLateralStrain<1e-9,JSON.stringify(r.audit));
 assert.ok(Math.abs(r.Eoed-r.targetEoed)/r.targetEoed<.001,JSON.stringify({Eoed:r.Eoed}));
});
