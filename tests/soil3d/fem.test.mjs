import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultProject } from '../../web/soil3d/project.mjs';
import {
  buildMesh, tetraGeometry, tetraStiffness, elasticityMatrix, createElasticSystem,
  solveElasticSystem, solveSparseSystem, assembleForces, bankFixedDofs, clippedTetraIntegrals,
  principalStresses, mohrCoulombUtilization, solveProject,
} from '../../web/soil3d/fem.mjs';

const close = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const matvec = (a, x) => a.map(row => row.reduce((s, v, i) => s + v * x[i], 0));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

function cubeMesh(height = 2) {
  const nodes = [[0, 0, 0], [1, 0, 0], [1, height, 0], [0, height, 0], [0, 0, 1], [1, 0, 1], [1, height, 1], [0, height, 1]];
  const elements = [[0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6], [0, 5, 1, 6]];
  return { nodes, elements, surface: [{ nodes: [3, 7, 6], element: 2, kind: 'top' }, { nodes: [3, 6, 2], element: 1, kind: 'top' }], bounds: { min: [0, 0, 0], max: [1, height, 1] } };
}

function project() {
  const p = createDefaultProject();
  p.analysis.mesh = 'coarse';
  return p;
}

test('Tet4 stiffness is symmetric and annihilates all rigid-body modes', () => {
  const pts = [[0, 0, 0], [2, 0, 0], [0.3, 3, 0], [0.2, 0.4, 4]], k = tetraStiffness(pts, 20000, 0.3);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) close(k[i][j], k[j][i], 1e-12);
  const modes = [p => [1, 0, 0], p => [0, 1, 0], p => [0, 0, 1],
    ([x, y, z]) => [0, -z, y], ([x, y, z]) => [z, 0, -x], ([x, y, z]) => [-y, x, 0]];
  for (const mode of modes) assert.ok(Math.max(...matvec(k, pts.flatMap(mode)).map(Math.abs)) < 1e-10);
});

test('Affine patch energy equals analytical 3D isotropic strain energy', () => {
  const pts = [[0, 0, 0], [2, 0, 0], [0.3, 3, 0], [0.2, 0.4, 4]];
  const A = [[0.001, 0.002, -0.001], [-0.003, -0.002, 0.004], [0.005, -0.001, 0.003]];
  const u = pts.flatMap(p => A.map((row, i) => dot(row, p) + [0.1, -0.2, 0.3][i]));
  const strain = [A[0][0], A[1][1], A[2][2], A[0][1] + A[1][0], A[1][2] + A[2][1], A[2][0] + A[0][2]];
  const expected = tetraGeometry(pts).volume * dot(strain, matvec(elasticityMatrix(15000, 0.29), strain)) / 2;
  close(dot(u, matvec(tetraStiffness(pts, 15000, 0.29), u)) / 2, expected, 1e-10);
});

test('Constrained compression reproduces analytical modulus, stresses and reactions', () => {
  const mesh = cubeMesh(2), E = 24000, nu = 0.3, q = 80;
  const system = createElasticSystem(mesh, { E, nu });
  const forces = new Float64Array(mesh.nodes.length * 3);
  // Two top triangles each have area 0.5, consistent constant-pressure load.
  for (const face of mesh.surface) for (const node of face.nodes) forces[3 * node + 1] -= q * 0.5 / 3;
  const result = solveElasticSystem(system, forces, { tolerance: 1e-12 });
  const M = E * (1 - nu) / ((1 + nu) * (1 - 2 * nu));
  for (let n = 0; n < mesh.nodes.length; n++) {
    close(result.displacements[3 * n], 0);
    close(result.displacements[3 * n + 2], 0);
    close(result.displacements[3 * n + 1], -q * mesh.nodes[n][1] / M, 1e-12);
  }
  for (const stress of result.effectiveStress) {
    close(stress[1], -q, 1e-12);
    close(stress[0], -q * nu / (1 - nu), 1e-12);
    close(stress[2], -q * nu / (1 - nu), 1e-12);
    for (const shear of stress.slice(3)) close(shear, 0, 1e-12);
  }
  close(result.solver.supportReaction[1], q, 1e-12);
  assert.ok(result.solver.relativeResidual < 1e-12);
  assert.ok(result.solver.reactionBalance < 1e-12);
});

