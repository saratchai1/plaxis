import test from 'node:test';
import assert from 'node:assert/strict';
import {HS_LAB_TRIAL,normalizeHSLabMaterial,hsLabModuli,triaxialParameters,createTriaxialPath,createOedometerPath,integratedComplianceFactor,buildHSLabStudy} from '../../web/soil3d/hs-lab.mjs';
import {renderHSLabHtml} from '../../web/soil3d/hs-lab-viewer.mjs';
const near=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b+' tol '+t);
const m=HS_LAB_TRIAL;
test('stress-dependent moduli match reference, power scaling and constant m=0',()=>{
 const a={...m,c:0,phi:30,m:.5};near(hsLabModuli(a,100).E50,20000);near(hsLabModuli(a,400).E50,40000);
 near(hsLabModuli(a,25).Eur,30000);near(hsLabModuli({...a,m:0},400).Eoed,20000);
 assert.throws(()=>hsLabModuli(a,0),/Zero effective stiffness/);
 assert.throws(()=>normalizeHSLabMaterial({...m,Eurref:10000}),/Unloading stiffness/);
});
test('published Bentley triaxial compression strength and exact E50 secant, tangent and inverse',()=>{
 const path=createTriaxialPath(m,100),p=path.parameters;
 near(p.failureAxialStress,372.85,.02); // published 3D failure stress (not a new native comparison)
 const half=path.step(path.initial,p.qf/2);near((p.qf/2)/half.axialStrain,m.E50ref,1e-8);
 const failure=path.step(half,p.qf);assert.equal(failure.atStrength,true);
 const eps=1e-7,back=path.strainStep(path.initial,half.axialStrain);
 near(back.q,half.q,1e-9);
 near((path.step(half,half.q+eps).axialStrain-half.axialStrain)/eps,1/half.loadingTangent,1e-8);
 assert.throws(()=>path.step(failure,p.qf+1),/outside compression strength/);
});
test('triaxial unload/reload memory, inverse and nonnegative scalar irreversible work bounds',()=>{
 const p=createTriaxialPath(m,100),a=p.step(p.initial,.6*p.parameters.qf),b=p.step(a,.2*p.parameters.qf),c=p.step(b,a.q),d=p.step(c,.8*p.parameters.qf);
 near((a.q-b.q)/(a.axialStrain-b.axialStrain),p.parameters.Eur,1e-7);
 near(b.irreversibleStrain,a.irreversibleStrain);near(c.axialStrain,a.axialStrain);
 assert.equal(b.branch,'unload');assert.equal(c.branch,'reload');assert.ok(d.irreversibleStrain>a.irreversibleStrain);
 near(p.strainStep(a,b.axialStrain).q,b.q,1e-9);
 near(p.strainStep(b,c.axialStrain).q,c.q,1e-9);
 assert.ok(d.workLower>=a.workLower&&d.workUpper>=d.workLower);
 assert.equal(b.workLower,a.workLower);assert.equal(c.workUpper,a.workUpper);
 assert.throws(()=>p.step({...a,irreversibleStrain:0},a.q),/reconstruction/);
 assert.throws(()=>createTriaxialPath(m,50).step(a,10),/mismatched/);
});
test('oedometer closed form m=1 logarithm, m=.5 square root and phi=0 constant',()=>{
 const a={...m,c:0,phi:30,m:1};near(integratedComplianceFactor(a,100,400),100*Math.log(4),1e-9);
 near(integratedComplianceFactor({...a,m:.5},100,400),200,1e-9);
 near(integratedComplianceFactor(a,400,100),-100*Math.log(4),1e-9);
 near(integratedComplianceFactor({...m,phi:0},100,400),300);
 const p=createOedometerPath(a,100,1),b=p.step(p.initial,400);
 near(b.verticalStrain,100*Math.log(4)/m.Eoedref);
 near(b.loadingTangent,4*m.Eoedref,1e-7);
});
test('OC oedometer crosses preconsolidation without artificial plastic strain below Pc',()=>{
 const a={...m,c:0,phi:30,m:1},p=createOedometerPath(a,100,2),b=p.step(p.initial,150),c=p.step(b,200),d=p.step(c,400),e=p.step(d,100),f=p.step(e,400);
 near(b.irreversibleStrain,0);near(c.irreversibleStrain,0);near(b.OCR,200/150);
 near(d.verticalStrain,100*Math.log(2)/p.material.Murref+100*Math.log(2)/a.Eoedref);
 near(d.preconsolidation,400);near(e.OCR,4);near(f.verticalStrain,d.verticalStrain);
 assert.ok(d.irreversibleStrain>0);near(e.irreversibleStrain,d.irreversibleStrain);near(f.workUpper,d.workUpper);
 assert.throws(()=>p.step(e,0),/remain positive/);
 assert.throws(()=>p.step({...e,preconsolidation:90},100),/history/);
});
test('stress path splitting is invariant at common states and irreversible work bounds bracket refined bounds',()=>{
 const p=createTriaxialPath(m,100),q=.8*p.parameters.qf,one=p.step(p.initial,q);let many=p.initial;
 for(let i=1;i<=40;i++)many=p.step(many,i===40?q:q*i/40);
 near(one.axialStrain,many.axialStrain);near(one.irreversibleStrain,many.irreversibleStrain);
 assert.ok(one.workLower<=many.workLower&&many.workUpper<=one.workUpper);
 const o=createOedometerPath(m,100,2),a=o.step(o.initial,400);let b=o.initial;
 for(let i=1;i<=40;i++)b=o.step(b,100+300*i/40);
 near(a.verticalStrain,b.verticalStrain);near(a.irreversibleStrain,b.irreversibleStrain);
 assert.ok(a.workLower<=b.workLower+1e-12&&b.workUpper<=a.workUpper+1e-12);
 const f=buildHSLabStudy(m,{substeps:5}),g=buildHSLabStudy(m,{substeps:50});
 for(let i=0;i<3;i++){
  near(f.triaxial[i].rows.at(-1).axialStrain,g.triaxial[i].rows.at(-1).axialStrain);
  near(f.oedometer[i].rows.at(-1).verticalStrain,g.oedometer[i].rows.at(-1).verticalStrain);
 }
});

test('offline report embeds computed curves and labels its restricted research scope',()=>{
 const study=buildHSLabStudy(),html=renderHSLabHtml(study);
 assert.ok(html.startsWith('<!doctype html>'));assert.equal((html.match(/<polyline /g)||[]).length,6);
 assert.ok(html.includes('372.859'));assert.ok(html.includes('Not a full 3D Hardening Soil'));
 assert.ok(html.includes('Public Bentley 3D benchmark'));assert.ok(!html.includes('<script'));
 const altered=renderHSLabHtml(buildHSLabStudy({...m,c:2}));
 assert.ok(altered.includes('Current strength inputs differ'));
});
