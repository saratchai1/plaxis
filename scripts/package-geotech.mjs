import { readFile, writeFile, copyFile, readdir, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  createAdvancedProject, normalizeAdvancedProject, advancedProjectKey, advancedProjectHash,
  advancedResultsMatch, advancedWarnings, ADVANCED_VERSION, ADVANCED_ENGINE_VERSION,
  ADVANCED_RESULT_SCHEMA, ADVANCED_SOURCES,
} from '../web/soil3d/advanced-project.mjs';
import { solveAdvancedProject } from '../web/soil3d/advanced-fem.mjs';
import { buildAdvancedReport, advancedResultsCsv } from '../web/soil3d/advanced-report.mjs';
import { runVerificationBenchmarks, VALIDATION_NOTE, PLAXIS_COMPARISON } from '../web/soil3d/advanced-validation.mjs';

// This command follows `npm run build`. It never modifies source defaults,
// replaces the presentation embedded by the build, or exports full mesh results.
const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.join(root, 'dist');
const names = {
  program: 'S6006-Geotechnical-Studio.html',
  archive: 'S6006-Geotechnical-Kit.zip',
  project: 'S6006-Geotechnical-Project.json',
  report: 'S6006-Geotechnical-Example-Report.html',
  csv: 'S6006-Geotechnical-Phase-Summary.csv',
  checks: 'S6006-FEM-Checks.json',
  independent: 'S6006-Independent-FEM-Verification.json',
  mesh: 'S6006-Mesh-Study.json',
  manifest: 'S6006-Geotechnical-Manifest.json',
  start: 'START_HERE_TH.md',
};
const sourcePath = relative => path.join(root, relative);
const outputPath = key => path.join(target, names[key]);
const json = value => JSON.stringify(value, null, 2) + '\n';
const assert = (condition, message) => { if (!condition) throw new Error(message); };

let program;
try { program = await readFile(outputPath('program'), 'utf8'); }
catch { throw new Error('Build the portable application first: npm run build'); }
assert(program.includes('globalThis.__GEOTECH_WORKER__') && program.includes('globalThis.__GEOTECH_REVIEW_HTML__'),
  'Portable HTML must contain its calculation worker and the original presentation app. Run npm run build again.');

const example = JSON.parse(await readFile(sourcePath('examples/s6006-geotechnical.json'), 'utf8'));
assert(example.format === 'riverbank-geotechnical-project', 'Example project has an unsupported wrapper.');
const project = normalizeAdvancedProject(example.project);
assert(advancedProjectKey(project) === advancedProjectKey(createAdvancedProject()),
  'Committed example no longer matches the default project. Update examples/s6006-geotechnical.json explicitly.');
const projectHash = await advancedProjectHash(project);
const independent = JSON.parse(await readFile(sourcePath('docs/advanced/independent-verification.json'), 'utf8'));
const meshStudy = JSON.parse(await readFile(sourcePath('docs/advanced/mesh-study.json'), 'utf8'));
const matchingIndependent = independent.banks?.find(bank => bank.projectHash === projectHash && bank.elementType === project.analysis.elementType);
const matchingMesh = meshStudy.levels?.find(level => level.projectHash === projectHash && level.elementType === project.analysis.elementType);
assert(independent.passed === true && matchingIndependent?.passed === true,
  'Saved independent verification must include a passing record with the same normalized project hash.');
assert(matchingMesh && meshStudy.engineVersion === ADVANCED_ENGINE_VERSION,
  'Saved mesh study must include the current default project and engine version.');

console.log('Calculating fresh ' + project.analysis.elementType + ' / ' + project.analysis.mesh + ' example results...');
const began = performance.now();
const raw = solveAdvancedProject(project);
assert(raw.engineVersion === ADVANCED_ENGINE_VERSION, 'Unexpected FEM engine version.');
const createdAt = new Date().toISOString();
const result = {
  ...raw, schemaVersion: ADVANCED_RESULT_SCHEMA, engineVersion: raw.engineVersion,
  project, projectHash, createdAt, sources: ADVANCED_SOURCES,
  assumptions: [...new Set([...advancedWarnings(project), ...(raw.assumptions || [])])],
};
assert(advancedResultsMatch(project, result), 'Fresh example calculation is incomplete, stale or unconverged.');
const verification = runVerificationBenchmarks();
assert(verification.passed === true && verification.checks.length === 5 && verification.checks.every(check => check.passed),
  'All five live analytical FEM checks must pass before packaging.');
