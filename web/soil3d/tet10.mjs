/** Ten-node, straight-sided quadratic tetrahedra with exact degree-two
 * elastic stiffness integration. Coordinates/units match the Tet4 engine.
 * Volume node ordering: corners 0,1,2,3, then edges 01,12,02,03,13,23.
 */
import { tetraGeometry, bankFixedDofs, solveSparseSystem } from './fem.mjs';

export const TET10_EDGES = Object.freeze([[0, 1], [1, 2], [0, 2], [0, 3], [1, 3], [2, 3]].map(Object.freeze));
const A = (5 + 3 * Math.sqrt(5)) / 20, B = (5 - Math.sqrt(5)) / 20;
export const TET10_QUADRATURE = Object.freeze([0, 1, 2, 3].map(i => Object.freeze({ bary: Object.freeze([0, 1, 2, 3].map(j => i === j ? A : B)), weight: 0.25 })));

export function tet10Shape(L) {
  if (!L || L.length !== 4 || !L.every(Number.isFinite)) throw new Error('Tet10 needs four finite barycentric coordinates.');
  return [...L.map(v => v * (2 * v - 1)), ...TET10_EDGES.map(([a, b]) => 4 * L[a] * L[b])];
}

export function tet10Gradients(L, cornerGradients) {
  if (!L || L.length !== 4 || !L.every(Number.isFinite) || cornerGradients.length !== 4) throw new Error('Invalid Tet10 shape-gradient input.');
  return [...L.map((v, i) => cornerGradients[i].map(g => (4 * v - 1) * g)),
    ...TET10_EDGES.map(([a, b]) => [0, 1, 2].map(k => 4 * (L[b] * cornerGradients[a][k] + L[a] * cornerGradients[b][k])))];
}

/** One midpoint per shared corner edge; geometry remains exactly straight. */
export function elevateTet10Mesh(mesh) {
  if (!Array.isArray(mesh.nodes) || !Array.isArray(mesh.elements) || mesh.elements.some(e => e.length !== 4)) throw new Error('Tet10 elevation requires a four-node corner mesh.');
  const nodes = mesh.nodes.map(p => [...p]), edges = new Map();
  const key = (a, b) => a < b ? `${a},${b}` : `${b},${a}`;
  function midpoint(a, b) {
    const id = key(a, b);
    if (!edges.has(id)) { edges.set(id, nodes.length); nodes.push(nodes[a].map((v, k) => (v + nodes[b][k]) / 2)); }
    return edges.get(id);
  }
  const cornerElements = mesh.elements.map(e => [...e]);
  const elements = cornerElements.map(ids => [...ids, ...TET10_EDGES.map(([a, b]) => midpoint(ids[a], ids[b]))]);
  const surface = mesh.surface.map(face => {
    const [a, b, c] = face.nodes;
    return { ...face, nodes: [...face.nodes], quadraticNodes: [a, b, c, midpoint(a, b), midpoint(b, c), midpoint(c, a)] };
  });
  return { ...mesh, nodes, elements, surface, cornerElements, elementType: 'tet10', interpolationOrder: 2,
    cornerNodeCount: mesh.nodes.length, midsideNodeCount: nodes.length - mesh.nodes.length,
    quality: { ...mesh.quality, straightSided: true, sharedMidsideNodes: true } };
}

function constants(material) {
  const { E, nu } = material || {};
  if (!(typeof E === 'number' && Number.isFinite(E) && E > 0 && typeof nu === 'number' && Number.isFinite(nu) && nu > -1 && nu < 0.499)) throw new Error('Invalid Tet10 elastic material.');
  return { lambda: E * nu / ((1 + nu) * (1 - 2 * nu)), mu: E / (2 * (1 + nu)) };
}

