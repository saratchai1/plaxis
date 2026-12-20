import test from 'node:test';
import assert from 'node:assert/strict';
import { tetraGeometry } from '../../web/soil3d/fem.mjs';
import { createAdvancedProject } from '../../web/soil3d/advanced-project.mjs';
import { solveAdvancedProject } from '../../web/soil3d/advanced-fem.mjs';
import { TET10_EDGES, TET10_QUADRATURE, tet10Shape, tet10Gradients, elevateTet10Mesh, tet10Stiffness, createTet10System, solveTet10System } from '../../web/soil3d/tet10.mjs';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

function unitTet() {
  return elevateTet10Mesh({ nodes: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], elements: [[0, 1, 2, 3]],
    surface: [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]].map(nodes => ({ nodes, element: 0, kind: 'top' })),
    bounds: { min: [0, 0, 0], max: [1, 1, 1] }, quality: { volume: 1 / 6 } });
}

function column() {
  const nodes = [];
  for (let y = 0; y <= 2; y++) for (let z = 0; z <= 1; z++) for (let x = 0; x <= 1; x++) nodes.push([x, y, z]);
  const elements = [];
  for (let j = 0; j < 2; j++) {
    const a = j * 4, b = a + 1, c = a + 5, d = a + 4, e = a + 2, f = a + 3, h = a + 6, q = a + 7;
    elements.push(...[[a, b, c, q], [a, c, d, q], [a, d, h, q], [a, h, e, q], [a, e, f, q], [a, f, b, q]]);
  }
  const surface = [[8, 11, 9], [8, 10, 11]].map(nodes => ({ nodes, element: 6, kind: 'top' }));
  return elevateTet10Mesh({ nodes, elements, surface, bounds: { min: [0, 0, 0], max: [1, 2, 1] }, quality: { volume: 2 } });
}

test('Tet10 shape interpolation reproduces nodal, affine and quadratic fields', () => {
  const mesh = unitTet(), points = mesh.nodes;
  const baryNodes = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], ...TET10_EDGES.map(([a, b]) => [0, 1, 2, 3].map(i => i === a || i === b ? 0.5 : 0))];
  baryNodes.forEach((L, i) => tet10Shape(L).forEach((v, j) => close(v, i === j ? 1 : 0, 1e-14)));
  const L = [0.1, 0.2, 0.3, 0.4], N = tet10Shape(L), dN = tet10Gradients(L, tetraGeometry(points.slice(0, 4)).gradients);
  close(N.reduce((a, b) => a + b, 0), 1, 1e-14);
  for (let k = 0; k < 3; k++) close(dN.reduce((s, g) => s + g[k], 0), 0, 1e-14);
  const poly = ([x, y, z]) => 3 + 2 * x - y + 4 * z + 3 * x * x - 2 * x * y + y * z + z * z;
  close(N.reduce((s, w, i) => s + w * poly(points[i]), 0), poly(L.slice(1)), 1e-13);
  const gradient = [2 + 6 * L[1] - 2 * L[2], -1 - 2 * L[1] + L[3], 4 + L[2] + 2 * L[3]];
  for (let a = 0; a < 3; a++) close(dN.reduce((s, g, i) => s + g[a] * poly(points[i]), 0), gradient[a], 1e-13);
});

test('Tet10 stiffness is symmetric, annihilates rigid modes and integrates quadratic bending energy', () => {
  const mesh = unitTet(), E = 2000, nu = 0.25, kappa = 0.003, K = tet10Stiffness(mesh.nodes, E, nu);
  for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) close(K[i][j], K[j][i], 1e-11);
  const rigid = [p => [1, 0, 0], p => [0, 1, 0], p => [0, 0, 1], ([x, y, z]) => [0, -z, y], ([x, y, z]) => [z, 0, -x], ([x, y, z]) => [-y, x, 0]];
  for (const mode of rigid) { const u = mesh.nodes.flatMap(mode); for (const row of K) close(dot(row, u), 0, 1e-10); }
  const u = mesh.nodes.flatMap(([x, y, z]) => [-kappa * x * y, kappa * (x * x + nu * (y * y - z * z)) / 2, nu * kappa * y * z]);
  const energy = K.reduce((sum, row, i) => sum + u[i] * dot(row, u) / 2, 0);
  close(energy, E * kappa * kappa * (1 / 6) / 20, 1e-13);
});

test('quadratic 3D bending under independently integrated linear boundary tractions is exact', () => {
  const mesh = unitTet(), E = 2000, nu = 0.25, kappa = 0.003;
  const fixedDofs = [0, 1, 2, 3 * 1 + 2, 3 * 2, 3 * 2 + 2];
  const system = createTet10System(mesh, { E, nu }, { fixedDofs });
  const rhs = new Float64Array(mesh.nodes.length * 3);
  // sigma_xx = -E*kappa*y; boundary traction has only x component.
  // These exact triangle moments are independent of production quadrature:
  // integral(N_corner_i*y)=A*(2*y_i-y_j-y_k)/60;
  // integral(N_mid_ij*y)=A*(2*y_i+2*y_j+y_k)/15.
  for (const face of mesh.surface) {
    const p = face.nodes.map(n => mesh.nodes[n]), cr = cross(sub(p[1], p[0]), sub(p[2], p[0])), area = Math.hypot(...cr) / 2, nx = cr[0] / (2 * area);
    const y = p.map(v => v[1]);
    const moments = y.map((v, i) => area * (2 * v - y[(i + 1) % 3] - y[(i + 2) % 3]) / 60);
    for (const [i, j, k] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) moments.push(area * (2 * y[i] + 2 * y[j] + y[k]) / 15);
    face.quadraticNodes.forEach((n, i) => { rhs[n * 3] += -E * kappa * nx * moments[i]; });
  }
  const result = solveTet10System(system, rhs, { tolerance: 1e-12 });
  mesh.nodes.forEach(([x, y, z], n) => {
    const exact = [-kappa * x * y, kappa * (x * x + nu * (y * y - z * z)) / 2, nu * kappa * y * z];
    exact.forEach((value, a) => close(result.displacements[3 * n + a], value, 1e-11));
  });
  result.integrationPointStress[0].forEach((s, g) => {
    close(s[0], -E * kappa * result.integrationPointCoordinates[0][g][1], 1e-10);
    for (let a = 1; a < 6; a++) close(s[a], 0, 1e-10);
  });
  close(result.effectiveStress[0][0], -E * kappa / 4, 1e-10);
  close(dot(Array.from(rhs), Array.from(result.displacements)) / 2, E * kappa * kappa / 120, 1e-13);
});

