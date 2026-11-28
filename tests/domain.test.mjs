import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeDefaultManifest, validateManifest, canonicalStringify, manifestHash, validateResultBundle, summarizeResult, resultsToCsv, embedRunner, makeSweep } from '../web/domain.mjs';

async function fixture(manifest = makeDefaultManifest()) {
  return {
    schema_version: '1.0', source: 'illustrative', project_id: manifest.project.id,
    plan_sha256: await manifestHash(manifest), generated_at: '2026-11-28T00:00:00Z',
    template_sha256: 'a'.repeat(64), runner_version: '0.1.0',
    cases: manifest.cases.map(c => ({ case_id: c.id, status: 'completed', settlement_mm: 12.5, lateral_mm: 3.2, srf_candidate: 1.7, review_required: true, message: 'Test fixture only; review required.' })),
  };
}

test('default study contains three distinct explicit cases and valid units', () => {
  const p = makeDefaultManifest();
  assert.deepEqual(validateManifest(p).errors, []);
  assert.equal(p.cases.length, 3);
  p.cases[0].phi = 20;
  assert.equal(makeDefaultManifest().cases[0].phi, 30);
});

test('strict material input refuses nonfinite, empty, boolean and invalid ranges', () => {
  for (const [key, value] of [['E_ref', 0], ['E_ref', '15000'], ['phi', 50], ['phi', -1], ['c_ref', -1], ['nu', 0.49], ['gamma_sat', 17], ['E_ref', Infinity], ['E_ref', NaN], ['E_ref', null], ['E_ref', true], ['nu', 0.1234567]]) {
    const p = makeDefaultManifest(); p.cases[0][key] = value;
    assert.ok(validateManifest(p).errors.some(e => e.path === `cases[0].${key}`), `${key}: ${value}`);
  }
});

test('manifest rejects unsupported mechanics, units, duplicate IDs and path traversal', () => {
  for (const mutate of [p => p.model.drainage = 'Undrained A', p => p.model.dimension = '3D', p => p.units.length = 'ft', p => p.template.safety_phase = p.template.service_phase, p => p.cases[1].id = p.cases[0].id, p => p.cases[1].id = p.cases[0].id.toLowerCase(), p => p.cases[0].id = 'CON', p => p.cases[0].id = '../model', p => p.extra = true, p => p.project = null]) {
    const p = makeDefaultManifest(); mutate(p); assert.ok(validateManifest(p).errors.length);
  }
  for (const value of [null, [], 7, 'text']) assert.ok(validateManifest(value).errors.length);
  const invalidText = makeDefaultManifest(); invalidText.project.name = '\ud800';
  assert.ok(validateManifest(invalidText).errors.some(e => e.path === 'project.name'));
});

test('canonical JSON preserves UTF-8, orders keys and expands small decimals', async () => {
  assert.equal(canonicalStringify({ z: 1e-6, a: 30.0, n: -0, text: 'ดิน' }), '{"a":30,"n":0,"text":"ดิน","z":0.000001}');
  assert.equal(await manifestHash({ a: 1, b: 2 }), await manifestHash({ b: 2, a: 1 }));
  assert.throws(() => canonicalStringify(NaN));
  assert.throws(() => canonicalStringify({ value: undefined }));
});

test('browser and Python fingerprints agree for tiny decimals, large fractions and Thai text', async () => {
  for (const value of [0.000001, 15000, 99999999999.12346, 123456.654321]) {
    const p = makeDefaultManifest(); p.cases[0].E_ref = value;
    assert.deepEqual(validateManifest(p).errors, []);
    const command = 'import json,sys; from runner.geoflow_runner import manifest_hash; print(manifest_hash(json.load(sys.stdin)))';
    const result = spawnSync('python', ['-c', command], { input: JSON.stringify(p), encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), await manifestHash(p));
  }
});

test('result input fingerprint detects a one-parameter or criteria edit', async () => {
  const p = makeDefaultManifest(), b = await fixture(p);
  assert.deepEqual((await validateResultBundle(b, p)).errors, []);
  p.cases[0].phi = 29;
  assert.ok((await validateResultBundle(b, p)).errors.some(e => e.path === 'plan_sha256'));
  const p2 = makeDefaultManifest(); p2.criteria.srf_target = 1.6;
  assert.ok((await validateResultBundle(b, p2)).errors.some(e => e.path === 'plan_sha256'));
});

test('missing, foreign and duplicate case results are rejected', async () => {
  const p = makeDefaultManifest();
  for (const mutate of [b => b.cases.pop(), b => b.cases[0].case_id = 'FOREIGN', b => b.cases.push({ ...b.cases[0] })]) {
    const b = await fixture(p); mutate(b); assert.ok((await validateResultBundle(b, p)).errors.length);
  }
});

