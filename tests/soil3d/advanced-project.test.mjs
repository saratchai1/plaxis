import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAdvancedProject, validateAdvancedProject, normalizeAdvancedProject, advancedProjectKey, advancedProjectHash, sha256Text, advancedResultsMatch, ADVANCED_RESULT_SCHEMA } from '../../web/soil3d/advanced-project.mjs';
import { MATERIAL_FIELDS, getMaterialFieldProvenance, materialFieldUsage } from '../../web/soil3d/material-library.mjs';
import { solveAdvancedProject } from '../../web/soil3d/advanced-fem.mjs';
import { runVerificationBenchmarks } from '../../web/soil3d/advanced-validation.mjs';

test('quadratic default has executable layers, full parameter sets and preserved source unknowns',()=>{
  const p=createAdvancedProject();assert.deepEqual(validateAdvancedProject(p),[]);assert.equal(p.analysis.elementType,'tet10');
  assert.equal(p.materials.length,6);assert.equal(p.layers.length,4);assert.equal(p.phases.filter(s=>s.enabled).length,6);
  const clay=p.materials.find(m=>m.id==='cl-medium'),sand=p.materials.find(m=>m.id==='sand-fill');
  assert.equal(clay.sourceValues.c,30);assert.equal(clay.sourceValues.phi,null);assert.equal(clay.c,0);assert.equal(clay.strengthBasis,'undrained');assert.equal(sand.sourceValues.c,null);
  for(const m of p.materials)for(const f of MATERIAL_FIELDS)assert.ok(Number.isFinite(m[f.key]));
  assert.equal(materialFieldUsage(clay,'c'),'stored');assert.equal(materialFieldUsage(clay,'su'),'screening');assert.equal(materialFieldUsage(clay,'ky'),'stored');
});

test('strict advanced input rejects coercion and malformed types without throwing',()=>{
  for(const bad of [null,'',true,NaN,Infinity,{},[],Symbol('x'),1n]){
    for(const [group,key]of [['geometry','crestElevation'],['loads','surcharge'],['water','referenceRiver']]){
      const p=createAdvancedProject();p[group][key]=bad;assert.ok(validateAdvancedProject(p).length);assert.throws(()=>normalizeAdvancedProject(p));
    }
    for(const f of MATERIAL_FIELDS){const p=createAdvancedProject();p.materials[0][f.key]=bad;assert.ok(validateAdvancedProject(p).length);}
    const p=createAdvancedProject();p.layers[0].bottomElevation=bad;assert.ok(validateAdvancedProject(p).length);
  }
});

test('layers enforce material identity, descending boundaries and complete base coverage',()=>{
  const variants=[p=>p.layers[1].bottomElevation=100,p=>p.layers.at(-1).bottomElevation=79,p=>p.layers[0].materialId='missing',p=>p.layers[1].id=p.layers[0].id];
  for(const change of variants){const p=createAdvancedProject();change(p);assert.ok(validateAdvancedProject(p).length);}
});

test('phase references reject cycles, future parents, disabled parents and empty runs',()=>{
  const variants=[p=>p.phases[0].parentId='drawdown',p=>p.phases[2].parentId='service',p=>p.phases[0].enabled=false,p=>p.phases.forEach(s=>s.enabled=false),p=>p.phases[3].surchargeFactor=-1,p=>p.phases[3].rockFactor=NaN];
  for(const change of variants){const p=createAdvancedProject();change(p);assert.ok(validateAdvancedProject(p).length);}
  const p=createAdvancedProject();p.phases.at(-1).enabled=false;assert.deepEqual(validateAdvancedProject(p),[]);
});

test('normalization reconstructs field evidence and cannot import fabricated document claims',()=>{
  const p=createAdvancedProject(),original=structuredClone(p.materials[0].sourceValues);
  p.materials[0].E=25000;p.materials[0].provenance.E={kind:'document',source:'https://fake.example/',note:'certified'};
  p.materials[0].sourceValues.c=999;p.materials[0].constitutiveModel='Hardening Soil';
  const n=normalizeAdvancedProject(p);assert.deepEqual(n.materials[0].sourceValues,original);assert.equal(n.materials[0].provenance.E.kind,'user');assert.equal(n.materials[0].constitutiveModel,'linear-elastic');
  assert.equal(p.materials[0].sourceValues.c,999,'input remains untouched');
  const custom=structuredClone(p.materials[0]);custom.id='custom-material';p.materials.push(custom);
  assert.equal(normalizeAdvancedProject(p).materials.at(-1).sourceValues,null);
  const m=createAdvancedProject().materials.find(m=>m.id==='sand-fill');m.phi=20;assert.equal(getMaterialFieldProvenance(m,'K0').kind,'user');
});

