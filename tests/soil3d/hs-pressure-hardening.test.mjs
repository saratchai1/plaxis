import test from 'node:test';
import assert from 'node:assert/strict';
import {calibratePressureHardening,replayPressureTriaxial,probePressureOedometer,buildPressureHardeningStudy} from '../../web/soil3d/hs-pressure-hardening.mjs';
import {createEllipticCapPoint,ellipticHardeningWeights} from '../../web/soil3d/elliptic-cap-point.mjs';
import {HS_LAB_TRIAL,hsLabModuli} from '../../web/soil3d/hs-lab.mjs';
import {pressureTriaxialPatch,pressureOedometerPatch} from '../../web/soil3d/hs-pressure-fem.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
const iso=p=>[p,p,p,0,0,0],axial=(v,e)=>[v/3+e,v/3-e/2,v/3-e/2,0,0,0];
test('single-reference scaling retains the scalar targets and independently integrated shear strain',()=>{
 const c=calibratePressureHardening(),a=c.material,r=c.reference.E50;
 let integral=0;
 const n=20000,dz=r.z/n;
 for(let i=0;i<n;i++){
  const z=(i+.5)*dz,k=(a.initialShearRatio+z)/(1+z),q=k*(a.M*r.confinement+a.cohesion)/(1-k*a.M/3),p=r.confinement+q/3;
  integral+=((a.c*a.cos+p*a.sin)/(a.c*a.cos+a.pref*a.sin))**(1-a.m)*dz;
 }
 near(a.shearStrainScale*integral,r.continuousPhysicalShearHistory,1e-10);
 near(c.reference.Eoed.tangent,c.target.Eoedref,1e-8);
 near(c.reference.Eur.predicted,c.target.Eurref,1e-8);
 assert.equal(a.hardeningScaling,'mean-pressure');
 assert.throws(()=>createEllipticCapPoint({...a,hardeningScaling:'unknown'},{initialStress:iso(100)}),/Invalid hardening scaling/);
});
test('independent pressure-weighted simultaneous return matches both histories at nonreference p',()=>{
 const c=calibratePressureHardening(),a=c.material,p0=200,pc0=p0*1.2,ls=.0017,lc=.0032,
  w=(a.c*a.cos+p0*a.sin)/(a.c*a.cos+a.pref*a.sin),S=w**(1-a.m),F=w**a.m,E=a.Eurref*F,K=E/(3*(1-2*a.nuUr)),G=E/(2*(1+a.nuUr)),
  ks=ls/S,kc=F*lc,pc=pc0+a.capHardening*kc,r=a.initialShearRatio+(1-a.initialShearRatio)*ks/(a.shearStrainScale+ks),
  A=1+(r*a.M/a.capAspect)**2,B=2*r*r*a.M*a.cohesion/a.capAspect**2,C=(r*a.cohesion/a.capAspect)**2-pc*pc,
  p=-2*C/(B+Math.sqrt(B*B-4*A*C)),q=r*(a.M*p+a.cohesion),hd=lc*q/(p*a.capAspect**2),
  de=axial((p-p0)/K+lc-a.dilationRatio*ls,q/(3*G)+ls+hd),law=createEllipticCapPoint(a,{initialStress:iso(p0),capRatio:1.2}),result=law.step(law.initial,de),s=result.state;
 assert.equal(result.diagnostics.branch,'shear+cap');
 near(result.diagnostics.p,p,2e-7);near(result.diagnostics.q,q,2e-7);near(s.capPressure,pc,2e-7);
 near(s.shearHistory,ls,1e-10);near(s.capHistory,lc,1e-10);near(s.scaledShearHistory,ks,1e-10);near(s.scaledCapHistory,kc,1e-10);
 near(s.capDeviatoricHistory,hd,1e-10);
 near(law.auditYield(s).shear,0,1e-7);near(law.auditYield(s).cap,0,1e-7);
 near(result.diagnostics.shearScale,S,1e-12);near(result.diagnostics.capScale,F,1e-12);
 const T=law.numericalTangent(law.initial,de);assert.ok(T.available,JSON.stringify(T));
 // Pressure changes on a later elastic branch must not rescale stored
 // histories instantaneously. Reduce both mean and deviatoric stress.
 const nowW=(a.c*a.cos+p*a.sin)/(a.c*a.cos+a.pref*a.sin),En=a.Eurref*nowW**a.m,Kn=En/(3*(1-2*a.nuUr)),Gn=En/(2*(1+a.nuUr)),
  u=law.step(s,axial(-2/Kn,-5/(3*Gn)));
 assert.equal(u.diagnostics.branch,'elastic');
 for(const k of ['shearHistory','capHistory','capDeviatoricHistory','scaledShearHistory','scaledCapHistory','capPressure','endpointPlasticWork'])near(u.state[k],s[k],1e-10);
 assert.throws(()=>law.step({...s,scaledCapHistory:s.scaledCapHistory+.1},Array(6).fill(0)),/pressure reconstruction/);
 assert.throws(()=>law.step({...s,scaledShearHistory:undefined},Array(6).fill(0)),/pressure-weighted/);
});
test('no pressure-level refit: all seven triaxial secants match analytical similarity targets',()=>{
 const s=buildPressureHardeningStudy();
 assert.equal(s.triaxial.length,7);assert.equal(s.oedometer.length,7);
 for(const r of s.triaxial){
  near(r.E50Target,hsLabModuli(HS_LAB_TRIAL,r.confinement).E50,1e-8);
  assert.ok(Math.abs(r.continuousE50/r.E50Target-1)<1e-9);
  assert.ok(Math.abs(r.E50RelativeError)<.0003,JSON.stringify([r.confinement,r.E50RelativeError]));
  assert.ok(r.maxStressError<1e-6&&r.maxScaledHistoryError<1e-8&&r.maxHistoryError<1e-8);
  assert.ok(r.records.every(x=>x.capHistory===0&&x.scaledCapHistory===0));
 }
 const errors=s.refinement.map(r=>Math.abs(r.error));assert.ok(errors[1]<errors[0]/6&&errors[2]<errors[1]/3);
 for(const r of s.oedometer){
  assert.ok(Math.abs(r.EoedRelativeError)<.006,JSON.stringify([r.verticalStress,r.EoedRelativeError]));
  assert.ok(Math.abs(r.tangentProbeError)<2);
  for(const k of ['shearHistory','scaledShearHistory','capHistory','scaledCapHistory'])near(r.unloaded[k],r.loaded[k],1e-9);
 }
 assert.equal(s.certifiedFS,null);
});
test('pressure scaling also respects a different exponent and reference pressure',()=>{
 const c=calibratePressureHardening({...HS_LAB_TRIAL,m:.8,pref:150});
 for(const conf of [75,150,300]){
  const r=replayPressureTriaxial(c,conf,{substeps:256,segments:[.5]});
  assert.ok(Math.abs(r.continuousE50/r.E50Target-1)<1e-8&&Math.abs(r.E50RelativeError)<.002);
 }
});
test('independent Tet10 held-out triaxial tractions recover weighted history and point response',()=>{
 const c=calibratePressureHardening();
 for(const confinement of [50,200]){
  const r=pressureTriaxialPatch(c,{confinement,loadSteps:16});
  assert.ok(Math.abs(r.E50/r.pointE50-1)<1e-5&&Math.abs(r.E50/r.targetE50-1)<.003);
  assert.ok(r.maxForceResidual<=1e-8&&r.maxStressError<1e-4&&r.maxDisplacementError<1e-7&&r.maxScaledHistoryError<1e-7);
  assert.ok(r.fields.gauss.every(p=>p.scaledShearHistory>0&&p.scaledCapHistory===0));
 }
});
test('laterally restrained held-out Tet10 cap probe conserves weighted cap-pressure relation',()=>{
 const r=pressureOedometerPatch();
 assert.ok(r.audit.accepted&&r.maxLateralStrain<1e-9&&r.maxVerticalStressError<1e-6&&r.maxCapReconstructionError<1e-7);
 assert.ok(Math.abs(r.Eoed/r.targetEoed-1)<.002);
 assert.ok(r.fields.gauss.every(p=>p.scaledCapHistory>0&&p.scaledShearHistory===0));
});