test('failed runs cannot carry computed numbers or an empty cause', async () => {
  const p = makeDefaultManifest(), b = await fixture(p);
  b.cases[0].status = 'failed';
  assert.ok((await validateResultBundle(b, p)).errors.length);
  Object.assign(b.cases[0], { settlement_mm: null, lateral_mm: null, srf_candidate: null });
  assert.deepEqual((await validateResultBundle(b, p)).errors, []);
  b.cases[0].message = '';
  assert.ok((await validateResultBundle(b, p)).errors.length);
  for (const malformed of [42, {}, []]) {
    b.cases[0].message = malformed;
    assert.ok((await validateResultBundle(b, p)).errors.length);
  }
});

test('completed results require finite nonnegative displacements and review flag', async () => {
  const p = makeDefaultManifest();
  for (const patch of [{ settlement_mm: -1 }, { lateral_mm: NaN }, { srf_candidate: null }, { review_required: false }, { srf_candidate: 0 }]) {
    const b = await fixture(p); Object.assign(b.cases[0], patch);
    assert.ok((await validateResultBundle(b, p)).errors.length);
  }
});

test('SRF below one is a meaningful warning, never a validation error or approved FoS', async () => {
  const p = makeDefaultManifest(), b = await fixture(p);
  b.cases[0].srf_candidate = 0.9;
  assert.deepEqual((await validateResultBundle(b, p)).errors, []);
  assert.equal(summarizeResult(b.cases[0], p.criteria).tone, 'exceeded');
  assert.equal(summarizeResult(b.cases[1], p.criteria).tone, 'review');
  assert.equal(summarizeResult(null, p.criteria).tone, 'pending');
});

test('illustrative data is explicitly flagged rather than called a real analysis', async () => {
  const p = makeDefaultManifest(), b = await fixture(p);
  assert.ok((await validateResultBundle(b, p)).warnings.some(e => e.path === 'source'));
  b.source = 'made-up';
  assert.ok((await validateResultBundle(b, p)).errors.some(e => e.path === 'source'));
});

test('CSV includes provenance and defuses spreadsheet formula injection', async () => {
  const p = makeDefaultManifest(); p.cases[0].name = '=HYPERLINK("bad")';
  const csv = resultsToCsv(await fixture(p), p);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes('srf_candidate_requires_review'));
  assert.ok(csv.includes('plan_sha256'));
  assert.ok(csv.includes('illustrative'));
});

test('parameter sweep stays explicit and rejects duplicate, invalid or oversized jobs', () => {
  const p = makeDefaultManifest();
  const cases = makeSweep(p, 'phi', [25, 30, 35]);
  assert.deepEqual(cases.map(c => c.phi), [25, 30, 35]);
  assert.equal(cases[0].E_ref, p.cases[0].E_ref);
  assert.equal(p.cases[0].phi, 30);
  assert.throws(() => makeSweep(p, 'phi', [30, 30]));
  assert.throws(() => makeSweep(p, 'phi', [50]));
  assert.throws(() => makeSweep(p, 'phi', Array.from({ length: 31 }, (_, i) => i)));
  assert.throws(() => makeSweep(p, 'psi', [0]));
});

test('standalone script embeds UTF-8 configuration as data, not executable text', () => {
  const p = makeDefaultManifest(); p.project.name = "''' ; __import__('os') # ดิน";
  const source = 'EMBEDDED_MANIFEST_B64 = None\nprint("runner")\n';
  const script = embedRunner(source, p);
  const b64 = script.match(/EMBEDDED_MANIFEST_B64 = '([^']+)'/)[1];
  assert.deepEqual(JSON.parse(Buffer.from(b64, 'base64').toString('utf8')), p);
  assert.ok(!script.includes('__import__'));
  assert.throws(() => embedRunner('wrong runner', p));
});

test('exported real runner compiles and dry-runs without a PLAXIS installation', async () => {
  const source = await readFile(new URL('../runner/geoflow_runner.py', import.meta.url), 'utf8');
  const dir = await mkdtemp(path.join(tmpdir(), 'geoflow-export-'));
  try {
    const file = path.join(dir, 'run_study.py');
    await writeFile(file, embedRunner(source, makeDefaultManifest()));
    const result = spawnSync('python', [file, '--dry-run', '--output-dir', dir], { encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.ok(!/Traceback/.test(result.stderr));
    const report = JSON.parse(result.stdout);
    assert.equal(report.native_execution, false);
    assert.equal(report.case_count, 3);
    assert.equal(report.plan_sha256, await manifestHash(makeDefaultManifest()));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
