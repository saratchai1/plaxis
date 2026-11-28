/**
 * Cross-check the actual JS advanced solver with independent NumPy/SciPy Tet4/Tet10
 * assembly, sparse direct solution and stress recovery. No PLAXIS is invoked.
 * Python receives geometry/materials/constraints and the JS-integrated RHS;
 * the force integration is therefore deliberately outside this cross-check.
 */
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createAdvancedProject, normalizeAdvancedProject, advancedProjectHash } from '../web/soil3d/advanced-project.mjs';
import { solveAdvancedProject } from '../web/soil3d/advanced-fem.mjs';
import { createElasticSystem, solveElasticSystem, tetraGeometry, bankFixedDofs, assembleForces } from '../web/soil3d/fem.mjs';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
let output = null, python = process.env.CODEX_PRIMARY_RUNTIME_PYTHON || 'python', levels = ['coarse', 'standard'], elementTypes = ['tet4', 'tet10'], benchmarksOnly = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--output' && args[i + 1]) output = path.resolve(args[++i]);
  else if (args[i] === '--python' && args[i + 1]) python = args[++i];
  else if (args[i] === '--mesh' && ['coarse', 'standard', 'both'].includes(args[i + 1])) { const level = args[++i]; levels = level === 'both' ? ['coarse', 'standard'] : [level]; }
  else if (args[i] === '--element' && ['tet4', 'tet10', 'both'].includes(args[i + 1])) { const element = args[++i]; elementTypes = element === 'both' ? ['tet4', 'tet10'] : [element]; }
  else if (args[i] === '--benchmarks-only') benchmarksOnly = true;
  else throw new Error(`Unknown/incomplete option: ${args[i]}. Use --output <path>, --python <executable>, --mesh coarse|standard|both, --element tet4|tet10|both, --benchmarks-only.`);
}
const tet10 = elementTypes.includes('tet10') ? await import('../web/soil3d/tet10.mjs') : null;
const tet10Loads = elementTypes.includes('tet10') ? await import('../web/soil3d/tet10-loads.mjs') : null;
const EDGES = [[0, 1], [1, 2], [0, 2], [0, 3], [1, 3], [2, 3]];

function flatVectors(values) { return values.flat(); }
function compactMesh(mesh, elementMaterials, fixedDofs) {
  return { elementType: mesh.elements[0].length === 10 ? 'tet10' : 'tet4', nodes: mesh.nodes, elements: mesh.elements, elementMaterials: elementMaterials.map(({ E, nu }) => ({ E, nu })), fixedDofs };
}

function integrationFields(solution) {
  return { ...(solution.integrationPointStress ? { integrationPointStress: solution.integrationPointStress } : {}),
    ...(solution.integrationPointStrain ? { integrationPointStrain: solution.integrationPointStrain } : {}) };
}

function edgeNodes(mesh) {
  const map = new Map();
  for (const ids of mesh.elements) EDGES.forEach(([a, b], i) => map.set([ids[a], ids[b]].sort((x, y) => x - y).join(':'), ids[4 + i]));
  return (a, b) => {
    const value = map.get([a, b].sort((x, y) => x - y).join(':'));
    if (!Number.isInteger(value)) throw new Error('Missing quadratic benchmark edge');
    return value;
  };
}

