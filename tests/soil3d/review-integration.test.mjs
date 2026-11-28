import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DOCUMENTS, EVIDENCE, SOURCE_QUESTIONS } from '../../web/soil3d/review-evidence.mjs';
import { REVIEW_DEFAULTS, REVIEW_FIELDS, calculateReview } from '../../web/soil3d/review-calcs.mjs';
import { createReviewProject, resultsMatchReview } from '../../web/soil3d/review-bridge.mjs';
import { searchQuestions } from '../../web/soil3d/review-qa.mjs';
import { reviewJSON, reviewReport } from '../../web/soil3d/review-report.mjs';
import { solveProject } from '../../web/soil3d/fem.mjs';
import { projectHash, RESULT_SCHEMA } from '../../web/soil3d/project.mjs';

const base = calculateReview();
const p = createReviewProject(base.inputs, { mesh: 'coarse' });
const result = { ...solveProject(p), project: p, projectHash: await projectHash(p), schemaVersion: RESULT_SCHEMA, createdAt: '2026-11-28T00:00:00.000Z' };

test('every source citation resolves to an actual document page and packaged image', async () => {
  const ids = new Set(EVIDENCE.map(e => e.id));
  assert.equal(ids.size, EVIDENCE.length);
  const docs = new Map(DOCUMENTS.map(d => [d.id, d]));
  for (const e of EVIDENCE) {
    const d = docs.get(e.documentId);
    assert.ok(d, e.id);
    assert.match(d.sha256, /^[0-9a-f]{64}$/);
    assert.ok(e.pages.every(n => Number.isInteger(n) && n > 0 && n <= d.pages));
    assert.match(e.imageUrl, /^\.\/evidence\/[a-z0-9-]+\.jpg$/);
    const bytes = await readFile(new URL('../../web/soil3d/' + e.imageUrl, import.meta.url));
    assert.equal(bytes.readUInt16BE(0), 0xffd8);
  }
  for (const record of [...base.items, ...REVIEW_FIELDS, ...SOURCE_QUESTIONS]) {
    for (const id of record.sourceIds || []) assert.ok(ids.has(id), `${record.id || record.key}: ${id}`);
  }
  const unknown = EVIDENCE.find(e => e.id === 'calc-soils').values.filter(v => v.status === 'unknown');
  assert.ok(unknown.length >= 5);
  assert.ok(unknown.every(v => v.value === null), 'Printed dashes must remain unknown, not zero.');
});

test('short technical queries, source questions and unknown questions have bounded answers', () => {
  for (const q of ['FS', 'ค่า E', 'Qu/2', 'surcharge', 'datum']) assert.equal(searchQuestions(q).kind, 'matched', q);
  const fs = searchQuestions('FS');
  assert.ok(fs.matches.some(a => a.answer.includes('3.378') && a.answer.includes('ไม่ได้')));
  assert.equal(searchQuestions('คำนวณภาษีบริษัท').kind, 'unresolved');
  assert.deepEqual(searchQuestions('คำนวณภาษีบริษัท').matches, []);
  assert.equal(searchQuestions('').kind, 'empty');
  assert.ok(searchQuestions('ปลอดภัยไหม').matches[0].answer.includes('ไม่ยืนยัน'));
});

test('what-if numbers are not silently treated as changed inputs, but page numbers are searchable', () => {
  for (const q of ['ถ้าน้ำลดเหลือ 90 เมตรแรงเท่าไร', 'กำหนด surcharge เป็น 2 ตัน', 'if water level is 95 m']) {
    assert.equal(searchQuestions(q).kind, 'unresolved', q);
  }
  const source = searchQuestions('ถ้าในเอกสารหน้า 16 มีระดับน้ำไม่ตรงกับแบบล่ะ');
  assert.equal(source.kind, 'matched');
  assert.ok(source.matches.some(a => a.id === 'section-mismatch'));
  assert.equal(base.inputs.riverLevel, 97.3);
});

test('answers recompute from edited inputs rather than trusting stale arithmetic records', () => {
  const stale = { ...base, inputs: { ...base.inputs, surchargeTonne: 2 } };
  const answer = searchQuestions('surcharge', { review: stale }).matches.find(a => a.id === 'live-load').answer;
  assert.match(answer, /19\.6133 kPa/);
  assert.match(answer, /941\.4384 kN/);
  assert.doesNotMatch(answer, /470\.7192 kN/);
});