function geometry(points) {
  if (points.length !== 10 || points.some(p => p.length !== 3 || !p.every(Number.isFinite))) throw new Error('Tet10 requires ten finite 3D nodes.');
  const g = tetraGeometry(points.slice(0, 4));
  TET10_EDGES.forEach(([a, b], i) => {
    // A survey datum may be many orders of magnitude larger than a local edge.
    const length = Math.hypot(...points[a].map((v, k) => v - points[b][k]));
    for (let k = 0; k < 3; k++) {
      const u = points[a][k], v = points[b][k];
      const roundoff = 8 * Number.EPSILON * Math.max(Math.abs(u), Math.abs(v));
      if (Math.abs(points[4 + i][k] - (u + v) / 2) > 1e-9 * length + roundoff) throw new Error('Curved Tet10 geometry is not supported; midside nodes must be exact edge midpoints.');
    }
  });
  return { ...g, cornerGradients: g.gradients,
    quadrature: TET10_QUADRATURE.map(q => ({ bary: [...q.bary], weight: q.weight,
      point: [0, 1, 2].map(k => q.bary.reduce((s, w, i) => s + w * points[i][k], 0)),
      gradients: tet10Gradients(q.bary, g.gradients) })) };
}

function localStiffness(tet, lambda, mu) {
  const matrix = new Float64Array(900);
  for (const q of tet.quadrature) {
    const weight = tet.volume * q.weight;
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
      const gi = q.gradients[i], gj = q.gradients[j], d = gi[0] * gj[0] + gi[1] * gj[1] + gi[2] * gj[2];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) matrix[(3 * i + a) * 30 + 3 * j + b] += weight * (lambda * gi[a] * gj[b] + mu * ((a === b ? d : 0) + gi[b] * gj[a]));
    }
  }
  return matrix;
}

export function tet10Stiffness(points, E, nu) {
  const { lambda, mu } = constants({ E, nu }), matrix = localStiffness(geometry(points), lambda, mu);
  return Array.from({ length: 30 }, (_, i) => Array.from(matrix.subarray(i * 30, (i + 1) * 30)));
}

/** Assemble heterogeneous quadratic elasticity into the same reduced CSR form. */
export function createTet10System(mesh, material, { fixedDofs = bankFixedDofs(mesh), onProgress } = {}) {
  const materials = Array.isArray(material) ? material : mesh.elements.map(() => material);
  if (materials.length !== mesh.elements.length) throw new Error('One material is required per Tet10 element.');
  const ndof = mesh.nodes.length * 3, fixed = new Uint8Array(ndof);
  for (const dof of fixedDofs) { if (!Number.isInteger(dof) || dof < 0 || dof >= ndof) throw new Error('Invalid constrained degree of freedom.'); fixed[dof] = 1; }
  const freeMap = new Int32Array(ndof).fill(-1), freeDofs = [];
  for (let i = 0; i < ndof; i++) if (!fixed[i]) { freeMap[i] = freeDofs.length; freeDofs.push(i); }
  if (!freeDofs.length) throw new Error('The model has no free degrees of freedom.');
  const rows = Array.from({ length: freeDofs.length }, () => new Map());
  const tetrahedra = mesh.elements.map((ids, e) => {
    const material = materials[e], { lambda, mu } = constants(material), g = geometry(ids.map(n => mesh.nodes[n]));
    const tet = { ids, cornerIds: ids.slice(0, 4), ...g, lambda, mu, material };
    const k = localStiffness(tet, lambda, mu);
    for (let i = 0; i < 10; i++) for (let a = 0; a < 3; a++) {
      const rowIndex = freeMap[3 * ids[i] + a]; if (rowIndex < 0) continue;
      const row = rows[rowIndex], offset = (3 * i + a) * 30;
      for (let j = 0; j < 10; j++) for (let b = 0; b < 3; b++) {
        const col = freeMap[3 * ids[j] + b], value = k[offset + 3 * j + b];
        if (col >= 0 && value !== 0) row.set(col, (row.get(col) || 0) + value);
      }
    }
    if (onProgress && e % 250 === 0) onProgress(e / mesh.elements.length);
    return tet;
  });
  const rowPtr = new Int32Array(rows.length + 1);
  rows.forEach((row, i) => { rowPtr[i + 1] = rowPtr[i] + row.size; });
  const colIndex = new Int32Array(rowPtr.at(-1)), values = new Float64Array(colIndex.length), diagonal = new Float64Array(rows.length);
  rows.forEach((row, i) => {
    const columns = [...row.keys()].sort((a, b) => a - b);
    columns.forEach((col, j) => { const at = rowPtr[i] + j; colIndex[at] = col; values[at] = row.get(col); });
    diagonal[i] = row.get(i);
    if (!(Number.isFinite(diagonal[i]) && diagonal[i] > 0)) throw new Error('Invalid Tet10 stiffness diagonal.');
  });
  return { mesh, tetrahedra, fixed, freeMap, freeDofs, rowPtr, colIndex, values, diagonal, elementType: 'tet10' };
}

