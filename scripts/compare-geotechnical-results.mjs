/** Compare explicitly normalized FE outputs. Does not run or certify either solver. */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SHA = /^[0-9a-f]{64}$/;
const quantity = {
  settlement: ['m', ['total', 'phaseIncrement', 'referenceIncrement'], ['node', 'interpolated', 'areaAverage']],
  axialForce: ['kN', ['total', 'phaseIncrement'], ['section']],
  factorOfSafety: ['1', ['total'], ['scenario']],
  solverRuntime: ['s', ['total'], ['scenario']],
  peakMemory: ['MiB', ['total'], ['scenario']],
  verticalDisplacement: ['m', ['total', 'phaseIncrement', 'referenceIncrement'], ['node', 'interpolated']],
  crossSectionDisplacement: ['m', ['total', 'phaseIncrement', 'referenceIncrement'], ['node', 'interpolated']],
  longitudinalDisplacement: ['m', ['total', 'phaseIncrement', 'referenceIncrement'], ['node', 'interpolated']],
  effectiveVerticalStress: ['kPa', ['total', 'phaseIncrement', 'referenceIncrement'], ['stressPoint', 'interpolated']],
  totalVerticalStress: ['kPa', ['total', 'phaseIncrement', 'referenceIncrement'], ['stressPoint', 'interpolated']],
  porePressure: ['kPa', ['total', 'phaseIncrement', 'referenceIncrement'], ['stressPoint', 'interpolated']],
  verticalSupportReaction: ['kN', ['total', 'phaseIncrement', 'referenceIncrement'], ['supportSetResultant']],
};
const MODEL_KEYS = ['geometry', 'materials', 'boundaries', 'initialState', 'loads', 'groundwater', 'stages'];
const ENGINE = 's6006-geotechnical-comparison';
const hash = b => createHash('sha256').update(b).digest('hex');
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const string = v => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= 512;
const isHash = v => typeof v === 'string' && SHA.test(v);
const number = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e12;
const positive = v => number(v) && v > 0;
const vec = v => Array.isArray(v) && v.length === 3 && v.every(number);
const meta = {
  coordinateAxes: 'X-landward/Y-up/Z-longitudinal',
  displacementSign: 'positive-along-axis',
  stressSign: 'tension-positive',
  porePressureSign: 'compression-positive',
  reactionSign: 'support-on-domain-positive-along-axis',
};
function requireThat(ok, msg) { if (!ok) throw new Error(msg); }
function text(v, name) { requireThat(string(v), name + ': expected non-empty text up to 512 characters'); }
function digest(v, name) { requireThat(isHash(v), name + ': expected a lowercase SHA-256 digest'); }
function pairKey(q, b, s) { return JSON.stringify([q, b, s]); }
function readDefinition(item, prefix) {
  requireThat(object(item), prefix + ': expected output definition');
  const def = Object.hasOwn(quantity, item.quantity) ? quantity[item.quantity] : null;
  requireThat(def && def[0] === item.unit && def[1].includes(item.basis) && def[2].includes(item.sampling),
    prefix + ': unrecognized quantity/unit/basis/sampling combination');
  text(item.sampleId, prefix + '.sampleId');
  if (item.sampling === 'scenario') {
    requireThat(item.locationM === undefined && item.supportSetSha256 === undefined, prefix + ': scenario has no coordinates');
    digest(item.samplingSpecSha256, prefix + '.samplingSpecSha256');
  } else if (item.sampling === 'supportSetResultant' || item.sampling === 'areaAverage') {
    digest(item.supportSetSha256, prefix + '.supportSetSha256');
    requireThat(item.locationM === undefined, prefix + ': a support resultant has no point coordinate');
  } else {
    requireThat(vec(item.locationM), prefix + '.locationM: expected three finite coordinates in metres');
    requireThat(item.supportSetSha256 === undefined, prefix + ': a point output has no support set');
    if (['interpolated','section'].includes(item.sampling)) digest(item.samplingSpecSha256, prefix + '.samplingSpecSha256');
  }
  if (item.basis !== 'total') text(item.referencePhaseId, prefix + '.referencePhaseId');
  else requireThat(item.referencePhaseId === undefined, prefix + ': total output must not specify a reference phase');
  return pairKey(item.quantity, item.basis, item.sampleId);
}
function readManifest(doc) {
  requireThat(doc?.schema === 'geotechnical-comparison-plan/1', 'plan: unsupported schema');
  requireThat(['software-comparison', 'synthetic-fixture', 'cross-solver'].includes(doc.mode), 'plan: unrecognized mode');
  for (const k of ['id', 'datum', 'caseId', 'phaseId', 'criteriaOwner']) text(doc[k], 'plan.' + k);
  requireThat(positive(doc.coordinateToleranceM), 'plan.coordinateToleranceM: expected positive finite value');
  digest(doc.modelManifestSha256, 'plan.modelManifestSha256');
  requireThat(Array.isArray(doc.targets) && doc.targets.length > 0 && doc.targets.length <= 20000,
    'plan.targets: expected 1 to 20000 targets');
  const targets = new Map();
  for (const item of doc.targets) {
    const key = readDefinition(item, 'plan target');
    requireThat(!targets.has(key), 'plan: duplicate target ' + key);
    requireThat(number(item.absoluteTolerance) && item.absoluteTolerance >= 0 &&
      number(item.relativeTolerance) && item.relativeTolerance >= 0 && item.relativeTolerance <= 1 &&
      (item.absoluteTolerance > 0 || item.relativeTolerance > 0), 'plan: invalid tolerances for ' + key);
    targets.set(key, item);
  }
  return targets;
}
function checkDataset(ds, label, plan, targets) {
  requireThat(ds?.schema === 'geotechnical-comparison-output/1', label + ': unsupported schema');
  for (const k of ['datum', 'caseId', 'phaseId', 'mode', 'modelManifestSha256'])
    requireThat(ds[k] === plan[k], label + ': ' + k + ' differs from plan');
  requireThat(object(ds.conventions) && Object.entries(meta).every(([k, v]) => ds.conventions[k] === v),
    label + ': output conventions not normalized');
  requireThat(object(ds.run) && Number.isSafeInteger(ds.run.elementCount) && ds.run.elementCount > 0,
    label + ': missing mesh count');
  for (const k of ['software', 'version', 'elementType', 'convergenceEvidence'])
    text(ds.run[k], label + '.run.' + k);
  requireThat(ds.run.converged === true, label + ': solve not verified converged; refusing comparison');
  digest(ds.run.rawExportSha256, label + '.run.rawExportSha256');
  digest(ds.run.nativeModelSha256, label + '.run.nativeModelSha256');
  requireThat(Array.isArray(ds.values) && ds.values.length === targets.size, label + ': output count differs from plan');
  const read = new Map();
  for (const row of ds.values) {
    const key = readDefinition(row, label + ' output');
    const target = targets.get(key);
    requireThat(target && !read.has(key), label + ': unexpected or duplicate target ' + key);
    requireThat(row.sampling === target.sampling && row.referencePhaseId === target.referencePhaseId &&
      row.samplingSpecSha256 === target.samplingSpecSha256 && row.supportSetSha256 === target.supportSetSha256,
      label + ': sampling/support/reference-phase mismatch for ' + key);
    requireThat(number(row.value), label + ': nonfinite or invalid result ' + key);
    if (target.locationM) requireThat(
      Math.hypot(...target.locationM.map((x, i) => x - row.locationM[i])) <= plan.coordinateToleranceM,
      label + ': actual sample coordinate outside tolerance for ' + key);
    if (row.sampling === 'scenario')
      requireThat(positive(row.value), label + ': expected positive scenario metric for ' + key);
    read.set(key, row);
  }
  return read;
}

