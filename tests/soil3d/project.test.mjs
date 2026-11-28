import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultProject, validateProject, normalizeProject, projectHash, projectWarnings } from '../../web/soil3d/project.mjs';
import { buildReportHtml, resultsCsv } from '../../web/soil3d/report.mjs';

test('project round trip preserves exact inputs without silently filling missing soil values', () => {
  const p = createDefaultProject();
  assert.deepEqual(validateProject(p), []);
  const restored = normalizeProject(JSON.stringify(p));
  assert.deepEqual(restored, p);
  delete restored.material.E;
  assert.throws(() => normalizeProject(restored), /material.E/);
  assert.equal(p.material.E, 20000);
});

test('invalid units, singular material and out-of-domain surcharge cannot reach the solver', () => {
  for (const [group, key, value] of [['material','E','20000'],['material','nu',0.499],['material','gammaSat',15],['geometry','crestElevation',87],['loads','surchargeWidth',100],['loads','surchargeLength',100],['water','gammaW',Infinity]]) {
    const p = createDefaultProject(); p[group][key] = value;
    assert.ok(validateProject(p).length, `${group}.${key}=${value}`);
  }
});

test('import rejects missing case data, duplicate ids and unsupported schema', () => {
  const p = createDefaultProject();
  p.scenarios[0].groundwaterLevel = null;
  assert.throws(() => normalizeProject(p), /groundwaterLevel/);
  const p2 = createDefaultProject(); p2.scenarios[1].id = p2.scenarios[0].id;
  assert.throws(() => normalizeProject(p2), /ซ้ำ/);
  const p3 = createDefaultProject(); p3.schemaVersion = 'riverbank3d/99';
  assert.throws(() => normalizeProject(p3), /รูปแบบข้อมูล/);
});

test('user-specified material requires provenance and never implies certified material', () => {
  const p = createDefaultProject(); p.basis.soil = 'user-specified';
  assert.throws(() => normalizeProject(p), /เอกสาร/);
  p.basis.soilReference = 'Engineer parameter selection, revision 2';
  assert.deepEqual(validateProject(p), []);
  assert.ok(projectWarnings(p).some(s => s.includes('ยังไม่ได้ตรวจรับรอง')));
});

test('SHA-256 binds geometry, materials, groundwater, load, case identity and solver settings', async () => {
  const p = createDefaultProject(); const initial = await projectHash(p);
  assert.match(initial, /^[a-f0-9]{64}$/);
  assert.equal(await projectHash(normalizeProject(JSON.stringify(p))), initial);
  for (const mutate of [x => x.geometry.segmentLength++, x => x.material.E++, x => x.scenarios[0].groundwaterLevel++, x => x.loads.surcharge++, x => x.scenarios[0].label += 'x', x => x.analysis.mesh = 'fine']) {
    const changed = createDefaultProject(); mutate(changed);
    assert.notEqual(await projectHash(changed), initial);
  }
});

function resultFixture() {
  const project = createDefaultProject();
  return { project, projectHash: 'a'.repeat(64), engineVersion: '0.2.0', createdAt: '2026-11-28T10:00:00Z',
    mesh: { nodes: [[0,0,0],[1,0,0],[0,1,0],[0,0,1]], elements: [[0,1,2,3]] },
    cases: [{ id: 'survey', label: '=CMD()', riverLevel: 97.3, groundwaterLevel: 97.3,
      displacements: [[0,0,0],[0,0,0],[0,-0.001,0],[0,0,0]], magnitude: [0,0,0.001,0],
      effectiveStress: [[-1,-2,-3,0,0,0]], utilization: [null], summary: { maxDisplacementMm: 1, maxUtilization: null, yieldedElements: 0, tensionElements: 1 },
      solver: { converged: true, iterations: 30, relativeResidual: 1e-9, reactionBalance: 2e-10 },
    }], assumptions: [],
  };
}

test('report uses captured inputs, escapes user text and does not convert unavailable utilization to zero', () => {
  const r = resultFixture(); r.project.name = '<script>bad()</script>';
  const html = buildReportHtml(r, { imageDataUrl: 'javascript:bad()' });
  assert.ok(html.includes('&lt;script&gt;bad()&lt;/script&gt;'));
  assert.ok(!html.includes('<script>bad()'));
  assert.ok(!html.includes('src="javascript:'));
  assert.ok(html.includes('ไม่ใช่ค่า FS ทั้งลาด'));
  assert.ok(html.includes('20,000'));
  assert.ok(html.includes('<td>—</td>'));
  r.cases[0].solver.converged = false;
  assert.throws(() => buildReportHtml(r), /ลู่เข้า/);
});

test('CSV exports full-precision signed numbers, leaves unavailable values blank and protects text cells', () => {
  const r = resultFixture(); r.cases[0].displacements[2][1] = -0.001234567890123;
  const csv = resultsCsv(r);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=CMD()"'));
  assert.ok(csv.includes('"-0.001234567890123"'));
  assert.ok(!csv.includes('"\'-0.001234567890123"'));
  assert.ok(csv.includes('"mc_utilization","","ratio"'));
  assert.ok(csv.includes('absolute equilibrium; tension positive'));
});