const elapsedMs = performance.now() - began;
await writeFile(outputPath('project'), json({ format: 'riverbank-geotechnical-project', project }));
let screenshot = null;
try { screenshot = 'data:image/jpeg;base64,' + (await readFile(sourcePath('docs/advanced/output-preview.jpg'))).toString('base64'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await writeFile(outputPath('report'), buildAdvancedReport({ project, result, screenshot,
  view: screenshot ? { phaseId: 'drawdown', field: 'displacement', deformed: true, deformationScale: 50 } : null,
}));
await writeFile(outputPath('csv'), advancedResultsCsv({ project, result }));
await writeFile(outputPath('checks'), json({
  format: 'riverbank-live-fem-checks/1', createdAt, engineVersion: ADVANCED_ENGINE_VERSION,
  note: VALIDATION_NOTE, ...verification, capabilities: PLAXIS_COMPARISON,
}));
await copyFile(sourcePath('docs/advanced/independent-verification.json'), outputPath('independent'));
await copyFile(sourcePath('docs/advanced/mesh-study.json'), outputPath('mesh'));
await copyFile(sourcePath('docs/advanced/quickstart-th.md'), outputPath('start'));

const files = ['program', 'project', 'report', 'csv', 'checks', 'independent', 'mesh', 'start']
  .map(key => ({ source: 'dist/' + names[key], archive: names[key] }));
// Preserve documentation paths so relative cross-references work after unzip.
// Screenshots are optional: a package remains useful on clean checkouts without them.
async function addDocuments(directory) {
  const entries = await readdir(sourcePath(directory), { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = directory + '/' + entry.name;
    if (entry.isDirectory()) await addDocuments(relative);
    else if (entry.isFile() && /\.(md|png|jpe?g|webp)$/i.test(entry.name)) files.push({ source: relative, archive: relative });
  }
}
for (const directory of ['docs/advanced', 'docs/review', 'docs/soil3d']) await addDocuments(directory);
for (const entry of (await readdir(sourcePath('web/soil3d/evidence'), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
  if (entry.isFile() && /\.(png|jpe?g|webp)$/i.test(entry.name)) {
    const relative = 'web/soil3d/evidence/' + entry.name;
    files.push({ source: relative, archive: relative });
  }
}
// Keep recorded JSON alongside their explanatory documents as well as the
// discoverable top-level copies. Both are compact audit records, not full fields.
for (const name of ['independent-verification.json', 'mesh-study.json']) {
  const relative = 'docs/advanced/' + name;
  files.push({ source: relative, archive: relative });
}

const integrity = [];
for (const file of files) {
  const bytes = await readFile(sourcePath(file.source));
  integrity.push({ path: file.archive, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
}
const manifest = {
  format: 'riverbank-geotechnical-kit/1', createdAt,
  applicationVersion: ADVANCED_VERSION, engineVersion: ADVANCED_ENGINE_VERSION,
  projectHash, elementType: result.elementType, meshLevel: project.analysis.mesh,
  nodes: result.mesh.nodes.length, elements: result.mesh.elements.length,
  phaseCount: result.cases.length, freshCalculationElapsedMs: elapsedMs,
  freshAnalyticalVerification: { passed: verification.passed, checks: verification.checks.length, file: names.checks },
  recordedIndependentVerification: {
    createdAt: independent.createdAt, passed: independent.passed, matchingDefaultBank: matchingIndependent.id,
    file: names.independent,
    scope: 'Previously executed independent NumPy/SciPy stiffness assembly, direct solution and stress recovery. Bank force vectors are shared with the JavaScript load assembler. The project hash matches; this record is copied, not rerun by packaging.',
  },
  recordedMeshStudy: { createdAt: meshStudy.createdAt, level: matchingMesh.level, file: names.mesh, note: 'A recorded three-level sensitivity study, not a certification of convergence. Copied, not rerun by packaging.' },
  phases: result.cases.map(item => ({ id: item.id, label: item.label, parentId: item.parentId, summary: item.summary, solver: item.solver })),
  includesEmbeddedPresentation: true,
  exampleReportScreenshot: screenshot ? 'docs/advanced/output-preview.jpg; captured default drawdown view, deformation scale 50' : null,
  fullFieldResultsIncluded: false,
  fullFieldResultsHowTo: 'Run the project in the application and use the full-results JSON export when nodal and Gauss-point arrays are needed.',
  limitations: [
    'Linear-elastic Tet10 is implemented. There is no native PLAXIS comparison, plasticity, Hardening Soil, coupled flow, consolidation or global safety factor.',
    'Default layer boundaries, stiffness and several material interpretations are illustrative, not a calibrated site model.',
    'su and c-prime/phi-prime are separate post-processing diagnostics, not an undrained or elasto-plastic constitutive law.',
    'The program does not call an LLM and needs no API key; the presentation Q&A uses reviewed evidence and calculations.',
  ],
  files: integrity,
};
await writeFile(outputPath('manifest'), json(manifest));
files.push({ source: 'dist/' + names.manifest, archive: names.manifest });

// Python's standard library is enough to package; NumPy/SciPy are not required.
const python = [
  'import json,sys,zipfile,pathlib',
  'root=pathlib.Path(sys.argv[1])',
  'archive=root/"dist"/sys.argv[2]',
  'files=json.loads(sys.argv[3])',
  'with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED,compresslevel=9) as z:',
  ' for f in files: z.write(root/f["source"],f["archive"])',
  'with zipfile.ZipFile(archive) as z:',
  ' assert len(z.namelist()) == len(set(z.namelist())), "Duplicate archive paths"',
  ' assert z.testzip() is None, "ZIP CRC verification failed"',
  'print(str(archive))',
].join('\n');
const packed = spawnSync(process.env.GEOTECH_PYTHON || 'python', ['-c', python, root, names.archive, JSON.stringify(files)], {
  timeout: 60000, encoding: 'utf8', maxBuffer: 1024 * 1024,
});
if (packed.error || packed.status !== 0) throw new Error(packed.error?.message || packed.stderr || 'Could not package geotechnical kit.');
console.log(JSON.stringify({
  archive: outputPath('archive'), bytes: (await stat(outputPath('archive'))).size,
  entries: files.length, projectHash, elementType: result.elementType,
  nodes: result.mesh.nodes.length, elements: result.mesh.elements.length,
  phases: result.cases.length, liveChecksPassed: verification.checks.length,
  maximumPhaseResidual: Math.max(...result.cases.map(item => item.solver.relativeResidual)),
  exampleReport: outputPath('report'),
}, null, 2));
