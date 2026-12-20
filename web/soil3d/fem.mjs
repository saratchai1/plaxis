/**
 * GeoFlow Soil3D — small-strain, isotropic, drained linear-elastic Tet4 FEM.
 * Coordinates: x = cross-section, y = elevation, z = longitudinal distance.
 * Units: m, kN, kPa. Stress convention: tension positive; shear is xy,yz,zx.
 *
 * This is an independent elastic screening solver, not a PLAXIS implementation.
 * Effective-stress equilibrium uses TOTAL soil unit weight, +integral(B' u I),
 * and external hydrostatic traction -p n. Soil buoyancy is not applied twice.
 * Waterline cuts and surface patches are integrated by geometric clipping.
 */

export const ENGINE_VERSION = '0.2.0';
const EPS = 1e-10;
const LEVELS = { coarse: [12, 6, 4], standard: [18, 8, 5], fine: [24, 12, 6] };
const FACES = [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]];
const EDGES = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
const TRI_QUAD = [[2 / 3, 1 / 6, 1 / 6], [1 / 6, 2 / 3, 1 / 6], [1 / 6, 1 / 6, 2 / 3]];

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} must be finite.`);
  return value;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = a => Math.hypot(a[0], a[1], a[2]);
const determinant = (a, b, c) => dot3(a, cross(b, c));
const lerpVertex = (a, b, t) => ({ p: a.p.map((x, i) => x + t * (b.p[i] - x)), n: a.n.map((x, i) => x + t * (b.n[i] - x)) });

function materialConstants(material) {
  const E = finite(material.E, 'E'), nu = finite(material.nu, 'nu');
  if (!(E > 0 && nu > -1 && nu < 0.499)) throw new Error('Elasticity requires E > 0 and -1 < nu < 0.499.');
  return { lambda: E * nu / ((1 + nu) * (1 - 2 * nu)), mu: E / (2 * (1 + nu)) };
}

/** Constant shape-function gradients for a physical tetrahedron. */
export function tetraGeometry(points) {
  if (points.length !== 4) throw new Error('A Tet4 requires four nodes.');
  const a = sub(points[1], points[0]), b = sub(points[2], points[0]), c = sub(points[3], points[0]);
  const det = determinant(a, b, c);
  const scale = Math.max(norm3(a), norm3(b), norm3(c));
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-13 * scale ** 3) throw new Error('Degenerate tetrahedron: cannot form elastic stiffness.');
  const g1 = cross(b, c).map(v => v / det), g2 = cross(c, a).map(v => v / det), g3 = cross(a, b).map(v => v / det);
  const g0 = g1.map((v, i) => -v - g2[i] - g3[i]);
  return { volume: Math.abs(det) / 6, signedDeterminant: det, gradients: [g0, g1, g2, g3] };
}

/** Engineering-shear constitutive matrix for [exx,eyy,ezz,gxy,gyz,gzx]. */
export function elasticityMatrix(E, nu) {
  const { lambda, mu } = materialConstants({ E, nu });
  return Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) =>
    i < 3 && j < 3 ? lambda + (i === j ? 2 * mu : 0) : i === j ? mu : 0));
}

export function tetraStiffness(points, E, nu) {
  const { volume, gradients } = tetraGeometry(points), { lambda, mu } = materialConstants({ E, nu });
  const matrix = Array.from({ length: 12 }, () => Array(12).fill(0));
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const gi = gradients[i], gj = gradients[j], d = dot3(gi, gj);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++)
      matrix[3 * i + a][3 * j + b] = volume * (lambda * gi[a] * gj[b] + mu * ((a === b ? d : 0) + gi[b] * gj[a]));
  }
  return matrix;
}

function allocateIntervals(lengths, count) {
  const total = lengths.reduce((a, b) => a + b, 0);
  const raw = lengths.map(v => 1 + (count - lengths.length) * v / total);
  const allocated = raw.map(Math.floor);
  const order = raw.map((v, i) => ({ i, r: v - allocated[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let i = 0, remaining = count - allocated.reduce((a, b) => a + b, 0); i < remaining; i++) allocated[order[i].i]++;
  return allocated;
}

/** Structured bank with a conforming six-tetrahedron split of every cell. */
export function buildMesh(project) {
  const g = project.geometry, dims = LEVELS[project.analysis?.mesh || 'standard'];
  if (!dims) throw new Error('Unknown mesh level.');
  const [nx, ny, nz] = dims;
  for (const key of ['toeElevation', 'crestElevation', 'slopeHV', 'riverBench', 'crestWidth', 'foundationDepth', 'segmentLength']) finite(g[key], `geometry.${key}`);
  const rise = g.crestElevation - g.toeElevation, run = rise * g.slopeHV;
  if (!(rise > 0 && run > 0 && g.riverBench > 0 && g.crestWidth > 0 && g.foundationDepth > 0 && g.segmentLength > 0)) throw new Error('Bank geometry must have positive dimensions and crest above toe.');
  const base = g.toeElevation - g.foundationDepth;
  const breaks = [-g.riverBench, 0, run, run + g.crestWidth];
  const counts = allocateIntervals([g.riverBench, run, g.crestWidth], nx);
  const xs = [breaks[0]];
  for (let s = 0; s < 3; s++) for (let i = 1; i <= counts[s]; i++) xs.push(breaks[s] + (breaks[s + 1] - breaks[s]) * i / counts[s]);
  const nodes = [], coordinates = [];
  const index = (i, j, k) => (i * (ny + 1) + j) * (nz + 1) + k;
  for (let i = 0; i <= nx; i++) {
    const top = xs[i] <= 0 ? g.toeElevation : xs[i] >= run ? g.crestElevation : g.toeElevation + xs[i] / g.slopeHV;
    for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
      nodes.push([xs[i], base + (top - base) * j / ny, g.segmentLength * k / nz]);
      coordinates.push([i, j, k]);
    }
  }
  const elements = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const a = index(i, j, k), b = index(i + 1, j, k), c = index(i + 1, j + 1, k), d = index(i, j + 1, k);
    const e = index(i, j, k + 1), f = index(i + 1, j, k + 1), h = index(i, j + 1, k + 1), q = index(i + 1, j + 1, k + 1);
    for (const tet of [[a, b, c, q], [a, c, d, q], [a, d, h, q], [a, h, e, q], [a, e, f, q], [a, f, b, q]]) {
      if (tetraGeometry(tet.map(n => nodes[n])).signedDeterminant < 0) [tet[1], tet[2]] = [tet[2], tet[1]];
      elements.push(tet);
    }
  }
  const faces = new Map();
  elements.forEach((tet, element) => {
    FACES.forEach((face, opposite) => {
      const ids = face.map(i => tet[i]), key = [...ids].sort((a, b) => a - b).join(',');
      if (faces.has(key)) { faces.delete(key); return; }
      const p = ids.map(n => nodes[n]);
      if (dot3(cross(sub(p[1], p[0]), sub(p[2], p[0])), sub(nodes[tet[opposite]], p[0])) > 0) [ids[1], ids[2]] = [ids[2], ids[1]];
      faces.set(key, { nodes: ids, element });
    });
  });
  const surface = [...faces.values()].map(face => {
    const ijk = face.nodes.map(n => coordinates[n]);
    const kind = ijk.every(p => p[1] === ny) ? 'top' : ijk.every(p => p[1] === 0) ? 'bottom' :
      ijk.every(p => p[0] === 0) || ijk.every(p => p[0] === nx) ? 'side' : 'end';
    return { ...face, kind };
  });
  return { nodes, elements, surface, bounds: { min: [-g.riverBench, base, 0], max: [run + g.crestWidth, g.crestElevation, g.segmentLength] } };
}

function near(a, b, scale) { return Math.abs(a - b) <= Math.max(1, scale) * 1e-9; }

/** Global zero-displacement DOF indices for the bank's rollers and fixed base. */
export function bankFixedDofs(mesh) {
  const fixed = [], lo = mesh.bounds.min, hi = mesh.bounds.max, scale = Math.max(...hi.map((v, i) => v - lo[i]));
  mesh.nodes.forEach((p, node) => {
    const bottom = near(p[1], lo[1], scale);
    if (bottom || near(p[0], lo[0], scale) || near(p[0], hi[0], scale)) fixed.push(3 * node);
    if (bottom) fixed.push(3 * node + 1);
    if (bottom || near(p[2], lo[2], scale) || near(p[2], hi[2], scale)) fixed.push(3 * node + 2);
  });
  return fixed;
}

/** Assemble reduced symmetric stiffness into CSR; no external numeric library. */
export function createElasticSystem(mesh, material, { fixedDofs = bankFixedDofs(mesh), onProgress } = {}) {
  // An optional array supplies one constitutive material per element. Keeping
  // the homogeneous path unchanged preserves the original solver's results.
  const elementMaterials = Array.isArray(material) ? material : null;
  if (elementMaterials && elementMaterials.length !== mesh.elements.length) throw new Error('One material is required per tetrahedron.');
  const { lambda, mu } = materialConstants(elementMaterials ? elementMaterials[0] : material), ndof = mesh.nodes.length * 3;
  const fixed = new Uint8Array(ndof);
  for (const dof of fixedDofs) {
    if (!Number.isInteger(dof) || dof < 0 || dof >= ndof) throw new Error('Invalid constrained degree of freedom.');
    fixed[dof] = 1;
  }
  const freeMap = new Int32Array(ndof).fill(-1), freeDofs = [];
  for (let i = 0; i < ndof; i++) if (!fixed[i]) { freeMap[i] = freeDofs.length; freeDofs.push(i); }
  if (!freeDofs.length) throw new Error('The model has no free degrees of freedom.');
  const rows = Array.from({ length: freeDofs.length }, () => new Map());
  const tetrahedra = mesh.elements.map((ids, e) => {
    const geometry = tetraGeometry(ids.map(i => mesh.nodes[i]));
    const { volume, gradients } = geometry;
    const { lambda: elementLambda, mu: elementMu } = elementMaterials ? materialConstants(elementMaterials[e]) : { lambda, mu };
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const gi = gradients[i], gj = gradients[j], d = dot3(gi, gj);
      for (let a = 0; a < 3; a++) {
        const rowIndex = freeMap[3 * ids[i] + a];
        if (rowIndex < 0) continue;
        const row = rows[rowIndex];
        for (let b = 0; b < 3; b++) {
          const col = freeMap[3 * ids[j] + b];
          if (col < 0) continue;
          const value = volume * (elementLambda * gi[a] * gj[b] + elementMu * ((a === b ? d : 0) + gi[b] * gj[a]));
          row.set(col, (row.get(col) || 0) + value);
        }
      }
    }
    if (onProgress && e % 1000 === 0) onProgress(e / mesh.elements.length);
    return { ids, ...geometry, ...(elementMaterials ? { material: elementMaterials[e], lambda: elementLambda, mu: elementMu } : {}) };
  });
  const rowPtr = new Int32Array(rows.length + 1);
  rows.forEach((row, i) => { rowPtr[i + 1] = rowPtr[i] + row.size; });
  const colIndex = new Int32Array(rowPtr[rows.length]), values = new Float64Array(colIndex.length), diagonal = new Float64Array(rows.length);
  rows.forEach((row, i) => {
    const columns = [...row.keys()].sort((a, b) => a - b);
    columns.forEach((col, j) => { colIndex[rowPtr[i] + j] = col; values[rowPtr[i] + j] = row.get(col); });
    diagonal[i] = row.get(i);
    if (!(diagonal[i] > 0 && Number.isFinite(diagonal[i]))) throw new Error('Nonpositive stiffness diagonal: check material, mesh and supports.');
  });
  return { mesh, material: elementMaterials ? null : { ...material }, lambda, mu, fixed, freeMap, freeDofs, tetrahedra, rowPtr, colIndex, values, diagonal };
}

function multiply(system, x, out = new Float64Array(x.length)) {
  const { rowPtr, colIndex, values } = system;
  for (let i = 0; i < x.length; i++) {
    let sum = 0;
    for (let j = rowPtr[i]; j < rowPtr[i + 1]; j++) sum += values[j] * x[colIndex[j]];
    out[i] = sum;
  }
  return out;
}
function dot(a, b) { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; }

function pcg(system, b, { initial, tolerance, maxIterations, onProgress }) {
  if (initial != null && (initial.length !== b.length || !Array.from(initial).every(Number.isFinite))) {
    throw new Error('Invalid reduced initial displacement vector.');
  }
  const n = b.length, x = initial ? Float64Array.from(initial) : new Float64Array(n);
  const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), ap = new Float64Array(n);
  const bNorm = Math.sqrt(dot(b, b));
  if (!Number.isFinite(bNorm)) throw new Error('Nonfinite assembled load vector.');
  const scale = bNorm || 1;
  const residual = () => { multiply(system, x, ap); for (let i = 0; i < n; i++) r[i] = b[i] - ap[i]; return Math.sqrt(dot(r, r)) / scale; };
  let relativeResidual = residual();
  if (relativeResidual <= tolerance) return { x, iterations: 0, relativeResidual, converged: true };
  for (let i = 0; i < n; i++) p[i] = z[i] = r[i] / system.diagonal[i];
  let rz = dot(r, z);
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    multiply(system, p, ap);
    const denominator = dot(p, ap);
    if (!(denominator > 0 && Number.isFinite(denominator) && Number.isFinite(rz))) throw new Error('Elastic solve lost positive definiteness; check supports and mesh.');
    const alpha = rz / denominator;
    for (let i = 0; i < n; i++) { x[i] += alpha * p[i]; r[i] -= alpha * ap[i]; }
    relativeResidual = Math.sqrt(dot(r, r)) / scale;
    const restart = iteration % 100 === 0 || relativeResidual <= tolerance;
    if (restart) {
      relativeResidual = residual();
      if (relativeResidual <= tolerance) return { x, iterations: iteration, relativeResidual, converged: true };
    }
    for (let i = 0; i < n; i++) z[i] = r[i] / system.diagonal[i];
    const nextRz = dot(r, z), beta = restart ? 0 : nextRz / rz;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
    rz = nextRz;
    if (onProgress && iteration % 25 === 0) onProgress({ iteration, relativeResidual });
  }
  relativeResidual = residual();
  throw new Error(`Elastic solver did not converge in ${maxIterations} iterations (relative residual ${relativeResidual.toExponential(3)}). No completed result is available.`);
}

/** Shared reduced CSR solver for the independently assembled Tet4/Tet10 systems. */
export function solveSparseSystem(system, b, { initial, tolerance = 1e-8, maxIterations = 4000, onProgress } = {}) {
  finite(tolerance, 'solver tolerance');
  if (!(tolerance > 0 && tolerance < 0.1) || !Number.isInteger(maxIterations) || maxIterations < 1) throw new Error('Invalid iterative solver settings.');
  if (b.length !== system.diagonal.length || [...b].some(v => !Number.isFinite(v))) throw new Error('Invalid reduced load vector.');
  return pcg(system, b, { initial, tolerance, maxIterations, onProgress });
}

function stressForTet(tet, u, lambda, mu) {
  const gradient = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (let i = 0; i < 4; i++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) gradient[a][b] += u[3 * tet.ids[i] + a] * tet.gradients[i][b];
  const trace = gradient[0][0] + gradient[1][1] + gradient[2][2];
  return [lambda * trace + 2 * mu * gradient[0][0], lambda * trace + 2 * mu * gradient[1][1], lambda * trace + 2 * mu * gradient[2][2],
    mu * (gradient[0][1] + gradient[1][0]), mu * (gradient[1][2] + gradient[2][1]), mu * (gradient[2][0] + gradient[0][2])];
}

/** Solve absolute elastic equilibrium. All supplied Dirichlet values are zero. */
export function solveElasticSystem(system, forces, { initial, tolerance = 1e-8, maxIterations = 4000, onProgress } = {}) {
  finite(tolerance, 'solver tolerance');
  if (!(tolerance > 0 && tolerance < 0.1) || !Number.isInteger(maxIterations) || maxIterations < 1) throw new Error('Invalid iterative solver settings.');
  const ndof = system.mesh.nodes.length * 3;
  if (forces.length !== ndof || [...forces].some(v => !Number.isFinite(v))) throw new Error('Invalid full nodal force vector.');
  if (initial != null && (initial.length !== ndof || !Array.from(initial).every(Number.isFinite))) throw new Error('Invalid initial displacement vector.');
  const b = Float64Array.from(system.freeDofs, i => forces[i]);
  const solution = pcg(system, b, { initial: initial ? Float64Array.from(system.freeDofs, i => initial[i]) : null, tolerance, maxIterations, onProgress });
  const displacements = new Float64Array(ndof);
  system.freeDofs.forEach((dof, i) => { displacements[dof] = solution.x[i]; });
  const internal = new Float64Array(ndof), effectiveStress = [];
  for (const tet of system.tetrahedra) {
    const s = stressForTet(tet, displacements, tet.lambda ?? system.lambda, tet.mu ?? system.mu);
    effectiveStress.push(s);
    for (let i = 0; i < 4; i++) {
      const g = tet.gradients[i], offset = 3 * tet.ids[i];
      internal[offset] += tet.volume * (g[0] * s[0] + g[1] * s[3] + g[2] * s[5]);
      internal[offset + 1] += tet.volume * (g[0] * s[3] + g[1] * s[1] + g[2] * s[4]);
      internal[offset + 2] += tet.volume * (g[0] * s[5] + g[1] * s[4] + g[2] * s[2]);
    }
  }
  const externalForce = [0, 0, 0], supportReaction = [0, 0, 0];
  for (let i = 0; i < ndof; i++) {
    externalForce[i % 3] += forces[i];
    if (system.fixed[i]) supportReaction[i % 3] += internal[i] - forces[i];
  }
  const balanceResidual = externalForce.map((v, i) => v + supportReaction[i]);
  const reactionBalance = norm3(balanceResidual) / Math.max(norm3(externalForce), norm3(supportReaction), 1);
  if (![...displacements, ...effectiveStress.flat(), reactionBalance].every(Number.isFinite)) throw new Error('Nonfinite displacement, stress or equilibrium balance.');
  return { displacements, effectiveStress, solver: { converged: true, iterations: solution.iterations, relativeResidual: solution.relativeResidual,
    reactionBalance, externalForce, supportReaction, balanceResidual,
    warnings: reactionBalance > Math.max(1e-6, tolerance * 100) ? ['Global reaction balance warrants closer numerical review.'] : [] } };
}

function cleanPolygon(vertices) {
  const result = [];
  for (const v of vertices) if (!result.length || norm3(sub(v.p, result[result.length - 1].p)) > EPS) result.push(v);
  if (result.length > 1 && norm3(sub(result[0].p, result[result.length - 1].p)) <= EPS) result.pop();
  return result;
}

function clipPolygon(vertices, axis, value, keepGreater = false) {
  if (!vertices.length) return [];
  const result = [], sign = keepGreater ? 1 : -1;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    const da = sign * (a.p[axis] - value), db = sign * (b.p[axis] - value), aIn = da >= -EPS, bIn = db >= -EPS;
    if (aIn) result.push(a);
    if (aIn !== bIn) result.push(lerpVertex(a, b, da / (da - db)));
  }
  return cleanPolygon(result);
}

/** Exact integral of parent shape functions and pore head below a water plane. */
export function clippedTetraIntegrals(points, head) {
  finite(head, 'water level');
  const { volume } = tetraGeometry(points), ys = points.map(p => p[1]);
  if (head <= Math.min(...ys)) return { volume: 0, shapeIntegrals: [0, 0, 0, 0], headIntegral: 0 };
  if (head >= Math.max(...ys)) return { volume, shapeIntegrals: Array(4).fill(volume / 4), headIntegral: volume * (head - ys.reduce((a, b) => a + b, 0) / 4) };
  const vertices = points.map((p, i) => ({ p, n: [0, 1, 2, 3].map(j => i === j ? 1 : 0) }));
  const faces = FACES.map(face => clipPolygon(face.map(i => vertices[i]), 1, head)).filter(face => face.length >= 3);
  const cap = [];
  const unique = (list, v) => { if (!list.some(w => norm3(sub(w.p, v.p)) <= EPS)) list.push(v); };
  for (const [a, b] of EDGES) {
    const ya = points[a][1], yb = points[b][1];
    if (Math.abs(ya - head) <= EPS) unique(cap, vertices[a]);
    if (Math.abs(yb - head) <= EPS) unique(cap, vertices[b]);
    if ((ya < head && yb > head) || (ya > head && yb < head)) unique(cap, lerpVertex(vertices[a], vertices[b], (head - ya) / (yb - ya)));
  }
  if (cap.length >= 3) {
    const cx = cap.reduce((s, v) => s + v.p[0], 0) / cap.length, cz = cap.reduce((s, v) => s + v.p[2], 0) / cap.length;
    cap.sort((a, b) => Math.atan2(a.p[2] - cz, a.p[0] - cx) - Math.atan2(b.p[2] - cz, b.p[0] - cx));
    faces.push(cap);
  }
  const all = [];
  for (const face of faces) for (const vertex of face) unique(all, vertex);
  if (all.length < 4) return { volume: 0, shapeIntegrals: [0, 0, 0, 0], headIntegral: 0 };
  const center = { p: [0, 1, 2].map(i => all.reduce((s, v) => s + v.p[i], 0) / all.length),
    n: [0, 1, 2, 3].map(i => all.reduce((s, v) => s + v.n[i], 0) / all.length) };
  let wetVolume = 0, headIntegral = 0;
  const shapeIntegrals = [0, 0, 0, 0];
  for (const face of faces) for (let i = 1; i < face.length - 1; i++) {
    const tet = [center, face[0], face[i], face[i + 1]];
    const v = Math.abs(determinant(sub(tet[1].p, center.p), sub(tet[2].p, center.p), sub(tet[3].p, center.p))) / 6;
    wetVolume += v;
    headIntegral += v * (head - tet.reduce((s, p) => s + p.p[1], 0) / 4);
    for (let n = 0; n < 4; n++) shapeIntegrals[n] += v * tet.reduce((s, p) => s + p.n[n], 0) / 4;
  }
  if (wetVolume > volume * (1 + 1e-8) || wetVolume < 0 || headIntegral < -EPS) throw new Error('Invalid clipped water volume.');
  return { volume: wetVolume, shapeIntegrals, headIntegral: Math.max(0, headIntegral) };
}

function triangleGeometry(points) {
  const cr = cross(sub(points[1], points[0]), sub(points[2], points[0])), length = norm3(cr);
  return { area: length / 2, normal: cr.map(v => v / length) };
}

function integratePolygon(polygon, callback) {
  for (let j = 1; j < polygon.length - 1; j++) {
    const tri = [polygon[0], polygon[j], polygon[j + 1]], { area, normal } = triangleGeometry(tri.map(v => v.p));
    if (!(area > EPS)) continue;
    for (const q of TRI_QUAD) {
      const point = [0, 1, 2].map(i => q.reduce((s, w, k) => s + w * tri[k].p[i], 0));
      const shape = tri[0].n.map((_, i) => q.reduce((s, w, k) => s + w * tri[k].n[i], 0));
      callback(point, shape, area / 3, normal);
    }
  }
}

/**
 * Full nodal RHS. Includes pore-pressure equivalent loads in the effective-
 * stress equation; therefore its support reactions are total-boundary reactions.
 */
export function assembleForces(project, mesh, { riverLevel, groundwaterLevel, includeSurcharge = true }, tetrahedra = null) {
  const material = project.material, gammaW = finite(project.water.gammaW, 'gammaW');
  finite(riverLevel, 'riverLevel'); finite(groundwaterLevel, 'groundwaterLevel');
  finite(material.gammaDry, 'gammaDry'); finite(material.gammaSat, 'gammaSat');
  for (const key of ['surcharge', 'surchargeWidth', 'surchargeOffset', 'surchargeLength', 'rockUnitWeight']) finite(project.loads[key], `loads.${key}`);
  finite(project.geometry.rockThickness, 'rockThickness');
  if (!(gammaW > 0 && material.gammaDry >= 0 && material.gammaSat >= material.gammaDry)) throw new Error('Invalid soil/water unit weights.');
  const forces = new Float64Array(mesh.nodes.length * 3);
  const tets = tetrahedra || mesh.elements.map(ids => ({ ids, ...tetraGeometry(ids.map(n => mesh.nodes[n])) }));
  for (const tet of tets) {
    const weights = tet.material ?? material;
    finite(weights.gammaDry, 'element.gammaDry'); finite(weights.gammaSat, 'element.gammaSat');
    if (weights.gammaDry < 0 || weights.gammaSat < weights.gammaDry) throw new Error('Invalid element unit weights.');
    const wet = clippedTetraIntegrals(tet.ids.map(n => mesh.nodes[n]), groundwaterLevel);
    const poreIntegral = gammaW * wet.headIntegral;
    for (let i = 0; i < 4; i++) {
      const offset = 3 * tet.ids[i], grad = tet.gradients[i];
      for (let a = 0; a < 3; a++) forces[offset + a] += grad[a] * poreIntegral;
      forces[offset + 1] -= weights.gammaDry * tet.volume / 4 + (weights.gammaSat - weights.gammaDry) * wet.shapeIntegrals[i];
    }
  }
  const g = project.geometry, load = project.loads, run = (g.crestElevation - g.toeElevation) * g.slopeHV;
  const patch = { x0: run + load.surchargeOffset, x1: run + load.surchargeOffset + load.surchargeWidth,
    z0: (g.segmentLength - load.surchargeLength) / 2, z1: (g.segmentLength + load.surchargeLength) / 2 };
  const add = (face, n, vector, weight) => { for (let i = 0; i < 3; i++) for (let a = 0; a < 3; a++) forces[3 * face.nodes[i] + a] += n[i] * vector[a] * weight; };
  for (const face of mesh.surface) {
    if (face.kind !== 'top') continue;
    const vertices = face.nodes.map((node, i) => ({ p: mesh.nodes[node], n: [0, 1, 2].map(j => i === j ? 1 : 0) }));
    const { normal } = triangleGeometry(vertices.map(v => v.p));
    integratePolygon(clipPolygon(vertices, 1, riverLevel), (point, n, w) => {
      const pressure = gammaW * Math.max(0, riverLevel - point[1]);
      add(face, n, normal.map(v => -pressure * v), w);
    });
    // Riprap is an equivalent vertical load on actual inclined slope area.
    // It has no separate stiffness, strength, toe key or material elements.
    if (g.rockThickness > 0 && normal[0] < -EPS && vertices.every(v => v.p[0] >= -EPS && v.p[0] <= run + EPS)) {
      const dryRock = g.rockThickness * load.rockUnitWeight;
      const wetRock = g.rockThickness * (load.rockUnitWeight - gammaW);
      if (wetRock < 0) throw new Error('Submerged rock unit weight must not be negative.');
      integratePolygon(clipPolygon(vertices, 1, riverLevel, true), (_, n, w) => add(face, n, [0, -dryRock, 0], w));
      integratePolygon(clipPolygon(vertices, 1, riverLevel), (_, n, w) => add(face, n, [0, -wetRock, 0], w));
    }
    if (includeSurcharge && load.surcharge > 0) {
      let polygon = clipPolygon(vertices, 0, patch.x0, true);
      polygon = clipPolygon(polygon, 0, patch.x1);
      polygon = clipPolygon(polygon, 2, patch.z0, true);
      polygon = clipPolygon(polygon, 2, patch.z1);
      integratePolygon(polygon, (_, n, w) => add(face, n, [0, -load.surcharge * Math.abs(normal[1]), 0], w));
    }
  }
  if ([...forces].some(v => !Number.isFinite(v))) throw new Error('Nonfinite physical load integration.');
  return forces;
}

/** Ordered principal effective stresses [minimum,...,maximum], tension positive. */
export function principalStresses(s) {
  if (s.length !== 6 || !s.every(Number.isFinite)) throw new Error('Invalid effective stress tensor.');
  const [a, b, c, d, e, f] = s, q = (a + b + c) / 3;
  const p = Math.sqrt(((a - q) ** 2 + (b - q) ** 2 + (c - q) ** 2 + 2 * (d * d + e * e + f * f)) / 6);
  if (p <= 1e-14 * Math.max(1, Math.abs(q))) return [q, q, q];
  const det = ((a - q) * ((b - q) * (c - q) - e * e) - d * (d * (c - q) - e * f) + f * (d * e - (b - q) * f)) / p ** 3;
  const theta = Math.acos(Math.max(-1, Math.min(1, det / 2))) / 3;
  const high = q + 2 * p * Math.cos(theta), low = q + 2 * p * Math.cos(theta + 2 * Math.PI / 3);
  return [low, 3 * q - low - high, high].sort((x, y) => x - y);
}

export function mohrCoulombUtilization(stress, material) {
  const principals = principalStresses(stress), [low, , high] = principals;
  const angle = material.phi * Math.PI / 180, radius = (high - low) / 2;
  const capacity = material.c * Math.cos(angle) - (high + low) / 2 * Math.sin(angle);
  const tension = high > 1e-7 * Math.max(1, Math.abs(low), Math.abs(high));
  const ratio = tension || !(capacity > 1e-12) ? null : radius / capacity;
  return { ratio, tension, capacity, principals, minimumPrincipalCompression: -high };
}

function packageResult(solution, material, referenceDisplacements = null) {
  const displacements = [], magnitude = [];
  for (let i = 0; i < solution.displacements.length; i += 3) {
    const vector = [0, 1, 2].map(a => solution.displacements[i + a] - (referenceDisplacements?.[i + a] || 0));
    displacements.push(vector); magnitude.push(norm3(vector));
  }
  const utilization = [], principalCompression = [];
  let maxUtilization = null, yieldedElements = 0, tensionElements = 0, excludedElements = 0, maxStrainMagnitude = 0;
  solution.effectiveStress.forEach(stress => {
    const value = mohrCoulombUtilization(stress, material);
    utilization.push(value.ratio); principalCompression.push(value.minimumPrincipalCompression);
    if (value.tension) tensionElements++;
    if (value.ratio === null) excludedElements++;
    else { maxUtilization = maxUtilization === null ? value.ratio : Math.max(maxUtilization, value.ratio); if (value.ratio > 1) yieldedElements++; }
    const [sx, sy, sz, txy, tyz, tzx] = stress, { E, nu } = material, shearModulus = E / (2 * (1 + nu));
    const ex = (sx - nu * (sy + sz)) / E, ey = (sy - nu * (sx + sz)) / E, ez = (sz - nu * (sx + sy)) / E;
    // Frobenius norm of the small-strain tensor; gamma_ij = tau_ij / G.
    const strainNorm = Math.sqrt(ex * ex + ey * ey + ez * ez + (txy * txy + tyz * tyz + tzx * tzx) / (2 * shearModulus * shearModulus));
    maxStrainMagnitude = Math.max(maxStrainMagnitude, strainNorm);
  });
  const warnings = [...solution.solver.warnings];
  if (tensionElements) warnings.push(`${tensionElements} elements have tensile effective stress. Their local strength ratios are excluded; tension cut-off and cracking are not modeled.`);
  if (yieldedElements) warnings.push(`${yieldedElements} compressive elements exceed the supplied local Mohr-Coulomb envelope in the elastic stress field. Plastic redistribution is not modeled.`);
  if (excludedElements > tensionElements) warnings.push(`${excludedElements - tensionElements} additional elements have no positive local strength capacity and no reported ratio.`);
  if (maxStrainMagnitude > 0.01) warnings.push('Maximum total elastic strain-tensor norm exceeds 1%; review small-strain and linear-elastic applicability. This is a diagnostic warning, not an acceptance limit.');
  return { displacements, magnitude, effectiveStress: solution.effectiveStress, utilization,
    warnings,
    minimumPrincipalCompression: principalCompression,
    summary: { maxDisplacementMm: Math.max(...magnitude) * 1000, maxUtilization, yieldedElements, tensionElements, excludedElements,
      minimumPrincipalCompression: Math.min(...principalCompression), maxStrainMagnitude,
      applicability: excludedElements ? 'Elastic screening outside compression-only strength applicability in some elements' : 'Elastic screening; local strength ratios require engineering review' },
    solver: solution.solver };
}

/** Full reference equilibrium plus incremental scenario response; synchronous. */
export function solveProject(project, { onProgress = () => {} } = {}) {
  const progress = (message, percent) => onProgress({ message, percent: Math.max(0, Math.min(100, percent)) });
  materialConstants(project.material);
  finite(project.material.c, 'c'); finite(project.material.phi, 'phi');
  if (!(project.material.c >= 0 && project.material.phi >= 0 && project.material.phi < 90)) throw new Error('Strength screening requires assumed drained c >= 0 and 0 <= phi < 90 degrees.');
  if (!Array.isArray(project.scenarios) || !project.scenarios.length) throw new Error('At least one water/load scenario is required.');
  const tolerance = project.analysis.tolerance, maxIterations = project.analysis.maxIterations;
  progress('Building the 3D tetrahedral mesh', 0);
  const mesh = buildMesh(project);
  const system = createElasticSystem(mesh, project.material, { onProgress: fraction => progress('Assembling elastic stiffness', 2 + 16 * fraction) });
  const options = { tolerance, maxIterations };
  progress('Integrating reference selfweight, rock and water loads', 20);
  const refState = { riverLevel: project.water.referenceRiver, groundwaterLevel: project.water.referenceGround, includeSurcharge: false };
  const referenceForces = assembleForces(project, mesh, refState, system.tetrahedra);
  const refSolution = solveElasticSystem(system, referenceForces, { ...options,
    onProgress: ({ iteration }) => progress('Solving reference equilibrium', 23 + 12 * Math.min(iteration / maxIterations, 0.95)) });
  const reference = { ...packageResult(refSolution, project.material), riverLevel: refState.riverLevel, groundwaterLevel: refState.groundwaterLevel,
    displacementBasis: 'Total elastic response from an artificial stress-free configuration; not surveyed deformation or a calibrated geostatic state.' };
  const cases = [];
  project.scenarios.forEach((scenario, index) => {
    const start = 37 + index * 60 / project.scenarios.length, span = 60 / project.scenarios.length;
    progress(`Integrating scenario ${index + 1}: ${scenario.label}`, start);
    const forces = assembleForces(project, mesh, { ...scenario, includeSurcharge: true }, system.tetrahedra);
    const solution = solveElasticSystem(system, forces, { ...options, initial: refSolution.displacements,
      onProgress: ({ iteration }) => progress(`Solving scenario ${index + 1}: ${scenario.label}`, start + span * Math.min(iteration / maxIterations, 0.9)) });
    const result = packageResult(solution, project.material, refSolution.displacements);
    cases.push({ id: scenario.id, label: scenario.label, riverLevel: scenario.riverLevel, groundwaterLevel: scenario.groundwaterLevel, ...result });
    progress(`Completed scenario ${index + 1}`, start + span);
  });
  progress('Completed elastic screening; review stresses, supports and convergence', 100);
  return { engineVersion: ENGINE_VERSION, mesh, reference, cases, assumptions: [
    'Independent small-strain, homogeneous isotropic drained linear-elastic Tet4 FEM in 3D; no plastic redistribution, strength reduction or global factor of safety.',
    'Coordinates x cross-section, y elevation, z along the bank; units m, kN and kPa. Stress is tension-positive [xx,yy,zz,xy,yz,zx].',
    'Reference includes selfweight, equivalent rock surface weight and prescribed water with zero surcharge. Scenario displacements are scenario equilibrium minus reference equilibrium; effective stresses remain absolute model stresses.',
    'Reference stresses are generated from an artificial stress-free elastic state, not a calibrated K0 field or construction history. They require comparison with a justified geostatic model before design use.',
    'Internal pore pressure is gammaW*max(groundwaterLevel-y,0); river and internal heads are prescribed independently. No seepage, transient consolidation, suction, erosion or infiltration is solved.',
    'Soil uses total dry/saturated unit weight and a consistent volume pore-pressure force. External water acts on exposed top surfaces; rollers supply normal reactions at x/z ends, with the base fixed in XYZ.',
    'Riprap is a vertical surface load on actual slope-face area with thickness normal to that face; submerged rock uses effective unit weight. External hydrostatic pressure remains on the underlying top boundary. Rock has no structural elements.',
    'Sand thickness and toe embedment are geometric context only; this first solver has no separate sand layer, buried toe-key stiffness, interfaces, rock strength or structural wall elements.',
    'Surcharge is vertical pressure over a finite horizontal crest rectangle centered along z. Exact clipping integrates the surcharge footprint, wet top surfaces and internal waterline.',
    'Local Mohr-Coulomb ratios use explicitly assumed drained effective c and phi; clay strengths from source reports are not automatically interpreted as c-prime. Ratios are null in tensile states or nonpositive capacity.',
    'Maximum utilization is over valid compressive elements only. Yielded-elements is an elastic stress criterion exceedance count, not a simulated plastic zone. Tensile/excluded elements require separate review.',
    'Displacement extrema refer to all mesh nodes. Mesh/domain sensitivity, independently justified parameters, loading, water levels and boundary conditions remain engineering review requirements.'
  ] };
}