test('Mesh conserves bank volume, includes breakpoints and orients the top outward', () => {
  const p = project(), mesh = buildMesh(p), g = p.geometry;
  const run = (g.crestElevation - g.toeElevation) * g.slopeHV;
  const expected = (g.riverBench * g.foundationDepth + run * (g.foundationDepth + (g.crestElevation - g.toeElevation) / 2) + g.crestWidth * (g.foundationDepth + g.crestElevation - g.toeElevation)) * g.segmentLength;
  let volume = 0;
  for (const tet of mesh.elements) {
    const shape = tetraGeometry(tet.map(i => mesh.nodes[i]));
    assert.ok(shape.signedDeterminant > 0);
    volume += shape.volume;
    for (let axis = 0; axis < 3; axis++) close(shape.gradients.reduce((s, v) => s + v[axis], 0), 0, 1e-12);
  }
  close(volume, expected, 1e-12);
  assert.ok(mesh.nodes.some(p => p[0] === 0));
  assert.ok(mesh.nodes.some(p => p[0] === run));
  for (const face of mesh.surface.filter(face => face.kind === 'top')) {
    const [a, b, c] = face.nodes.map(i => mesh.nodes[i]);
    const normalY = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    assert.ok(normalY > 0);
  }
});

test('Clipped tetra moments equal exact one-corner water-volume solution', () => {
  // Unit right tetra, y >= 0, cutting at y=h. Cross-sectional area is (1-y)^2/2.
  const pts = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const h of [0, 0.12, 0.37, 0.5, 0.93, 1]) {
    const actual = clippedTetraIntegrals(pts, h);
    const expectedV = (1 - (1 - h) ** 3) / 6;
    const expectedHead = h * h / 4 - h ** 3 / 6 + h ** 4 / 24;
    close(actual.volume, expectedV, 1e-12);
    close(actual.shapeIntegrals.reduce((a, b) => a + b, 0), expectedV, 1e-12);
    close(actual.headIntegral, expectedHead, 1e-12);
    assert.ok(actual.shapeIntegrals.every(v => v >= -1e-14));
  }
});

test('Exact hydrostatic cancellation includes cut tetrahedra, slopes and a partial waterline', () => {
  const p = project();
  p.geometry.rockThickness = 0; p.loads.surcharge = 0;
  p.material.gammaDry = 0; p.material.gammaSat = p.water.gammaW;
  const mesh = buildMesh(p), fixed = new Set(bankFixedDofs(mesh));
  // A skeleton with zero effective unit weight is in free-DOF equilibrium under
  // its own water weight. This independently exercises the signs and cut loads.
  for (const head of [70, 78, 80.173, 88, 94.763, 101, 110]) {
    const force = assembleForces(p, mesh, { riverLevel: head, groundwaterLevel: head, includeSurcharge: false });
    const maxResidual = Math.max(...Array.from(force, (v, i) => fixed.has(i) ? 0 : Math.abs(v)));
    assert.ok(maxResidual < 1e-8, `hydrostatic free-force residual ${maxResidual} at head ${head}`);
  }
});

test('Clipped finite 3D surcharge preserves the exact plan-area load resultant', () => {
  const p = project();
  p.loads.surcharge = 13.7; p.loads.surchargeWidth = 5.17; p.loads.surchargeOffset = 1.23; p.loads.surchargeLength = 7.13;
  const mesh = buildMesh(p), state = { riverLevel: 94.321, groundwaterLevel: 97.135 };
  const withLoad = assembleForces(p, mesh, { ...state, includeSurcharge: true });
  const without = assembleForces(p, mesh, { ...state, includeSurcharge: false });
  const resultant = [0, 0, 0];
  for (let i = 0; i < withLoad.length; i++) resultant[i % 3] += withLoad[i] - without[i];
  close(resultant[0], 0, 1e-10); close(resultant[2], 0, 1e-10);
  close(resultant[1], -p.loads.surcharge * p.loads.surchargeWidth * p.loads.surchargeLength, 1e-11);
});

