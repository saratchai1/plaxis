import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdvancedProject, normalizeAdvancedProject, advancedProjectKey, sha256Text, ADVANCED_RESULT_SCHEMA } from '../../web/soil3d/advanced-project.mjs';
import { solveAdvancedProject } from '../../web/soil3d/advanced-fem.mjs';
import { buildAdvancedReport, advancedResultsCsv } from '../../web/soil3d/advanced-report.mjs';

const base = createAdvancedProject();
base.analysis.mesh = 'coarse';
base.analysis.elementType = 'tet4';
const project = normalizeAdvancedProject(base);
const solved = solveAdvancedProject(project);
const result = { ...solved, project, projectHash: sha256Text(advancedProjectKey(project)), schemaVersion: ADVANCED_RESULT_SCHEMA, createdAt: '2026-11-28T05:00:00.000Z' };

function metadataVariant(name, label) {
  const p = structuredClone(project); p.name = name; p.phases[0].label = label;
  const r = structuredClone(result); r.project = p; r.projectHash = sha256Text(advancedProjectKey(p)); r.cases[0].label = label;
  return { project: p, result: r };
}

function parseCSV(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = text.startsWith('\uFEFF') ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === ',') { row.push(cell); cell = ''; }
    else if (!quoted && c === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  return rows;
}

test('advanced report has captured layers, all material parameters, sources and precise numerical scope', () => {
  const html = buildAdvancedReport({ project, result });
  assert.match(html, /Tet4 · linear · 4 nodes/);
  assert.ok(html.includes(result.projectHash));
  assert.ok(html.includes('3.378 / 2.588 / 2.164'));
  assert.match(html, /ยังไม่ได้คำนวณยืนยันซ้ำ/);
  assert.match(html, /ไม่ใช่ undrained FEM/);
  assert.match(html, /ไม่มี plasticity, Hardening Soil, consolidation หรือ global FS/);
  for (const layer of project.layers) assert.ok(html.includes(layer.name));
  for (const mat of project.materials) assert.ok(html.includes(mat.name));
  for (const key of ['Conductivity kx', 'Conductivity ky', 'Conductivity kz', 'Dilatancy ψ', 'K₀', 'τmax/su']) assert.ok(html.includes(key), key);
  assert.ok(html.includes('5fe3eaf702d24d090fc51a502d19378b2c60584dde1e0e13669590340a1462f3'));
  assert.ok(html.includes('e2a2c992ffd965c9d15ac5cd553191202c5b2fc855b14f6ab33577e9271b3c8e'));
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet/);
});

test('input-only report never presents stored results as current and preserves full input register', () => {
  const html = buildAdvancedReport({ project, result: null });
  assert.match(html, /INPUT REGISTER/);
  assert.match(html, /ยังไม่มีผล FEM ที่คำนวณตรงกับพารามิเตอร์ชุดนี้/);
  assert.match(html, /ระดับรอยต่อ/);
  assert.throws(() => advancedResultsCsv({ project }), /ยังไม่มีผล FEM/);
});

test('report and CSV reject material changes, hash tampering and unconverged reference or cases', () => {
  const stale = structuredClone(project); stale.materials[0].E += 100;
  for (const exporter of [buildAdvancedReport, advancedResultsCsv]) {
    assert.throws(() => exporter({ project: stale, result }), /ไม่ตรง|ลู่เข้า/);
    const hash = structuredClone(result); hash.projectHash = 'a'.repeat(64);
    assert.throws(() => exporter({ project, result: hash }), /ไม่ตรง|ลู่เข้า/);
    for (const location of ['reference', 'case']) {
      const bad = structuredClone(result), target = location === 'reference' ? bad.reference : bad.cases[1];
      target.solver.relativeResidual = project.analysis.tolerance * 10;
      assert.throws(() => exporter({ project, result: bad }), /ไม่ตรง|ลู่เข้า/);
    }
  }
});

test('nonfinite or incomplete numerical summaries cannot be printed as successful results', () => {
  for (const value of [NaN, Infinity, -1, null]) {
    const corrupt = structuredClone(result); corrupt.cases[0].summary.maxDisplacementMm = value;
    assert.throws(() => buildAdvancedReport({ project, result: corrupt }), /การเคลื่อนตัว|ไม่ตรง|ลู่เข้า/);
  }
  const incomplete = structuredClone(result); incomplete.mesh = null;
  assert.throws(() => buildAdvancedReport({ project, result: incomplete }), /เมช|ไม่ตรง|ลู่เข้า/);
});

test('report escapes project/material/phase text and rejects executable or external screenshots', () => {
  const data = metadataVariant('<img src=x onerror="bad">', '<script>alert(1)</script>');
  data.project.materials[0].name = 'Clay <svg onload="bad">';
  data.result.project = data.project; data.result.projectHash = sha256Text(advancedProjectKey(data.project));
  const html = buildAdvancedReport(data);
  assert.ok(html.includes('&lt;img src=x onerror=&quot;bad&quot;&gt;'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('Clay &lt;svg onload=&quot;bad&quot;&gt;'));
  assert.doesNotMatch(html, /<img src=x|<script>alert|<svg onload/);
  for (const screenshot of ['https://example.com/image.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=']) assert.throws(() => buildAdvancedReport({ project, screenshot }), /PNG\/JPEG/);
});

test('imported provenance and source-table claims cannot masquerade as verified material evidence', () => {
  const malicious = structuredClone(project);
  malicious.materials[0].E = 54321;
  malicious.materials[0].provenance.E = { kind: 'document', note: 'FORGED E CERTIFICATE', source: 'https://bad.example' };
  malicious.materials[0].sourceValues.c = 999;
  malicious.materials[0].sourceValues.phi = 45;
  const html = buildAdvancedReport({ project: malicious });
  assert.doesNotMatch(html, /FORGED E CERTIFICATE|bad\.example/);
  assert.ok(html.includes('54,321'));
  assert.match(html, /ค่าที่ผู้ใช้กำหนด\/แก้ไข/);
  assert.ok(html.includes('c = <b>30</b> kPa, φ = <b>— (ไม่ทราบ)</b>'));
});

test('CSV rows stay rectangular with precise numbers, comma/newline quoting and formula-safe text', () => {
  const data = metadataVariant('CSV project', '=HYPERLINK("x","y"),\nphase');
  const rows = parseCSV(advancedResultsCsv(data));
  assert.equal(rows.length, result.cases.length + 1);
  assert.ok(rows.every(row => row.length === rows[0].length));
  const columns = rows[0];
  assert.equal(rows[1][columns.indexOf('phase_label')], '\'=HYPERLINK("x","y"),\nphase');
  assert.equal(Number(rows[2][columns.indexOf('max_delta_u_reference_mm')]), result.cases[1].summary.maxDisplacementMm);
  assert.equal(rows[2][columns.indexOf('project_sha256')], data.result.projectHash);
  assert.equal(rows[2][columns.indexOf('element_type')], 'tet4');
  for (const label of [' +SUM(1,1)', '-1+2', '@SUM(1,1)', '\t=SUM(1,1)']) {
    const rows = parseCSV(advancedResultsCsv(metadataVariant('CSV', label)));
    assert.ok(rows[1][1].startsWith("'"), label);
  }
});