test('canonical snapshots are stable and SHA256 matches independent native crypto',async()=>{
  const p=createAdvancedProject(),n=normalizeAdvancedProject(p);assert.equal(advancedProjectKey(p),advancedProjectKey(n));
  for(const input of ['', 'abc','พารามิเตอร์ดิน 🌊','x'.repeat(10000),advancedProjectKey(p)])assert.equal(sha256Text(input),createHash('sha256').update(input).digest('hex'));
  const hash=await advancedProjectHash(p);p.materials[0].ky*=2;assert.notEqual(await advancedProjectHash(p),hash,'even inventory edits are part of traceable input');
});

test('result gate binds true mesh, project, reference and every enabled phase',async()=>{
  const p=createAdvancedProject();p.analysis.elementType='tet4';p.analysis.mesh='coarse';
  const r={...solveAdvancedProject(p),project:normalizeAdvancedProject(p),projectHash:await advancedProjectHash(p),schemaVersion:ADVANCED_RESULT_SCHEMA};
  assert.equal(advancedResultsMatch(p,r),true);
  const variants=[x=>x.projectHash='a'.repeat(64),x=>x.project.materials[0].E++,x=>x.reference.solver.relativeResidual=1,x=>x.reference.solver.converged=false,x=>x.cases[1].surchargeFactor=99,x=>x.cases[1].parentId='drawdown',x=>x.cases.pop(),x=>x.mesh.elementType='tet10',
    x=>delete x.cases[0].displacements,x=>x.cases[1].magnitude=[],x=>x.reference.rockFactor=1,x=>x.reference.surchargeFactor=1,
    x=>x.cases[2].effectiveStress[0][1]=NaN,x=>x.cases[3].totalStress[0][2]+=1,x=>x.cases[4].summary.maxDisplacementMm+=1,
    x=>x.cases[5].scalarRanges.displacementMm.max+=1,x=>x.cases[0].nodalPorePressure.pop(),x=>x.reference.displacements[0][0]=Infinity,
    x=>x.mesh.elements[0][1]=x.mesh.elements[0][0],x=>x.mesh.elements[0][0]=x.mesh.nodes.length,x=>x.mesh.nodes[0][1]='88',
    x=>x.mesh.elementMaterialIds[0]='unknown',x=>x.cases[3].strengthUtilization[0]=-1];
  for(const change of variants){const altered=structuredClone(r);change(altered);assert.equal(advancedResultsMatch(p,altered),false);}
  p.loads.surcharge+=1;assert.equal(advancedResultsMatch(p,r),false);
});

test('quadratic output requires four finite integration-point fields and complete surface nodes',async()=>{
  const p=createAdvancedProject();p.analysis.mesh='coarse';p.phases=p.phases.slice(0,1);
  const r={...solveAdvancedProject(p),project:normalizeAdvancedProject(p),projectHash:await advancedProjectHash(p),schemaVersion:ADVANCED_RESULT_SCHEMA};
  assert.equal(advancedResultsMatch(p,r),true);
  const variants=[x=>delete x.reference.integrationPointStress,x=>x.cases[0].integrationPointStrain[0].pop(),x=>x.cases[0].integrationPointCoordinates[0][0][2]=NaN,x=>x.cases[0].integrationPointPorePressure[0][0]=-1,x=>x.mesh.surface[0].quadraticNodes.pop()];
  for(const change of variants){const altered=structuredClone(r);change(altered);assert.equal(advancedResultsMatch(p,altered),false);}
});

test('live quadratic benchmark panel recomputes analytical cases without claiming PLAXIS validation',()=>{
  const report=runVerificationBenchmarks();assert.equal(report.checks.length,5);assert.equal(report.passed,true);assert.equal(report.plaxisValidated,false);
  assert.ok(report.checks.every(c=>c.error<=c.tolerance));
});