test('Rock slope load uses actual face area and submerged effective weight exactly once', () => {
  const p = project(), mesh = buildMesh(p), g = p.geometry;
  const area = Math.hypot(g.crestElevation - g.toeElevation, (g.crestElevation - g.toeElevation) * g.slopeHV) * g.segmentLength;
  for (const head of [70, 110]) {
    const noRock = structuredClone(p); noRock.geometry.rockThickness = 0;
    const state = { riverLevel: head, groundwaterLevel: head, includeSurcharge: false };
    const a = assembleForces(p, mesh, state), b = assembleForces(noRock, mesh, state);
    const diff = a.reduce((s, v, i) => s + (i % 3 === 1 ? v - b[i] : 0), 0);
    const gamma = p.loads.rockUnitWeight - (head > g.crestElevation ? p.water.gammaW : 0);
    close(diff, -area * g.rockThickness * gamma, 1e-11);
  }
});

test('Eigenvalues and local Mohr-Coulomb screening do not disguise tensile states', () => {
  const eig = principalStresses([-100, -60, -100, 0, 0, 20]);
  close(eig[0], -120); close(eig[1], -80); close(eig[2], -60);
  const material = { c: 5, phi: 30 };
  const value = mohrCoulombUtilization([-100, -40, -60, 0, 0, 0], material);
  close(value.ratio, 30 / (5 * Math.cos(Math.PI / 6) + 70 * Math.sin(Math.PI / 6)));
  assert.equal(value.tension, false);
  const tensile = mohrCoulombUtilization([-100, 2, -60, 0, 0, 0], material);
  assert.equal(tensile.tension, true); assert.equal(tensile.ratio, null);
  assert.equal(mohrCoulombUtilization([0, 0, 0, 0, 0, 0], { c: 0, phi: 0 }).ratio, null);
});

test('Iteration exhaustion is explicit, without a completed pseudo-result', () => {
  const p = project(); p.analysis.maxIterations = 1;
  assert.throws(() => solveProject(p), /did not converge/);
  assert.throws(() => tetraGeometry([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]]), /Degenerate/);
});

test('Reference-equivalent case has zero incremental motion and absolute effective stress', () => {
  const p = project(); p.loads.surcharge = 0; p.scenarios = [p.scenarios[0]];
  const result = solveProject(p), output = result.cases[0];
  close(output.summary.maxDisplacementMm, 0, 1e-12);
  assert.deepEqual(output.effectiveStress, result.reference.effectiveStress);
  assert.ok(result.reference.summary.maxDisplacementMm > 0);
  assert.ok(Math.max(...output.effectiveStress.flat().map(Math.abs)) > 10);
  assert.equal(output.solver.iterations, 0);
});

test('Default solve is three-dimensional, converged and keeps tensile exclusions visible', () => {
  const p = project(), progress = [], result = solveProject(p, { onProgress: item => progress.push(item) });
  assert.equal(result.cases.length, 4);
  assert.equal(result.cases[0].displacements.length, result.mesh.nodes.length);
  assert.ok(result.cases[0].displacements.some(u => Math.abs(u[2]) > 1e-7), 'finite patch should produce longitudinal displacement');
  for (const item of [result.reference, ...result.cases]) {
    assert.equal(item.solver.converged, true);
    assert.ok(item.solver.relativeResidual <= p.analysis.tolerance);
    assert.ok(item.solver.reactionBalance < 1e-7);
    assert.ok(item.effectiveStress.flat().every(Number.isFinite));
  }
  const drawdown = result.cases.find(item => item.id === 'drawdown');
  assert.ok(drawdown.summary.tensionElements > 0);
  assert.ok(drawdown.summary.excludedElements >= drawdown.summary.tensionElements);
  assert.equal(drawdown.utilization.filter(v => v === null).length, drawdown.summary.excludedElements);
  assert.ok(drawdown.warnings.some(message => message.includes('tensile')));
  assert.ok(Number.isFinite(drawdown.summary.maxStrainMagnitude));
  assert.ok(progress.every(item => typeof item.message === 'string' && item.percent >= 0 && item.percent <= 100));
  assert.equal(progress.at(-1).percent, 100);
});