function strainAt(ids, gradients, u) {
  const h = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (let i = 0; i < ids.length; i++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) h[a][b] += u[3 * ids[i] + a] * gradients[i][b];
  return [h[0][0], h[1][1], h[2][2], h[0][1] + h[1][0], h[1][2] + h[2][1], h[2][0] + h[0][2]];
}

function stressAt(strain, lambda, mu) {
  const t = lambda * (strain[0] + strain[1] + strain[2]);
  return strain.map((v, i) => i < 3 ? t + 2 * mu * v : mu * v);
}

/** Equilibrated quadratic displacement field, four Gauss stresses and reactions. */
export function solveTet10System(system, forces, { initial, tolerance = 1e-8, maxIterations = 4000, onProgress } = {}) {
  const ndof = system.mesh.nodes.length * 3;
  if (forces.length !== ndof || [...forces].some(v => !Number.isFinite(v))) throw new Error('Invalid Tet10 full force vector.');
  if (initial && (initial.length !== ndof || [...initial].some(v => !Number.isFinite(v)))) throw new Error('Invalid Tet10 initial displacement vector.');
  const b = Float64Array.from(system.freeDofs, dof => forces[dof]);
  const reduced = solveSparseSystem(system, b, { initial: initial ? Float64Array.from(system.freeDofs, dof => initial[dof]) : null, tolerance, maxIterations, onProgress });
  const displacements = new Float64Array(ndof), internal = new Float64Array(ndof);
  system.freeDofs.forEach((dof, i) => { displacements[dof] = reduced.x[i]; });
  const effectiveStress = [], strain = [], integrationPointStress = [], integrationPointStrain = [], integrationPointCoordinates = [];
  for (const tet of system.tetrahedra) {
    const stresses = [], strains = [], coordinates = [], averageStress = Array(6).fill(0), averageStrain = Array(6).fill(0);
    for (const q of tet.quadrature) {
      const e = strainAt(tet.ids, q.gradients, displacements), s = stressAt(e, tet.lambda, tet.mu);
      strains.push(e); stresses.push(s); coordinates.push(q.point);
      for (let a = 0; a < 6; a++) { averageStress[a] += s[a] * q.weight; averageStrain[a] += e[a] * q.weight; }
      for (let i = 0; i < 10; i++) {
        const g = q.gradients[i], offset = 3 * tet.ids[i], weight = tet.volume * q.weight;
        internal[offset] += weight * (g[0] * s[0] + g[1] * s[3] + g[2] * s[5]);
        internal[offset + 1] += weight * (g[0] * s[3] + g[1] * s[1] + g[2] * s[4]);
        internal[offset + 2] += weight * (g[0] * s[5] + g[1] * s[4] + g[2] * s[2]);
      }
    }
    effectiveStress.push(averageStress); strain.push(averageStrain);
    integrationPointStress.push(stresses); integrationPointStrain.push(strains); integrationPointCoordinates.push(coordinates);
  }
  const externalForce = [0, 0, 0], supportReaction = [0, 0, 0];
  for (let i = 0; i < ndof; i++) { externalForce[i % 3] += forces[i]; if (system.fixed[i]) supportReaction[i % 3] += internal[i] - forces[i]; }
  const balanceResidual = externalForce.map((v, i) => v + supportReaction[i]);
  const reactionBalance = Math.hypot(...balanceResidual) / Math.max(1, Math.hypot(...externalForce), Math.hypot(...supportReaction));
  if (![...displacements, ...effectiveStress.flat(), reactionBalance].every(Number.isFinite)) throw new Error('Nonfinite Tet10 result.');
  return { displacements, effectiveStress, strain, integrationPointStress, integrationPointStrain, integrationPointCoordinates,
    stressSampling: 'Four-point Gauss stresses; element fields are volume averages. Quadratic nodal displacements are not stress-extrapolated values.',
    solver: { converged: true, iterations: reduced.iterations, relativeResidual: reduced.relativeResidual, reactionBalance,
      externalForce, supportReaction, balanceResidual,
      warnings: reactionBalance > Math.max(1e-6, tolerance * 100) ? ['Global reaction balance warrants closer numerical review.'] : [] } };
}