test('report refreshes saved answers by both current question and selected answer ID', () => {
  const old = searchQuestions('surcharge');
  for (const question of ['surcharge', '']) {
    const json = JSON.parse(reviewJSON({ review: calculateReview({ surchargeTonne: 2 }), question, answers: old.matches }));
    assert.equal(json.review.inputs.surchargeTonne, 2);
    const answer = json.answers.find(a => a.id === 'live-load').answer;
    assert.match(answer, /19\.6133 kPa/);
    assert.match(answer, /941\.4384 kN/);
    assert.doesNotMatch(answer, /470\.7192 kN/);
  }
});

test('bridge uses the original load intensity but keeps finite 3D footprint and soil illustrative', () => {
  assert.equal(p.loads.surcharge, 9.80665);
  assert.equal(p.loads.surchargeWidth * p.loads.surchargeLength, 48);
  assert.equal(p.basis.soil, 'illustrative');
  assert.equal(p.water.referenceRiver, 97.3);
  assert.deepEqual(p.scenarios.map(s => [s.riverLevel, s.groundwaterLevel]), [[97.3,97.3],[99.1,99.1],[87.4,87.4],[87.4,99.1]]);
  assert.equal(p.scenarios[0].label, 'ค่าที่กำลังตรวจ');
  assert.throws(() => createReviewProject({ ...REVIEW_DEFAULTS, loadWidth: 20 }), /พื้นที่โหลด/);
  assert.throws(() => createReviewProject({ ...REVIEW_DEFAULTS, riverLevel: null }), /ไม่ครบ|ไม่ใช่/);
});

test('completed real FEM output matches current review and rejects stale or incomplete runs', () => {
  assert.equal(resultsMatchReview(base, result), true);
  assert.equal(resultsMatchReview(calculateReview({ surchargeTonne: 2 }), result), false);
  assert.equal(resultsMatchReview(base, { ...result, reference: null }), false);
  assert.equal(resultsMatchReview(base, { ...result, projectHash: null }), false);
  assert.equal(resultsMatchReview(base, { ...result, cases: result.cases.slice(0, 3) }), false);
  const changedCase = structuredClone(result);
  changedCase.cases[0].groundwaterLevel = 99.1;
  assert.equal(resultsMatchReview(base, changedCase), false);
});

test('converged flag alone cannot bypass residual or reference checks', () => {
  for (const residual of [1, -1, NaN, Infinity]) {
    const corrupted = structuredClone(result);
    corrupted.cases[0].solver.relativeResidual = residual;
    assert.equal(resultsMatchReview(base, corrupted), false);
  }
  const corruptedReference = structuredClone(result);
  corruptedReference.reference.solver.relativeResidual = 1e-3;
  assert.equal(resultsMatchReview(base, corruptedReference), false);
  assert.throws(() => reviewReport({ review: base, results: corruptedReference }), /ไม่ตรง|ลู่เข้า/);
});

test('live 3D answers expose current output only and retain physical interpretation', () => {
  const answer = searchQuestions('ผล 3D', { review: base, results: result }).matches.find(a => a.id === 'live-fem').answer;
  assert.match(answer, /max \|Δu\|/);
  assert.ok(answer.includes(result.projectHash));
  assert.match(answer, /ไม่ใช่ global FS/);
  const stale = searchQuestions('ผล 3D', { review: calculateReview({ rockThickness: 1 }), results: result }).matches.find(a => a.id === 'live-fem').answer;
  assert.match(stale, /ยังไม่มีผล 3D/);
  assert.doesNotMatch(stale, /max \|Δu\| =/);
});

test('exports preserve exact inputs/results, escaped text and source fingerprint without a safety verdict', () => {
  const json = JSON.parse(reviewJSON({ review: base, results: result, question: 'FS' }));
  assert.equal(json.schemaVersion, 's6006-review/1');
  assert.deepEqual(json.results.project, p);
  assert.equal(json.results.cases[0].summary.maxDisplacementMm, result.cases[0].summary.maxDisplacementMm);
  assert.equal(json.documents[0].sha256, DOCUMENTS[0].sha256);
  const html = reviewReport({ review: calculateReview({ crestElevation: 110 }), question: '<img src=x onerror="bad"> FS' });
  assert.ok(html.includes('&lt;img src=x onerror=&quot;bad&quot;&gt; FS'));
  assert.ok(!html.includes('<img src=x'));
  assert.match(html, /แก้ไขจากค่าเริ่มต้น 101/);
  assert.match(html, /ยังไม่ได้สร้าง critical slip surface/);
  assert.throws(() => reviewJSON({ review: calculateReview({ riverLevel: '' }) }), /ไม่ถูกต้อง/);
  assert.throws(() => reviewJSON({ review: calculateReview({ surchargeTonne: 2 }), results: result }), /ไม่ตรง/);
});
