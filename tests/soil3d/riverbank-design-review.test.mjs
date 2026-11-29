import test from 'node:test';
import assert from 'node:assert/strict';
import {solveSpencer,searchSpencer} from '../../web/soil3d/spencer-screen.mjs';
import {trialProject} from '../../web/soil3d/stability-kernel.mjs';
import {currentRock,waveRock,toeEmbedment,verticalHeave,granularFilter,geotextile} from '../../web/soil3d/riverbank-hydraulic-review.mjs';
import {headGradient,diagnosePressureMesh,diagnoseAcceptedBank} from '../../web/soil3d/riverbank-gradient-review.mjs';
import {solveBeam,sectionScreen,pileAxialScreen} from '../../web/soil3d/riverbank-structural-review.mjs';
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
const pin=node=>({node,verticalFixed:true,rotationFixed:false});
const clamp=node=>({node,verticalFixed:true,rotationFixed:true});
test('independently constructed two-slice circular equilibrium recovers known Spencer F, side inclination and normals',()=>{
 // Invert two independent force polygons at F=1.7, E1=10 kN/m.
 // Set t=tan(mean alpha), so sum delta*(cos alpha+t sin alpha)=0:
 // for dry slices, sum W*sin alpha equals sum resisting shear.
 const F=1.7,t=Math.tan(.4),N=[100,100],D=[10,-10],phi=10;
 const slices=[.2,.6].map((a,i)=>{
  const T=(D[i]+N[i]*Math.sin(a))/Math.cos(a),W=N[i]*Math.cos(a)+T*Math.sin(a)-t*D[i],b=1;
  return {b,alpha:a,W,Pv:0,Ph:0,u:0,c:(F*T-N[i]*Math.tan(phi*Math.PI/180))*Math.cos(a),phi,drive:W*Math.sin(a)};
 });
 const r=solveSpencer(slices);assert.ok(r.ok,r.reason);near(r.fs,F);near(r.tanTheta,t);near(r.rows[0].sideRight,10);near(r.rows[1].sideRight,0);
 for(const a of r.rows)near(a.Np,100);
 assert.ok(r.forceResidual<1e-10&&r.momentResidual<1e-10&&r.maxSliceResidual<1e-10);
 assert.throws(()=>solveSpencer(slices.map(a=>({...a,u:-1}))),/Invalid Spencer/);
 assert.equal(solveSpencer(slices.map(a=>({...a,drive:-1}))).ok,false);
});
test('hydrostatic trial drawdown search retains independent moment and thrust-line audit',()=>{
 const r=searchSpencer(trialProject(),{count:32});assert.ok(r.best&&r.refined?.ok&&r.bestThrust);
 assert.equal(r.tested,1650);assert.ok(r.valid>1000&&r.valid<r.tested);
 assert.ok(r.best.forceResidual<1e-10&&r.best.momentResidual<1e-10);
 assert.ok(Math.abs(r.best.thrust.endMomentResidual)<1e-5&&r.best.thrust.maxThrustOutside<=.01);
 assert.ok(r.best.fs>1.6&&r.best.fs<1.8);
 assert.ok(Math.abs(r.refined.fs-r.best.fs)/r.best.fs<.01);
 assert.ok(r.best.bishop.ok&&r.best.bishop.fs>r.best.fs);
});
test('source riprap current and wave formula transcriptions, dimension and missing-input gates',()=>{
 const a={relativeSubmergedDensity:1.5,ucr:3,phiOverPsi:2,KT:1.1,Kh:1.2,Ks:.8,gravity:10};
 const r=currentRock(a);near(r.requiredDiameter,.035*2*1.1*1.2/.8*9/(20*1.5));
 near(currentRock({...a,ucr:6}).requiredDiameter,4*r.requiredDiameter);
 const w=waveRock({relativeSubmergedDensity:1.5,significantWaveHeight:1,phi:2,zetaZ:4,slopeAngleDegrees:60});
 near(w.requiredDiameter,4/3);
 assert.equal(currentRock({...a,Kh:null}).status,'blocked');assert.equal(waveRock().status,'blocked');
 assert.throws(()=>currentRock({...a,Ks:0}),/Invalid source-current/);
 assert.throws(()=>waveRock({relativeSubmergedDensity:1.5,significantWaveHeight:1,phi:2,zetaZ:4,slopeAngleDegrees:90}),/Invalid source-wave/);
});
test('toe residual embedment uses supplied scour level only; no assumed scour',()=>{
 const x={surveyBedElevation:88,designScouredBedElevation:86,toeBottomElevation:85,requiredResidualEmbedment:1.5};
 const r=toeEmbedment(x);near(r.scourDepth,2);near(r.remainingEmbedment,1);near(r.margin,-.5);assert.equal(r.meetsInputGeometry,false);
 assert.equal(toeEmbedment({...x,designScouredBedElevation:null}).status,'blocked');
 assert.throws(()=>toeEmbedment({...x,designScouredBedElevation:89}),/Invalid scour/);
});
test('saturated heave ratio and filter retention arithmetic with explicit criteria',()=>{
 const h={gammaSat:20,gammaW:10,upperHead:10,lowerHead:10.5,verticalLength:1,targetRatio:1.5,saturated:true};
 const r=verticalHeave(h);near(r.upwardGradient,.5);near(r.criticalGradient,1);near(r.ratio,2);
 assert.equal(verticalHeave({...h,lowerHead:9}).ratio,null);assert.equal(verticalHeave({...h,saturated:false}).status,'blocked');
 const g={finerD15:.1,finerD85:.4,coarserD15:1,coarserD85:2,coarserPercentPassing075mm:3};
 near(granularFilter(g).retention,2.5);near(granularFilter(g).permeabilityProxy,10);assert.equal(granularFilter(g).meetsHistoricalRatios,true);
 assert.equal(granularFilter({...g,coarserD15:2}).checks.retention,false);
 assert.equal(granularFilter({...g,coarserPercentPassing075mm:6}).checks.fines,false);
 const t={AOSmm:.2,maxAOSmm:.25,permittivityPerS:1,minPermittivityPerS:.8,punctureN:1000,minPunctureN:900,gradientRatio:2,maxGradientRatio:3,criteriaBasis:'fixture',testBasis:'fixture'};
 assert.equal(geotextile(t).meetsInputCriteria,true);assert.equal(geotextile({...t,gradientRatio:4}).meetsInputCriteria,false);
 assert.equal(geotextile({...t,criteriaBasis:null}).status,'blocked');
});
test('independent exact pressure gradient on translated/skewed tetrahedron, outward sign and active topology',()=>{
 const nodes=[[0,90,0],[2,91,0],[.5,93,.5],[0,90,4]],gammaW=9.81,g=[.25,-.5,.125];
 const p=nodes.map(x=>gammaW*(150+g[0]*x[0]+g[1]*(x[1]-90)+g[2]*x[2]-x[1]));
 headGradient(nodes,p,gammaW).forEach((v,i)=>near(v,g[i],1e-10));
 headGradient(nodes,nodes.map(x=>gammaW*(100-x[1])),gammaW).forEach(v=>near(v,0,1e-12));
 assert.throws(()=>headGradient(nodes.map(x=>[x[0],90,0]),p,gammaW),/Degenerate/);
 const n=[[0,0,0],[1,1,0],[0,1,0],[0,1,1]],pressure=[15,0,0,0],mesh={nodes:n,elements:[[0,1,2,3]],surface:[{kind:'top',nodes:[1,2,3]}],materialIds:['sand'],pressure,active:[0,1,1,1],gammaW:10};
 const a=diagnosePressureMesh(mesh);
 near(a.topFaces[0].upwardGradient,.5);near(a.topFaces[0].outwardHeadGradient,.5);
 assert.equal(a.summary.fullyActiveSaturatedFaces,1);
 const b=diagnosePressureMesh({...mesh,active:[0,0,0,1]});
 assert.equal(b.summary.fullyActiveSaturatedFaces,0);assert.equal(b.summary.maxUpwardGradientAtFullyActiveSaturated,null);
 assert.throws(()=>diagnoseAcceptedBank({status:'complete'}),/complete matching coupled-plastic/);
});
test('beam uniform-load simply supported and cantilever analytical reactions, shear, moment, deflection',()=>{
 const a=solveBeam({nodes:[0,3],EI:1000,distributedLoads:[4],supports:[pin(0),pin(1)]});
 near(a.maxPositiveMoment,4*3**2/8);near(a.maxAbsShear,6);near(a.sampledMaxAbsDeflection,5*4*3**4/(384*1000));
 a.reactions.forEach(x=>near(x.verticalForce,-6));
 const c=solveBeam({nodes:[0,3],EI:1000,distributedLoads:[4],supports:[clamp(0)]});
 near(c.maxNegativeMoment,-18);near(c.maxAbsShear,12);near(c.displacement[2],4*3**4/(8*1000));near(c.reactions[0].moment,-18);
 for(const r of [a,c])assert.ok(Object.values(r.audit).every(v=>v<1e-8));
});
test('continuous beam, interior point force and spring support independent analytical checks',()=>{
 const r=solveBeam({nodes:[0,3,6],EI:1000,distributedLoads:[4,4],supports:[pin(0),pin(1),pin(2)]});
 near(r.maxNegativeMoment,-4.5);near(r.maxPositiveMoment,2.53125);near(r.reactions[1].verticalForce,-15);
 const p=solveBeam({nodes:[0,4],EI:1000,distributedLoads:[0],pointLoads:[{x:1,load:12}],supports:[pin(0),pin(1)]});
 near(p.maxPositiveMoment,9);near(p.maxAbsShear,9);near(p.reactions[1].verticalForce,-3);
 const s=solveBeam({nodes:[0,4],EI:1000,distributedLoads:[0],pointLoads:[{x:2,load:10}],supports:[0,1].map(node=>({node,verticalFixed:false,rotationFixed:false,verticalSpring:100}))});
 near(s.displacement[0],.05);near(s.displacement[2],.05);near(s.sampledMaxAbsDeflection,.05+10*4**3/(48*1000));
 assert.throws(()=>solveBeam({nodes:[0,3],EI:1000,distributedLoads:[4],supports:[pin(0)]}),/singular|mechanism/i);
});
test('BF1 historical nominal section checks preserve blocked design flexure and reduced investigation shear',()=>{
 const r=sectionScreen({b:250,h:500,cover:40,barDiameter:12,barCount:2,stirrupDiameter:6,stirrupLegs:2,spacing:200,fc:210*.0980665,fy:4000*.0980665,fyv:2400*.0980665,Es:200000,phiM:.9,phiV:.75});
 near(r.As,2*Math.PI*12**2/4);near(r.rawPhiMn,34.965780115954324);near(r.usablePhiVn,31.766401826458086);
 assert.equal(r.checks.minimumFlexure,false);assert.equal(r.checks.minimumStirrups,false);assert.equal(r.usablePhiMn,null);
 assert.equal(sectionScreen({b:250,h:500}).status,'blocked');
});
test('pile axial capacity arithmetic requires independent geotechnical resistance and demand',()=>{
 const x={segments:[{length:5,perimeter:1,unitShaftResistance:20},{length:4,perimeter:1,unitShaftResistance:40}],tipArea:.1,unitTipResistance:2000,phiShaft:.65,phiTip:.6,factoredCompressionDemand:150,factoredDowndrag:20,basis:'manufactured input'};
 const r=pileAxialScreen(x);near(r.shaft,260);near(r.tip,200);near(r.resistance,289);near(r.demand,170);near(r.margin,119);
 assert.equal(pileAxialScreen({...x,segments:null}).status,'blocked');
 assert.throws(()=>pileAxialScreen({...x,phiShaft:1.1}),/Invalid pile/);
});