export function verifyModelManifest(plan, manifest) {
  requireThat(manifest?.schema === 'geotechnical-model-manifest/1', 'model manifest: unsupported schema');
  for (const k of ['datum', 'caseId', 'phaseId']) requireThat(manifest[k] === plan?.[k], 'model manifest: ' + k + ' differs from plan');
  requireThat(MODEL_KEYS.every(k => isHash(manifest.sectionDigests?.[k])),
    'model manifest: expected geometry, materials, boundaries, initialState, loads, groundwater and stages file digests');
  return true;
}

export function validateDataset(plan, dataset) {
  checkDataset(dataset, 'import', plan, readManifest(plan));
  return true;
}

export function compareResults(plan, candidate, reference) {
  const targets = readManifest(plan);
  const values = checkDataset(candidate, 'candidate', plan, targets);
  const baseline = checkDataset(reference, 'reference', plan, targets);
  if (plan.mode === 'software-comparison') {
    requireThat(/^(?:Bentley )?PLAXIS 3D$/i.test(reference.run.software), 'reference: expected PLAXIS 3D output');
    requireThat(!/plaxis/i.test(candidate.run.software), 'candidate: expected independent solver output');
    requireThat(candidate.run.rawExportSha256 !== reference.run.rawExportSha256, 'both runs reference the same raw export');
  }
  if (plan.mode === 'cross-solver') {
    const solver = name => name.toLowerCase().replace(/^bentley /,'');
    requireThat(solver(candidate.run.software) !== solver(reference.run.software), 'expected two different solvers');
    requireThat(candidate.run.rawExportSha256 !== reference.run.rawExportSha256, 'both runs reference the same raw export');
  }
  const rows = [];
  for (const [key, target] of targets) {
    const a = values.get(key), b = baseline.get(key);
    if (target.locationM) requireThat(
      Math.hypot(...a.locationM.map((x, i) => x - b.locationM[i])) <= plan.coordinateToleranceM,
      'candidate and reference sample points differ for ' + key);
    const delta = a.value - b.value;
    const limit = Math.max(target.absoluteTolerance, target.relativeTolerance * Math.abs(b.value));
    rows.push({ quantity: target.quantity, basis: target.basis, referencePhaseId: target.referencePhaseId,
      sampling: target.sampling, sampleId: target.sampleId, unit: target.unit,
      targetLocationM: target.locationM, candidateLocationM: a.locationM, referenceLocationM: b.locationM,
      supportSetSha256: target.supportSetSha256, samplingSpecSha256: target.samplingSpecSha256, candidate: a.value, reference: b.value, signedDifference: delta,
      relativeDifference: b.value === 0 ? null : delta / Math.abs(b.value),
      absoluteTolerance: target.absoluteTolerance, relativeTolerance: target.relativeTolerance,
      allowedAbsoluteDifference: limit, withinTolerance: Math.abs(delta) <= limit });
  }
  const outsideTolerance = rows.filter(row => !row.withinTolerance).length;
  return {
    schema: 'geotechnical-comparison-report/1', tool: ENGINE, mode: plan.mode, caseId: plan.caseId,
    phaseId: plan.phaseId, planId: plan.id, modelManifestSha256: plan.modelManifestSha256, datum: plan.datum,
    coordinateToleranceM: plan.coordinateToleranceM, criteriaOwner: plan.criteriaOwner, conventions: { ...meta },
    status: outsideTolerance ? 'outside-tolerance' : 'within-tolerance-for-requested-outputs',
    counts: { compared: rows.length, outsideTolerance },
    limits: 'Comparison only for these points and settings using supplied metadata. Not design approval, software equivalence, or validation of project parameters.',
    candidateRun: { ...candidate.run }, referenceRun: { ...reference.run }, rows,
  };
}
async function json(path) {
  const raw = await readFile(path);
  return { data: JSON.parse(raw.toString('utf8')), sha256: hash(raw) };
}
async function cli(args) {
  requireThat(args.length === 4,
    'Usage: node scripts/compare-geotechnical-results.mjs plan.json model-manifest.json candidate.json plaxis-reference.json');
  const [plan, model, candidate, reference] = await Promise.all(args.map(json));
  requireThat(plan.data?.modelManifestSha256 === model.sha256, 'model manifest file SHA-256 differs from plan');
  verifyModelManifest(plan.data, model.data);
  const report = compareResults(plan.data, candidate.data, reference.data);
  report.inputFileDigests = { plan: plan.sha256, modelManifest: model.sha256, candidate: candidate.sha256, reference: reference.sha256 };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  return report.counts.outsideTolerance ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.exitCode = await cli(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write('Comparison blocked: ' + error.message + '\n');
    process.exitCode = 2;
  }
}