function makeColumnBenchmark() {
  const nodes = [];
  for (let y = 0; y <= 2; y++) for (let z = 0; z <= 1; z++) for (let x = 0; x <= 1; x++) nodes.push([x, y, z]);
  const elements = [];
  for (let j = 0; j < 2; j++) {
    const corners = [j * 4, j * 4 + 1, j * 4 + 5, j * 4 + 4, j * 4 + 2, j * 4 + 3, j * 4 + 7, j * 4 + 6];
    for (const indices of [[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]]) elements.push(indices.map(i => corners[i]));
  }
  const fixedDofs = nodes.flatMap((p, n) => p[1] === 0 ? [3 * n, 3 * n + 1, 3 * n + 2] : [3 * n, 3 * n + 2]);
  const mesh = { nodes, elements, bounds: { min: [0, 0, 0], max: [1, 2, 1] } };
  const elementMaterials = elements.map((_, e) => ({ E: e < 6 ? 1000 : 2000, nu: 0 }));
  const rhs = new Float64Array(nodes.length * 3);
  // Uniform 10 kPa over the 1 m² top, integrated over its two triangles.
  for (const face of [[8, 9, 11], [8, 11, 10]]) for (const n of face) rhs[3 * n + 1] -= 10 * 0.5 / 3;
  const system = createElasticSystem(mesh, elementMaterials, { fixedDofs });
  const solution = solveElasticSystem(system, rhs, { tolerance: 1e-12, maxIterations: 6000 });
  const expectedDisplacement = nodes.flatMap(([, y]) => [0, y <= 1 ? -10 * y / 1000 : -10 / 1000 - 10 * (y - 1) / 2000, 0]);
  return { id: 'two-layer-column', ...compactMesh(mesh, elementMaterials, fixedDofs), stages: [{ id: 'compression', rhs: [...rhs],
    absoluteDisplacement: [...solution.displacements], effectiveStress: solution.effectiveStress, jsSolver: solution.solver,
    analyticalDisplacement: expectedDisplacement, analyticalStress: elements.map(() => [0, -10, 0, 0, 0, 0]),
  }], analyticalDescription: 'Two 1 m layers, E=1000/2000 kPa, nu=0, area=1 m², q=10 kPa: top displacement=-0.015 m, sigmaYY=-10 kPa.' };
}

function makePatchBenchmark() {
  const nodes = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], elements = [[0, 1, 2, 3]];
  const mesh = { nodes, elements, bounds: { min: [0, 0, 0], max: [1, 1, 1] } };
  const material = { E: 5000, nu: 0.25 }, fixedDofs = [0, 1, 2, 4, 5, 8];
  const sigma = [10, 20, 30, 4, 5, 6]; // xx,yy,zz,xy,yz,zx kPa, tension positive
  const tensor = [[10, 4, 6], [4, 20, 5], [6, 5, 30]], rhs = new Float64Array(12);
  // Prescribed uniform boundary tractions t=sigma*n; each oriented triangle
  // contributes sigma*(area-normal-vector)/3 to its three corner nodes.
  for (const face of [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]) {
    const a = nodes[face[0]], b = nodes[face[1]].map((v, i) => v - a[i]), c = nodes[face[2]].map((v, i) => v - a[i]);
    const areaNormal = [(b[1] * c[2] - b[2] * c[1]) / 2, (b[2] * c[0] - b[0] * c[2]) / 2, (b[0] * c[1] - b[1] * c[0]) / 2];
    const nodal = tensor.map(row => row.reduce((sum, value, i) => sum + value * areaNormal[i], 0) / 3);
    for (const n of face) for (let a = 0; a < 3; a++) rhs[3 * n + a] += nodal[a];
  }
  const solution = solveElasticSystem(createElasticSystem(mesh, material, { fixedDofs }), rhs, { tolerance: 1e-12, maxIterations: 6000 });
  // Compliance gives exx=-.0005, eyy=.002, ezz=.0045, engineering shear
  // gxy=.002, gyz=.0025, gzx=.003. The upper-triangular affine displacement
  // gradient satisfies the six rigid-body constraints selected above.
  const analyticalDisplacement = nodes.flatMap(([x, y, z]) => [-0.0005 * x + 0.002 * y + 0.003 * z, 0.002 * y + 0.0025 * z, 0.0045 * z]);
  return { id: 'constant-stress-patch', ...compactMesh(mesh, [material], fixedDofs), stages: [{ id: 'mixed-normal-shear', rhs: [...rhs],
    absoluteDisplacement: [...solution.displacements], effectiveStress: solution.effectiveStress, jsSolver: solution.solver,
    analyticalDisplacement, analyticalStress: [sigma], analyticalStrain: [[-0.0005, 0.002, 0.0045, 0.002, 0.0025, 0.003]],
  }], analyticalDescription: 'Unit tetrahedron, E=5000 kPa, nu=.25; exact stress [10,20,30,4,5,6] kPa under matching boundary tractions.' };
}