test('combined S6006 gates retain missing real inputs and separate trial BF1 from actual demand',async()=>{
 const {screenSiteInputs}=await import('../../web/soil3d/riverbank-design-review.mjs');
 const r=screenSiteInputs();
 for(const v of [...Object.values(r.hydraulic),...Object.values(r.filter),r.structural.actualSection,r.structural.demand,r.structural.pile])assert.equal(v.status,'blocked');
 assert.equal(r.structural.trialBF1.status,'trial-only');
 near(r.structural.trialBF1.beam.maxPositiveMoment,4.633642125);near(r.structural.trialBF1.beam.maxAbsShear,6.1781895);
 assert.equal(r.structural.trialBF1.section.usablePhiMn,null);
 const model={nodes:[0,3],EI:1000,distributedLoads:[4],supports:[pin(0),pin(1)]};
 const s=screenSiteInputs({beamCases:[{name:'fixture',kind:'factored',basis:'independent uniform load fixture',model}]});
 near(s.structural.demand.envelope.maxPositiveMoment,4.5);assert.equal(s.structural.actualSection.status,'blocked');
 assert.throws(()=>screenSiteInputs({unknown:1}),/Unknown design review/);
});
test('offline report is actual computed evidence, with explicit approval blockers and no fake hydraulic values',async()=>{
 const {buildRiverbankReview}=await import('../../web/soil3d/riverbank-design-review.mjs');
 const {renderRiverbankReview}=await import('../../web/soil3d/riverbank-design-viewer.mjs');
 const r=buildRiverbankReview({sliceCount:16});assert.equal(r.readiness.readyForDesign,false);
 assert.equal(r.stability.certifiedFS,null);assert.equal(r.seepage.certifiedPipingSafety,null);
 assert.ok(r.stability.cases.every(c=>c.best&&c.refined?.ok));assert.equal(r.hydraulic.current.status,'blocked');
 const html=renderRiverbankReview(r);assert.ok(html.startsWith('<!doctype html>')&&html.includes('Spencer')&&html.includes('รอข้อมูล')&&html.includes('ยังไม่ใช่รายการคำนวณรับรองก่อสร้าง')&&!html.includes('<script'));
});