test('Uniform elastic stiffness scaling halves displacement without changing stress', () => {
  const a = project(); a.scenarios = [a.scenarios[0]];
  const b = structuredClone(a); b.material.E *= 2;
  const ra = solveProject(a).cases[0], rb = solveProject(b).cases[0];
  close(rb.summary.maxDisplacementMm, ra.summary.maxDisplacementMm / 2, 1e-7);
  for (let i = 0; i < ra.effectiveStress.length; i++) for (let j = 0; j < 6; j++) close(rb.effectiveStress[i][j], ra.effectiveStress[i][j], 1e-7);
});

test('Geometry and water datum shifts preserve the physical solution', () => {
  const p = project(); p.scenarios = [p.scenarios[0]]; p.analysis.tolerance = 1e-10;
  const shifted = structuredClone(p), offset = 1000;
  shifted.geometry.toeElevation += offset; shifted.geometry.crestElevation += offset;
  shifted.water.referenceRiver += offset; shifted.water.referenceGround += offset;
  shifted.scenarios.forEach(s => { s.riverLevel += offset; s.groundwaterLevel += offset; });
  const a = solveProject(p), b = solveProject(shifted);
  close(a.cases[0].summary.maxDisplacementMm, b.cases[0].summary.maxDisplacementMm, 1e-7);
  for (let i = 0; i < a.cases[0].effectiveStress.length; i++) for (let j = 0; j < 6; j++) close(a.cases[0].effectiveStress[i][j], b.cases[0].effectiveStress[i][j], 1e-7);
});

test('Water above the crest remains a finite equilibrium case', () => {
  const p = project(); p.scenarios = [{ id: 'flooded', label: 'above crest', riverLevel: 111, groundwaterLevel: 111 }];
  const result = solveProject(p).cases[0];
  assert.ok(Number.isFinite(result.summary.maxDisplacementMm));
  assert.equal(result.solver.converged, true);
  assert.ok(result.solver.reactionBalance < 1e-7);
});

test('Large elastic strains remain a visible applicability diagnostic, never design approval', () => {
  const p = project(); p.material.E = 100; p.scenarios = [p.scenarios[0]];
  const result = solveProject(p).cases[0];
  assert.ok(result.summary.maxStrainMagnitude > 0.01);
  assert.ok(result.warnings.some(message => message.includes('strain-tensor norm exceeds 1%')));
  assert.equal(result.solver.converged, true);
  assert.equal('designPassed' in result, false);
});

test('PCG checks initial vectors before accepting a zero residual', () => {
  const system = { rowPtr: [0, 1], colIndex: [0], values: [1], diagonal: [1] };
  for (const initial of [[1, NaN], [], [Infinity], ['1'], [null]]) {
    assert.throws(() => solveSparseSystem(system, [1], { initial }), /initial displacement/);
  }
  assert.equal(solveSparseSystem(system, [1], { initial: [1] }).iterations, 0);
  const mesh = cubeMesh(), bank = createElasticSystem(mesh, { E: 10000, nu: 0.3 });
  const f = new Float64Array(3 * mesh.nodes.length), initial = f.slice();
  initial[bank.fixed.indexOf(1)] = NaN;
  assert.throws(() => solveElasticSystem(bank, f, { initial }), /initial displacement/);
});