function makeQuadraticColumnBenchmark() {
  const base = makeColumnBenchmark();
  const cornerMesh = { nodes: base.nodes, elements: base.elements, surface: [], bounds: { min: [0, 0, 0], max: [1, 2, 1] } };
  const mesh = tet10.elevateTet10Mesh(cornerMesh), midpoint = edgeNodes(mesh);
  const fixedDofs = mesh.nodes.flatMap((p, n) => p[1] === 0 ? [3 * n, 3 * n + 1, 3 * n + 2] : [3 * n, 3 * n + 2]);
  const rhs = new Float64Array(mesh.nodes.length * 3);
  // A quadratic triangular face under uniform traction has zero consistent
  // corner loads and area/3 at each of its three edge midpoint nodes.
  for (const [a, b, c] of [[8, 9, 11], [8, 11, 10]]) for (const n of [midpoint(a, b), midpoint(b, c), midpoint(c, a)]) rhs[3 * n + 1] -= 10 * 0.5 / 3;
  const solution = tet10.solveTet10System(tet10.createTet10System(mesh, base.elementMaterials, { fixedDofs }), rhs, { tolerance: 1e-12, maxIterations: 6000 });
  const expected = mesh.nodes.flatMap(([, y]) => [0, y <= 1 ? -10 * y / 1000 : -10 / 1000 - 10 * (y - 1) / 2000, 0]);
  return { id: 'two-layer-column-tet10', ...compactMesh(mesh, base.elementMaterials, fixedDofs), stages: [{ id: 'compression', rhs: [...rhs],
    absoluteDisplacement: [...solution.displacements], effectiveStress: solution.effectiveStress, jsSolver: solution.solver, ...integrationFields(solution),
    analyticalDisplacement: expected, analyticalStress: mesh.elements.map(() => [0, -10, 0, 0, 0, 0]),
  }], analyticalDescription: base.analyticalDescription + ' Quadratic nodes also satisfy the exact layerwise linear solution.' };
}

function makeQuadraticAffineBenchmark() {
  const base = makePatchBenchmark();
  const mesh = tet10.elevateTet10Mesh({ nodes: base.nodes, elements: base.elements, surface: [], bounds: { min: [0, 0, 0], max: [1, 1, 1] } });
  const midpoint = edgeNodes(mesh), fixedDofs = base.fixedDofs, rhs = new Float64Array(mesh.nodes.length * 3);
  const tensor = [[10, 4, 6], [4, 20, 5], [6, 5, 30]];
  for (const face of [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]]) {
    const origin = mesh.nodes[face[0]], a = mesh.nodes[face[1]].map((v, i) => v - origin[i]), b = mesh.nodes[face[2]].map((v, i) => v - origin[i]);
    const areaNormal = [(a[1] * b[2] - a[2] * b[1]) / 2, (a[2] * b[0] - a[0] * b[2]) / 2, (a[0] * b[1] - a[1] * b[0]) / 2];
    const force = tensor.map(row => row.reduce((sum, value, i) => sum + value * areaNormal[i], 0) / 3);
    for (const n of [midpoint(face[0], face[1]), midpoint(face[1], face[2]), midpoint(face[2], face[0])]) for (let a = 0; a < 3; a++) rhs[3 * n + a] += force[a];
  }
  const solution = tet10.solveTet10System(tet10.createTet10System(mesh, base.elementMaterials, { fixedDofs }), rhs, { tolerance: 1e-12, maxIterations: 6000 });
  const analyticalDisplacement = mesh.nodes.flatMap(([x, y, z]) => [-0.0005 * x + 0.002 * y + 0.003 * z, 0.002 * y + 0.0025 * z, 0.0045 * z]);
  return { id: 'constant-stress-patch-tet10', ...compactMesh(mesh, base.elementMaterials, fixedDofs), stages: [{ id: 'mixed-normal-shear', rhs: [...rhs],
    absoluteDisplacement: [...solution.displacements], effectiveStress: solution.effectiveStress, jsSolver: solution.solver, ...integrationFields(solution),
    analyticalDisplacement, analyticalStress: [[10, 20, 30, 4, 5, 6]], analyticalStrain: [[-0.0005, 0.002, 0.0045, 0.002, 0.0025, 0.003]],
  }], analyticalDescription: base.analyticalDescription + ' Quadratic interpolation reproduces the exact affine field.' };
}