test('two-material quadratic column reproduces exact series compliance at midside nodes', () => {
  const mesh = column(), fixedDofs = mesh.nodes.flatMap((p, n) => p[1] === 0 ? [3 * n, 3 * n + 1, 3 * n + 2] : [3 * n, 3 * n + 2]);
  const system = createTet10System(mesh, mesh.elements.map((_, e) => ({ E: e < 6 ? 1000 : 2000, nu: 0 })), { fixedDofs });
  const rhs = new Float64Array(mesh.nodes.length * 3);
  for (const face of mesh.surface) for (const n of face.quadraticNodes.slice(3)) rhs[3 * n + 1] -= 10 * 0.5 / 3;
  const result = solveTet10System(system, rhs, { tolerance: 1e-12 });
  mesh.nodes.forEach((p, n) => close(result.displacements[3 * n + 1], -10 * Math.min(1, p[1]) / 1000 - 10 * Math.max(0, p[1] - 1) / 2000, 1e-11));
  for (const samples of result.integrationPointStress) for (const stress of samples) close(stress[1], -10, 1e-10);
  close(result.solver.supportReaction[1], 10, 1e-10);
});

test('quadratic simple shear reproduces G and engineering shear at all integration points', () => {
  const mesh = column(), E = 2400, nu = 0.2, G = E / (2 * (1 + nu)), tau = 3;
  const fixedDofs = mesh.nodes.flatMap((p, n) => p[1] === 0 ? [3 * n, 3 * n + 1, 3 * n + 2] : [3 * n + 1, 3 * n + 2]);
  const system = createTet10System(mesh, { E, nu }, { fixedDofs }), rhs = new Float64Array(mesh.nodes.length * 3);
  for (const face of mesh.surface) for (const n of face.quadraticNodes.slice(3)) rhs[3 * n] += tau * 0.5 / 3;
  const result = solveTet10System(system, rhs, { tolerance: 1e-12 });
  mesh.nodes.forEach((p, n) => close(result.displacements[3 * n], tau / G * p[1], 1e-11));
  result.integrationPointStress.forEach((points, e) => points.forEach((s, g) => { close(s[3], tau, 1e-10); close(result.integrationPointStrain[e][g][3], tau / G, 1e-11); }));
});

test('shared midside nodes, face connectivity and curved-geometry rejection are explicit', () => {
  const mesh = column(), map = new Map();
  mesh.elements.forEach(ids => TET10_EDGES.forEach(([a, b], e) => {
    const key = [ids[a], ids[b]].sort((a, b) => a - b).join(',');
    if (map.has(key)) assert.equal(ids[4 + e], map.get(key)); else map.set(key, ids[4 + e]);
  }));
  assert.equal(mesh.nodes.length, mesh.cornerNodeCount + map.size);
  for (const face of mesh.surface) assert.equal(face.quadraticNodes.length, 6);
  const bad = unitTet(); bad.nodes[4][0] += 0.01;
  assert.throws(() => createTet10System(bad, { E: 1000, nu: 0.25 }, { fixedDofs: [0, 1, 2] }), /Curved Tet10/);
});

test('clipped hydrostatic loads cancel effective stress in a partially wet layered Tet10 bank', () => {
  const p = createAdvancedProject(); p.analysis.mesh = 'coarse'; p.analysis.elementType = 'tet10';
  p.geometry.rockThickness = 0; p.loads.surcharge = 0; p.phases = p.phases.slice(0, 1);
  for (const m of p.materials) { m.gammaDry = 0; m.gammaSat = p.water.gammaW; }
  const r = solveAdvancedProject(p);
  assert.equal(r.mesh.elements[0].length, 10);
  for (const vector of r.reference.displacements) for (const u of vector) close(u, 0, 1e-10);
  for (const points of r.reference.integrationPointStress) for (const s of points) for (const v of s) close(v, 0, 1e-8);
  for (let e = 0; e < r.mesh.elements.length; e++) for (let a = 0; a < 6; a++) close(r.reference.effectiveStress[e][a], r.reference.integrationPointStress[e].reduce((sum, s) => sum + s[a], 0) / TET10_QUADRATURE.length, 1e-12);
});

test('Tet10 midpoint check rejects the same curved edge at local and survey coordinates', () => {
  const stiffness = nodes => tet10Stiffness(nodes, 10000, 0.3);
  const local = stiffness(unitTet().nodes);
  for (const offset of [0, 1e6, -1e6]) {
    const nodes = unitTet().nodes.map(([x,y,z]) => [x + offset, y, z]);
    close(stiffness(nodes)[0][0], local[0][0]);
    nodes[4][0] += 0.0005;
    assert.throws(() => stiffness(nodes), /Curved Tet10/);
  }
});
