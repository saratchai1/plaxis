import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { compareResults, verifyModelManifest } from '../../scripts/compare-geotechnical-results.mjs';

const digest = s => createHash('sha256').update(s).digest('hex');
const syntheticGeo = { datum: 'local-datum', caseId: 'elastic-column', phaseId: 'surface-load' };
const conventions = {
  coordinateAxes: 'X-landward/Y-up/Z-longitudinal', displacementSign: 'positive-along-axis',
  stressSign: 'tension-positive', porePressureSign: 'compression-positive',
  reactionSign: 'support-on-domain-positive-along-axis',
};
const model = {
  schema: 'geotechnical-model-manifest/1', ...syntheticGeo,
  sectionDigests: Object.fromEntries(['geometry', 'materials', 'boundaries', 'initialState', 'loads', 'groundwater', 'stages'].map(k => [k, digest(k)])),
};
const modelText = JSON.stringify(model);
const cli = fileURLToPath(new URL('../../scripts/compare-geotechnical-results.mjs', import.meta.url));
function fixture() {
  const targets = [{
    quantity: 'verticalDisplacement', unit: 'm', basis: 'phaseIncrement', referencePhaseId: 'unloaded',
    sampleId: 'crest', sampling: 'node', locationM: [1,4,1],
    absoluteTolerance: 0.00005, relativeTolerance: 0.02,
  }, {
    quantity: 'porePressure', unit: 'kPa', basis: 'total',
    sampleId: 'dry-point', sampling: 'stressPoint', locationM: [0.5,2,0.5],
    absoluteTolerance: 0.05, relativeTolerance: 0.01,
  }, {
    quantity: 'verticalSupportReaction', unit: 'kN', basis: 'total',
    sampleId: 'base', sampling: 'supportSetResultant', supportSetSha256: digest('base-members'),
    absoluteTolerance: 0.05, relativeTolerance: 0.01,
  }];
  const plan = { schema: 'geotechnical-comparison-plan/1', mode: 'synthetic-fixture', id: 'elastic-fixture',
    ...syntheticGeo, coordinateToleranceM: 0.001, modelManifestSha256: digest(modelText), criteriaOwner: 'Synthetic QA', targets };
  const makeRun = (suffix, samples) => ({
    schema: 'geotechnical-comparison-output/1', ...syntheticGeo,
    mode: plan.mode, modelManifestSha256: plan.modelManifestSha256, conventions: { ...conventions },
    run: { software: 'Synthetic ' + suffix, version: 'fixture', elementType: 'Tet10', elementCount: 80, converged: true,
      convergenceEvidence: 'Fixture only', rawExportSha256: digest('raw-' + suffix), nativeModelSha256: digest('native-' + suffix) },
    values: targets.map(({ absoluteTolerance, relativeTolerance, ...t }, i) => ({ ...structuredClone(t), value: samples[i] })),
  });
  return [plan, makeRun('candidate', [-0.00403, 0.01, 150.2]), makeRun('reference', [-0.004, 0, 150])];
}
test('compares by quantity, basis and stable sample ID, independent of data row order', () => {
  const [plan, a, b] = fixture(); a.values.reverse();
  const report = compareResults(plan, a, b);
  assert.equal(report.mode, 'synthetic-fixture');
  assert.equal(report.status, 'within-tolerance-for-requested-outputs');
  assert.deepEqual(report.counts, { compared: 3, outsideTolerance: 0 });
  assert.equal(report.rows[0].allowedAbsoluteDifference, 0.00008);
  assert.ok(report.rows[0].signedDifference < 0);
  assert.equal(report.rows[1].relativeDifference, null);
  assert.equal(report.rows[1].allowedAbsoluteDifference, 0.05);
  assert.equal(report.rows[2].allowedAbsoluteDifference, 1.5);
});
test('numerical mismatch remains visible without treating it as a malformed input', () => {
  const [plan, a, b] = fixture(); a.values[1].value = 0.15;
  const report = compareResults(plan, a, b);
  assert.equal(report.status, 'outside-tolerance');
  assert.equal(report.counts.outsideTolerance, 1);
  assert.equal(report.rows[1].withinTolerance, false);
});
for (const [name, modify, error] of [
  ['wrong datum', (_p, a) => a.datum = 'different-datum', /datum differs/],
  ['wrong case', (_p, a) => a.caseId = 'different-case', /caseId differs/],
  ['wrong manifest', (_p, a) => a.modelManifestSha256 = digest('other'), /modelManifestSha256 differs/],
  ['wrong units', (_p, a) => a.values[0].unit = 'mm', /unrecognized quantity/],
  ['wrong stress convention', (_p, a) => a.conventions.stressSign = 'compression-positive', /not normalized/],
  ['wrong sampling reference', (_p, a) => a.values[0].referencePhaseId = 'wrong', /reference-phase mismatch/],
  ['wrong support set', (_p, a) => a.values[2].supportSetSha256 = digest('other'), /support\/reference-phase mismatch/],
  ['sample too far', (_p, a) => a.values[0].locationM = [1,5,1], /actual sample coordinate/],
  ['samples opposite sides of tolerance', (_p, a, b) => {
    a.values[0].locationM[0] += 0.0009; b.values[0].locationM[0] -= 0.0009;
  }, /sample points differ/],
  ['nonconverged solve', (_p, a) => a.run.converged = false, /not verified converged/],
  ['missing row', (_p, a) => a.values.pop(), /output count/],
  ['duplicate row', (_p, a) => a.values[1] = a.values[0], /duplicate target/],
  ['nonfinite value', (_p, a) => a.values[1].value = Infinity, /nonfinite/],
  ['invalid tolerance', (p) => p.targets[0].absoluteTolerance = -0.0001, /invalid tolerances/],
  ['unrecognized quantity even if object prototype has it', (p) => p.targets[0].quantity = 'constructor', /unrecognized quantity/],
]) {
  test('blocks ' + name, () => {
    const data = fixture(); modify(...data); assert.throws(() => compareResults(...data), error);
  });
}
test('software comparison mode requires a named independent candidate and distinct PLAXIS 3D raw reference', () => {
  const [p, a, b] = fixture(); p.mode = a.mode = b.mode = 'software-comparison';
  assert.throws(() => compareResults(p, a, b), /expected PLAXIS 3D/);
  b.run.software = 'Bentley PLAXIS 3D';
  a.run.rawExportSha256 = b.run.rawExportSha256;
  assert.throws(() => compareResults(p, a, b), /same raw export/);
});
test('software comparison mode produces a limited report for correctly labeled, distinct run records', () => {
  const [p, a, b] = fixture(); p.mode = a.mode = b.mode = 'software-comparison'; b.run.software = 'Bentley PLAXIS 3D';
  assert.match(compareResults(p, a, b).limits, /Not design approval/);
});
test('model manifest requires initial state and all seven evidence sections', () => {
  const manifest = structuredClone(model); delete manifest.sectionDigests.initialState;
  assert.throws(() => verifyModelManifest(fixture()[0], manifest), /initialState/);
  assert.equal(verifyModelManifest(fixture()[0], model), true);
});
test('CLI validates file identity, returns provenance and differentiates exit codes 0/1/2', () => {
  const dir = mkdtempSync(join(tmpdir(), 's6006-comparison-'));
  try {
    const files = ['plan', 'model', 'candidate', 'reference'].map(s => join(dir, s + '.json'));
    const [p, a, b] = fixture();
    [p, model, a, b].forEach((value, i) => writeFileSync(files[i], JSON.stringify(value)));
    const run = () => spawnSync(process.execPath, [cli, ...files], { encoding: 'utf8' });
    let result = run(); assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).inputFileDigests.modelManifest, digest(modelText));
    a.values[0].value = -0.005; writeFileSync(files[2], JSON.stringify(a));
    result = run(); assert.equal(result.status, 1, result.stderr);
    assert.equal(JSON.parse(result.stdout).counts.outsideTolerance, 1);
    writeFileSync(files[1], modelText + '\n');
    result = run(); assert.equal(result.status, 2); assert.equal(result.stdout, '');
    assert.match(result.stderr, /SHA-256 differs/);
  } finally { rmSync(dir, { force: true, recursive: true }); }
});