function makeTrueQuadraticBenchmark() {
  const mesh = tet10.elevateTet10Mesh({ nodes: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], elements: [[0, 1, 2, 3]], surface: [], bounds: { min: [0, 0, 0], max: [1, 1, 1] } });
  const midpoint = edgeNodes(mesh), material = { E: 5000, nu: 0 }, fixedDofs = [0, 1, 2, 4, 5, 8], rhs = new Float64Array(mesh.nodes.length * 3);
  const volume = 1 / 6, alpha = 0.001, bodyX = -2 * material.E * alpha;
  for (const n of mesh.elements[0].slice(0, 4)) rhs[3 * n] += bodyX * (-volume / 20);
  for (const n of mesh.elements[0].slice(4)) rhs[3 * n] += bodyX * (volume / 5);
  // ux=alpha*x² gives sigmaXX=2E*alpha*x and bodyX=-2E*alpha.
  // Only the oblique face [1,2,3] has nonzero traction. Exact normalized
  // triangle moments int(Ni*x)/area are [1/30,-1/60,-1/60,2/15,1/15,2/15].
  const faceNodes = [1, 2, 3, midpoint(1, 2), midpoint(2, 3), midpoint(3, 1)];
  const moments = [1 / 30, -1 / 60, -1 / 60, 2 / 15, 1 / 15, 2 / 15];
  faceNodes.forEach((n, i) => { rhs[3 * n] += 2 * material.E * alpha * 0.5 * moments[i]; });
  const solution = tet10.solveTet10System(tet10.createTet10System(mesh, material, { fixedDofs }), rhs, { tolerance: 1e-12, maxIterations: 6000 });
  const gaussStress = [0, 1, 2, 3].map(i => [2 * material.E * alpha * (i === 1 ? 0.5854101966249685 : 0.1381966011250105), 0, 0, 0, 0, 0]);
  return { id: 'quadratic-displacement-patch-tet10', ...compactMesh(mesh, [material], fixedDofs), stages: [{ id: 'quadratic-ux', rhs: [...rhs],
    absoluteDisplacement: [...solution.displacements], effectiveStress: solution.effectiveStress, jsSolver: solution.solver, ...integrationFields(solution),
    analyticalDisplacement: mesh.nodes.flatMap(([x]) => [alpha * x * x, 0, 0]), analyticalStress: [[2.5, 0, 0, 0, 0, 0]], analyticalStrain: [[0.0005, 0, 0, 0, 0, 0]], analyticalIntegrationPointStress: [gaussStress],
  }], analyticalDescription: 'True quadratic ux=0.001*x², E=5000 kPa, nu=0, unit tetrahedron, exact body force and linear face traction: mean sigmaXX=2.5 kPa; all four Gauss stresses checked.' };
}

async function makeBank(level, elementType) {
  const project = createAdvancedProject(); project.analysis.mesh = level; project.analysis.elementType = elementType;
  const normalized = normalizeAdvancedProject(project), result = solveAdvancedProject(normalized);
  const materialMap = new Map(normalized.materials.map(m => [m.id, m])), mesh = result.mesh;
  const elementMaterials = mesh.elementMaterialIds.map(id => materialMap.get(id));
  const tets = elementType === 'tet10' ? tet10.createTet10System(mesh, elementMaterials).tetrahedra
    : mesh.elements.map((ids, e) => ({ ids, ...tetraGeometry(ids.map(n => mesh.nodes[n])), material: elementMaterials[e] }));
  const referenceU = flatVectors(result.reference.displacements);
  const stages = [result.reference, ...result.cases].map(stage => {
    const stateProject = { ...normalized, material: normalized.materials[0],
      geometry: { ...normalized.geometry, rockThickness: normalized.geometry.rockThickness * stage.rockFactor },
      loads: { ...normalized.loads, surcharge: normalized.loads.surcharge * stage.surchargeFactor } };
    const rhs = elementType === 'tet10' ? tet10Loads.assembleTet10Forces(stateProject, mesh, stage, tets) : assembleForces(stateProject, mesh, stage, tets);
    const reportedU = flatVectors(stage.displacements);
    const isReference = stage.id === 'reference';
    return { id: stage.id, parentId: stage.parentId || 'reference', rhs: [...rhs],
      absoluteDisplacement: isReference ? reportedU : reportedU.map((u, i) => u + referenceU[i]),
      ...(isReference ? {} : { commonReferenceDisplacement: reportedU, parentDisplacement: flatVectors(stage.phaseDisplacements), parentEffectiveStress: stage.phaseEffectiveStress }),
      effectiveStress: stage.effectiveStress, strain: stage.strain, jsSolver: stage.solver, ...integrationFields(stage) };
  });
  return { id: `s6006-${elementType}-${level}`, ...compactMesh(mesh, elementMaterials, bankFixedDofs(mesh)), stages,
    projectHash: await advancedProjectHash(normalized), project: normalized,
    loadIntegration: 'Shared JS force assembler; only stiffness assembly, solution and stress/strain recovery are independently evaluated in Python.' };
}

const payload = { format: 'riverbank-independent-fem-fixture/1', nodeVersion: process.version,
  banks: [], benchmarks: [makeColumnBenchmark(), makePatchBenchmark()],
};
if (tet10) payload.benchmarks.push(makeQuadraticColumnBenchmark(), makeQuadraticAffineBenchmark(), makeTrueQuadraticBenchmark());
if (!benchmarksOnly) for (const elementType of elementTypes) for (const level of levels) payload.banks.push(await makeBank(level, elementType));
const temp = await mkdtemp(path.join(os.tmpdir(), 's6006-fem-check-'));
try {
  const fixture = path.join(temp, 'fixture.json'); await writeFile(fixture, JSON.stringify(payload));
  const { stdout, stderr } = await execFileAsync(python, [path.join(root, 'scripts/verify-independent-fem.py'), fixture], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  const report = JSON.parse(stdout);
  if (stderr.trim()) process.stderr.write(stderr);
  if (output) { await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, JSON.stringify(report, null, 2) + '\n'); }
  console.log(`Independent Tet4/Tet10 verification: ${report.passed ? 'PASS' : 'FAIL'} · NumPy ${report.runtime.numpy} / SciPy ${report.runtime.scipy}`);
  for (const bank of report.banks) console.log(`${bank.id}: ${bank.nodes} nodes, ${bank.elements} elements, ${bank.stages.length} states · max |du| ${bank.maximumErrors.absoluteDisplacement.maxAbsolute.toExponential(6)} m · max |dStress| ${bank.maximumErrors.effectiveStress.maxAbsolute.toExponential(6)} kPa · all checks ${bank.passed ? 'PASS' : 'FAIL'}`);
  for (const benchmark of report.benchmarks) console.log(`${benchmark.id}: analytical + independent solve ${benchmark.passed ? 'PASS' : 'FAIL'}`);
  if (output) console.log(`Report: ${output}`);
  if (!report.passed) process.exitCode = 1;
} catch (error) {
  if (error.stdout) process.stderr.write(error.stdout);
  if (error.stderr) process.stderr.write(error.stderr);
  throw error;
} finally { await rm(temp, { recursive: true, force: true }); }
