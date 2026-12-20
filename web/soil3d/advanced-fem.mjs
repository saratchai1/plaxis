/** Layered, small-strain 3D elasticity with explicit independent phase states.
 * x: across the bank; y: elevation; z: along the bank. m, kN, kPa.
 * This module does not implement plasticity, strength reduction or seepage.
 */
import { tetraGeometry, createElasticSystem, solveElasticSystem, assembleForces, clippedTetraIntegrals, principalStresses, mohrCoulombUtilization } from './fem.mjs';
import { elevateTet10Mesh, createTet10System, solveTet10System } from './tet10.mjs';
import { assembleTet10Forces } from './tet10-loads.mjs';

export const ADVANCED_ENGINE_VERSION = '0.4.0';
const LEVELS = { coarse: [12, 7, 4], standard: [18, 10, 5], fine: [24, 14, 6] };
const FACES = [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]];
const EPS = 1e-9;
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const finite = (value, label) => { if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} must be a finite number.`); return value; };
const same = (a, b) => Math.abs(a - b) <= EPS;

function subdivisions(breaks, target) {
  const count = Math.max(target, breaks.length - 1), span = breaks.at(-1) - breaks[0];
  const raw = breaks.slice(1).map((value, i) => 1 + (count - breaks.length + 1) * (value - breaks[i]) / span);
  const parts = raw.map(Math.floor), order = raw.map((v, i) => ({ i, fraction: v - parts[i] })).sort((a, b) => b.fraction - a.fraction || a.i - b.i);
  for (let r = count - parts.reduce((a, b) => a + b, 0), i = 0; i < r; i++) parts[order[i].i]++;
  const values = [breaks[0]];
  parts.forEach((n, i) => { for (let j = 1; j <= n; j++) values.push(breaks[i] + (breaks[i + 1] - breaks[i]) * j / n); });
  return values;
}

function orderedUnique(values) {
  return values.sort((a, b) => a - b).filter((value, i, sorted) => i === 0 || !same(value, sorted[i - 1]));
}

function surfaceElevation(g, x) {
  const run = (g.crestElevation - g.toeElevation) * g.slopeHV;
  return x <= 0 ? g.toeElevation : x >= run ? g.crestElevation : g.toeElevation + x / g.slopeHV;
}

function clipToSurface(polygon, g) {
  const output = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = surfaceElevation(g, a[0]) - a[1], db = surfaceElevation(g, b[0]) - b[1];
    const inA = da >= -EPS, inB = db >= -EPS;
    if (inA) output.push(a);
    if (inA !== inB) { const t = da / (da - db); output.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
  }
  return output.filter((p, i) => { const prev = output[(i + output.length - 1) % output.length]; return !same(p[0], prev[0]) || !same(p[1], prev[1]); });
}

function layerAt(layers, elevation) {
  const index = layers.findIndex(layer => elevation >= layer.bottomElevation - EPS);
  if (index < 0) throw new Error('An element lies below the final soil layer.');
  return index;
}

/** Horizontal interfaces are actual element boundaries, not centroid paints.
 * Convex 2D cells clipped to the bank profile are triangulated within each
 * layer band, then extruded using globally consistent prism diagonals.
 */
export function buildAdvancedMesh(project, experimentalResolution = null) {
  // Pre-Tet10 manifests omit the selector and use Tet4.
  if (project.analysis?.elementType !== undefined && !['tet4','tet10'].includes(project.analysis.elementType))
    throw new Error('Unsupported element type.');
  const g = project.geometry, layers = project.layers, materials = project.materials;
  if (!g || !Array.isArray(layers) || !layers.length || !Array.isArray(materials) || !materials.length) throw new Error('Geometry, soil layers and materials are required.');
  const levels = experimentalResolution || LEVELS[project.analysis?.mesh];
  if (experimentalResolution && (!Array.isArray(levels) || levels.length !== 3 || levels.some(n => !Number.isInteger(n) || n < 1 || n > 30))) throw new Error('Invalid experimental mesh resolution.');
  if (!levels) throw new Error('Unknown advanced mesh level.');
  for (const key of ['toeElevation', 'crestElevation', 'slopeHV', 'riverBench', 'crestWidth', 'foundationDepth', 'segmentLength']) finite(g[key], `geometry.${key}`);
  const rise = g.crestElevation - g.toeElevation, run = rise * g.slopeHV, base = g.toeElevation - g.foundationDepth;
  if (!(rise > 0 && run > 0 && g.riverBench > 0 && g.crestWidth > 0 && g.foundationDepth > 0 && g.segmentLength > 0)) throw new Error('The bank geometry must have positive dimensions.');
  let top = g.crestElevation;
  const materialIds = new Set(materials.map(m => m.id));
  const layerIds = new Set();
  for (const layer of layers) {
    finite(layer.bottomElevation, 'layer.bottomElevation');
    if (!(layer.bottomElevation < top - EPS) || layer.bottomElevation < base - EPS) throw new Error('Layer bottoms must decrease from crest to model base.');
    if (!materialIds.has(layer.materialId)) throw new Error('A soil layer references an unknown material.');
    if (typeof layer.id !== 'string' || !layer.id || layerIds.has(layer.id)) throw new Error('Layer IDs must be unique.');
    layerIds.add(layer.id); top = layer.bottomElevation;
  }
  if (!same(top, base)) throw new Error('The final layer must end at the model base.');
  const [nx, ny, nz] = levels;
  const xs = subdivisions(orderedUnique([-g.riverBench, 0, run, run + g.crestWidth,
    ...layers.map(l => l.bottomElevation).filter(y => y > g.toeElevation + EPS && y < g.crestElevation - EPS).map(y => (y - g.toeElevation) * g.slopeHV)]), nx);
  const ys = subdivisions(orderedUnique([base, g.toeElevation, g.crestElevation, ...layers.map(l => l.bottomElevation)]), ny);
  const nodes2D = [], triangles = [], pointMap = new Map();
  const pointId = p => {
    const key = `${Math.round(p[0] * 1e9)},${Math.round(p[1] * 1e9)}`;
    if (!pointMap.has(key)) { pointMap.set(key, nodes2D.length); nodes2D.push(p); }
    return pointMap.get(key);
  };
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const polygon = clipToSurface([[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]], g);
    for (let k = 1; k + 1 < polygon.length; k++) {
      const p = [polygon[0], polygon[k], polygon[k + 1]];
      const area2 = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
      if (Math.abs(area2) <= 1e-11) continue;
      const ids = p.map(pointId).sort((a, b) => a - b);
      triangles.push({ ids, layer: layerAt(layers, p.reduce((s, xy) => s + xy[1], 0) / 3) });
    }
  }
  const nodes = [];
  for (const [x, y] of nodes2D) for (let k = 0; k <= nz; k++) nodes.push([x, y, g.segmentLength * k / nz]);
  const index = (point, k) => point * (nz + 1) + k;
  const elements = [], elementMaterialIds = [], elementLayerIds = [];
  const layerStats = layers.map(l => ({ id: l.id, name: l.name || l.id, materialId: l.materialId, volume: 0, elements: 0 }));
  let minVolume = Infinity, maxVolume = 0, maxAspectRatio = 0;
  for (const tri of triangles) for (let k = 0; k < nz; k++) {
    const [a, b, c] = tri.ids.map(n => index(n, k)), [d, e, f] = tri.ids.map(n => index(n, k + 1));
    for (const tet of [[a, b, c, f], [a, b, e, f], [a, d, e, f]]) {
      let geometry = tetraGeometry(tet.map(n => nodes[n]));
      if (geometry.signedDeterminant < 0) { [tet[1], tet[2]] = [tet[2], tet[1]]; geometry = tetraGeometry(tet.map(n => nodes[n])); }
      elements.push(tet); elementMaterialIds.push(layers[tri.layer].materialId); elementLayerIds.push(layers[tri.layer].id);
      const stats = layerStats[tri.layer]; stats.volume += geometry.volume; stats.elements++;
      minVolume = Math.min(minVolume, geometry.volume); maxVolume = Math.max(maxVolume, geometry.volume);
      let longest = 0, largestArea = 0;
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) longest = Math.max(longest, Math.hypot(...sub(nodes[tet[a]], nodes[tet[b]])));
      for (const f of FACES) { const p = f.map(n => nodes[tet[n]]); largestArea = Math.max(largestArea, Math.hypot(...cross(sub(p[1], p[0]), sub(p[2], p[0]))) / 2); }
      maxAspectRatio = Math.max(maxAspectRatio, longest * largestArea / (3 * geometry.volume));
    }
  }
  if (!elements.length || elements.length > 60000) throw new Error('Advanced mesh element count is outside its supported range.');
  const faces = new Map();
  elements.forEach((tet, element) => FACES.forEach((face, opposite) => {
    const ids = face.map(n => tet[n]), key = [...ids].sort((a, b) => a - b).join(',');
    if (faces.has(key)) { const current = faces.get(key); current.count++; if (current.count > 2) throw new Error('Non-manifold tetrahedron mesh.'); return; }
    const p = ids.map(n => nodes[n]);
    if (dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), sub(nodes[tet[opposite]], p[0])) > 0) [ids[1], ids[2]] = [ids[2], ids[1]];
    faces.set(key, { nodes: ids, element, count: 1 });
  }));
  const surface = [];
  for (const face of faces.values()) if (face.count === 1) {
    const p = face.nodes.map(n => nodes[n]);
    const kind = p.every(v => same(v[1], surfaceElevation(g, v[0]))) ? 'top'
      : p.every(v => same(v[1], base)) ? 'bottom'
      : p.every(v => same(v[0], -g.riverBench)) || p.every(v => same(v[0], run + g.crestWidth)) ? 'side'
      : p.every(v => same(v[2], 0)) || p.every(v => same(v[2], g.segmentLength)) ? 'end' : null;
    if (!kind) throw new Error('An internal mesh face is exposed: mesh conformity check failed.');
    surface.push({ nodes: face.nodes, element: face.element, kind });
  }
  const volume = layerStats.reduce((s, layer) => s + layer.volume, 0);
  const expectedVolume = (g.riverBench * g.foundationDepth + run * (g.foundationDepth + rise / 2) + g.crestWidth * (g.foundationDepth + rise)) * g.segmentLength;
  if (Math.abs(volume - expectedVolume) > expectedVolume * 1e-9) throw new Error('Mesh volume does not match the bank geometry.');
  if (layerStats.some(layer => layer.elements === 0)) throw new Error('A soil layer has no finite elements.');
  const cornerMesh = { nodes, elements, surface, elementMaterialIds, elementLayerIds, layerStats, elementType: 'tet4', interpolationOrder: 1,
    bounds: { min: [-g.riverBench, base, 0], max: [run + g.crestWidth, g.crestElevation, g.segmentLength] },
    quality: { minVolume, maxVolume, maxAspectRatio, volume, expectedVolume, volumeRelativeError: Math.abs(volume - expectedVolume) / expectedVolume,
      conformingLayers: true, positiveOrientation: true, internalFacePairs: [...faces.values()].filter(f => f.count === 2).length },
  };
  return project.analysis.elementType === 'tet10' ? elevateTet10Mesh(cornerMesh) : cornerMesh;
}

function range(values) {
  let min = Infinity, max = -Infinity, valid = 0;
  for (const value of values) if (typeof value === 'number' && Number.isFinite(value)) { min = Math.min(min, value); max = Math.max(max, value); valid++; }
  return { min: valid ? min : null, max: valid ? max : null, valid };
}

function vectors(values, subtract = null) {
  const out = [];
  for (let i = 0; i < values.length; i += 3) out.push([0, 1, 2].map(a => values[i + a] - (subtract?.[i + a] || 0)));
  return out;
}

function packageAdvanced(solution, project, mesh, system, state, reference = null, parent = null) {
  const displacements = vectors(solution.displacements, reference?.displacements);
  const phaseDisplacements = vectors(solution.displacements, parent?.displacements || reference?.displacements);
  const magnitude = displacements.map(v => Math.hypot(...v)), phaseMagnitude = phaseDisplacements.map(v => Math.hypot(...v));
  const effectiveStress = solution.effectiveStress, totalStress = [], strain = [], principalStress = [], phaseEffectiveStress = [], phaseStrain = [];
  const porePressure = [], meanEffectiveCompression = [], deviatorStress = [], utilization = [], undrainedShearRatio = [], strengthUtilization = [], strengthCriterion = [], minimumPrincipalCompression = [];
  let tensionElements = 0, tensionIntegrationPoints = 0, excludedElements = 0, yieldedElements = 0, undrainedExceededElements = 0, maxStrainMagnitude = 0;
  effectiveStress.forEach((s, e) => {
    const tet = system.tetrahedra[e], material = tet.material;
    const pore = project.water.gammaW * clippedTetraIntegrals((tet.cornerIds || tet.ids).map(n => mesh.nodes[n]), state.groundwaterLevel).headIntegral / tet.volume;
    porePressure.push(pore); totalStress.push(s.map((value, i) => value - (i < 3 ? pore : 0)));
    const [sx, sy, sz, txy, tyz, tzx] = s, { E, nu } = material, G = E / (2 * (1 + nu));
    const eps = [(sx - nu * (sy + sz)) / E, (sy - nu * (sx + sz)) / E, (sz - nu * (sx + sy)) / E, txy / G, tyz / G, tzx / G];
    strain.push(eps); maxStrainMagnitude = Math.max(maxStrainMagnitude, Math.sqrt(eps[0] ** 2 + eps[1] ** 2 + eps[2] ** 2 + (eps[3] ** 2 + eps[4] ** 2 + eps[5] ** 2) / 2));
    const ps = principalStresses(s); principalStress.push(ps); minimumPrincipalCompression.push(-ps[2]);
    meanEffectiveCompression.push(-(sx + sy + sz) / 3);
    deviatorStress.push(Math.sqrt(((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) / 2 + 3 * (txy * txy + tyz * tyz + tzx * tzx)));
    const samples = solution.integrationPointStress?.[e] || [s];
    const samplePrincipals = samples.map(principalStresses);
    const tensilePoints = samplePrincipals.filter(v => v[2] > 1e-7 * Math.max(1, Math.abs(v[0]), Math.abs(v[2]))).length;
    const tensile = tensilePoints > 0;
    tensionIntegrationPoints += tensilePoints;
    if (tensile) tensionElements++;
    const mcSamples = material.strengthBasis === 'effective' && !tensile ? samples.map(value => mohrCoulombUtilization(value, material).ratio) : [];
    const mc = mcSamples.length && mcSamples.every(v => v !== null) ? Math.max(...mcSamples) : null;
    const su = material.strengthBasis === 'undrained' && !tensile && material.su > 0 ? Math.max(...samplePrincipals.map(v => (v[2] - v[0]) / (2 * material.su))) : null;
    utilization.push(mc); undrainedShearRatio.push(su); strengthUtilization.push(material.strengthBasis === 'effective' ? mc : su);
    strengthCriterion.push(material.strengthBasis === 'effective' ? 'effective-mohr-coulomb' : 'undrained-shear-diagnostic');
    if (mc === null && su === null) excludedElements++;
    if (mc !== null && mc > 1) yieldedElements++;
    if (su !== null && su > 1) undrainedExceededElements++;
    const parentStress = parent?.effectiveStress?.[e] || reference?.effectiveStress?.[e];
    const ds = s.map((value, i) => value - (parentStress?.[i] || 0));
    phaseEffectiveStress.push(ds);
    phaseStrain.push([(ds[0] - nu * (ds[1] + ds[2])) / E, (ds[1] - nu * (ds[0] + ds[2])) / E, (ds[2] - nu * (ds[0] + ds[1])) / E, ds[3] / G, ds[4] / G, ds[5] / G]);
    for (const ip of solution.integrationPointStrain?.[e] || []) maxStrainMagnitude = Math.max(maxStrainMagnitude, Math.sqrt(ip[0] ** 2 + ip[1] ** 2 + ip[2] ** 2 + (ip[3] ** 2 + ip[4] ** 2 + ip[5] ** 2) / 2));
  });
  const nodalPorePressure = mesh.nodes.map(p => project.water.gammaW * Math.max(state.groundwaterLevel - p[1], 0));
  const warnings = [...solution.solver.warnings];
  if (tensionElements) warnings.push(`${tensionElements} elements have tensile effective stress; their strength ratios are N/A. Tension cut-off and cracking are not solved.`);
  if (yieldedElements) warnings.push(`${yieldedElements} elastic stress states exceed the effective Mohr–Coulomb envelope; no plastic redistribution is solved.`);
  if (undrainedExceededElements) warnings.push(`${undrainedExceededElements} stress states exceed the supplied su diagnostic. Prescribed-head elasticity does not simulate undrained pore-pressure generation.`);
  if (maxStrainMagnitude > 0.01) warnings.push('Elastic strain-tensor norm exceeds 1% in at least one element; check the small-strain assumption.');
  const scalarRanges = {
    displacementMm: range(magnitude.map(v => v * 1000)), phaseDisplacementMm: range(phaseMagnitude.map(v => v * 1000)),
    uxMm: range(displacements.map(v => v[0] * 1000)), uyMm: range(displacements.map(v => v[1] * 1000)), uzMm: range(displacements.map(v => v[2] * 1000)),
    porePressure: range(porePressure), meanEffectiveCompression: range(meanEffectiveCompression), deviatorStress: range(deviatorStress),
    effectiveSigmaYY: range(effectiveStress.map(v => v[1])), totalSigmaYY: range(totalStress.map(v => v[1])),
    utilization: range(utilization), undrainedShearRatio: range(undrainedShearRatio), strengthUtilization: range(strengthUtilization),
    epsilonYY: range(strain.map(v => v[1])), gammaXY: range(strain.map(v => v[3])),
  };
  const integrationPoints = solution.integrationPointStress ? {
    integrationPointStress: solution.integrationPointStress,
    integrationPointStrain: solution.integrationPointStrain,
    integrationPointCoordinates: solution.integrationPointCoordinates,
    integrationPointPorePressure: solution.integrationPointCoordinates.map(points => points.map(p => project.water.gammaW * Math.max(state.groundwaterLevel - p[1], 0))),
    stressSampling: solution.stressSampling,
  } : { stressSampling: 'Constant-strain Tet4 stress; one stress value per element.' };
  return { displacements, magnitude, phaseDisplacements, phaseMagnitude, effectiveStress, phaseEffectiveStress, totalStress, strain, phaseStrain,
    ...integrationPoints,
    porePressure, nodalPorePressure, principalStress, meanEffectiveCompression, deviatorStress, utilization, undrainedShearRatio, strengthUtilization, strengthCriterion, minimumPrincipalCompression,
    warnings, scalarRanges,
    summary: { maxDisplacementMm: scalarRanges.displacementMm.max, maxPhaseDisplacementMm: scalarRanges.phaseDisplacementMm.max,
      maxUtilization: scalarRanges.utilization.max, maxUndrainedShearRatio: scalarRanges.undrainedShearRatio.max, maxStrengthUtilization: scalarRanges.strengthUtilization.max,
      yieldedElements, undrainedExceededElements, tensionElements, tensionIntegrationPoints, excludedElements, maxStrainMagnitude,
      maxPorePressure: scalarRanges.porePressure.max, maxDeviatorStress: scalarRanges.deviatorStress.max, minimumPrincipalCompression: range(minimumPrincipalCompression).min,
      applicability: 'Layered linear-elastic model with prescribed heads; local strength diagnostics are not global FS or plastic yielding.' },
    solver: solution.solver,
  };
}

function phaseProject(project, state) {
  return { ...project, material: project.materials[0],
    geometry: { ...project.geometry, rockThickness: project.geometry.rockThickness * state.rockFactor },
    loads: { ...project.loads, surcharge: project.loads.surcharge * state.surchargeFactor },
  };
}

/** Every phase is a separate elastic equilibrium. parentId selects the
 * incremental-output baseline only; it does not carry plastic material state.
 */
export function solveAdvancedProject(project, { onProgress = () => {} } = {}) {
  const progress = (message, percent) => onProgress({ message, percent: Math.min(100, Math.max(0, percent)) });
  if (!Array.isArray(project.materials) || !project.materials.length) throw new Error('Materials are required.');
  const materialMap = new Map();
  for (const m of project.materials) {
    if (materialMap.has(m.id)) throw new Error('Duplicate material ID.');
    for (const key of ['E', 'nu', 'gammaDry', 'gammaSat']) finite(m[key], `material.${key}`);
    if (!(m.E > 0 && m.nu > -1 && m.nu < 0.499 && m.gammaDry >= 0 && m.gammaSat >= m.gammaDry)) throw new Error('Invalid material elasticity or unit weight.');
    if (m.strengthBasis === 'effective') {
      finite(m.c, 'effective cohesion'); finite(m.phi, 'effective friction');
      if (m.c < 0 || m.phi < 0 || m.phi >= 90) throw new Error('Invalid effective strength parameters.');
    } else if (m.strengthBasis === 'undrained') {
      finite(m.su, 'su'); if (m.su <= 0) throw new Error('Undrained diagnostic requires su > 0.');
    } else throw new Error('Strength basis must be effective or undrained.');
    materialMap.set(m.id, m);
  }
  if (!Array.isArray(project.phases)) throw new Error('Analysis phases are required.');
  const phases = project.phases.filter(p => p.enabled !== false), ids = new Set(['reference']);
  if (!phases.length) throw new Error('At least one enabled phase is required.');
  for (const phase of phases) {
    if (typeof phase.id !== 'string' || !phase.id || ids.has(phase.id)) throw new Error('Phase IDs must be unique and cannot be reference.');
    if (phase.parentId && !ids.has(phase.parentId)) throw new Error('Phase parent must be an earlier enabled phase or reference.');
    for (const key of ['riverLevel', 'groundwaterLevel', 'surchargeFactor', 'rockFactor']) finite(phase[key], `phase.${key}`);
    if (phase.surchargeFactor < 0 || phase.rockFactor < 0) throw new Error('Load factors must be nonnegative.');
    ids.add(phase.id);
  }
  progress('Building conforming layered 3D mesh', 0);
  const mesh = buildAdvancedMesh(project), elementMaterials = mesh.elementMaterialIds.map(id => materialMap.get(id));
  const quadratic = mesh.elementType === 'tet10';
  const createSystem = quadratic ? createTet10System : createElasticSystem;
  const assemble = quadratic ? assembleTet10Forces : assembleForces;
  const solve = quadratic ? solveTet10System : solveElasticSystem;
  const system = createSystem(mesh, elementMaterials, { onProgress: p => progress('Assembling layer-specific elastic stiffness', 3 + p * 14) });
  const settings = { tolerance: project.analysis.tolerance, maxIterations: project.analysis.maxIterations };
  const state = { id: 'reference', label: 'Bare-bank reference', parentId: null,
    riverLevel: project.water.referenceRiver, groundwaterLevel: project.water.referenceGround,
    surchargeFactor: project.initial?.surchargeFactor ?? 0, rockFactor: project.initial?.rockFactor ?? 0 };
  finite(state.surchargeFactor, 'reference surcharge factor'); finite(state.rockFactor, 'reference rock factor');
  if (state.surchargeFactor < 0 || state.rockFactor < 0) throw new Error('Reference load factors must be nonnegative.');
  const forces = assemble(phaseProject(project, state), mesh, state, system.tetrahedra);
  progress('Solving reference equilibrium', 19);
  const referenceSolution = solve(system, forces, { ...settings, onProgress: ({ iteration }) => progress('Solving reference equilibrium', 20 + 12 * Math.min(iteration / settings.maxIterations, 1)) });
  const reference = { ...state, ...packageAdvanced(referenceSolution, project, mesh, system, state),
    displacementBasis: 'Absolute elastic response from an artificial stress-free configuration; not observed settlement or calibrated K0 geostatic initialization.' };
  const solutions = new Map([['reference', referenceSolution]]), cases = [];
  phases.forEach((phase, i) => {
    const parentId = phase.parentId || 'reference', parent = solutions.get(parentId);
    const begin = 34 + i * 64 / phases.length, span = 64 / phases.length;
    progress(`Phase ${i + 1}: ${phase.label}`, begin);
    const rhs = assemble(phaseProject(project, phase), mesh, phase, system.tetrahedra);
    const solution = solve(system, rhs, { ...settings, initial: parent.displacements,
      onProgress: ({ iteration }) => progress(`Solving ${phase.label}`, begin + span * Math.min(iteration / settings.maxIterations, 0.95)) });
    solutions.set(phase.id, solution);
    cases.push({ id: phase.id, label: phase.label, parentId: phase.parentId || null, riverLevel: phase.riverLevel, groundwaterLevel: phase.groundwaterLevel,
      surchargeFactor: phase.surchargeFactor, rockFactor: phase.rockFactor,
      ...packageAdvanced(solution, project, mesh, system, phase, referenceSolution, parent),
      displacementBasis: 'Common-reference displacement; phaseDisplacements are the difference from the selected parent equilibrium.' });
    progress(`Completed ${phase.label}`, begin + span);
  });
  progress('Layered elastic analysis complete', 100);
  return { engineVersion: ADVANCED_ENGINE_VERSION, analysisType: 'layered-linear-elasticity', elementType: mesh.elementType, mesh, reference, cases,
    usedParameterKeys: ['E', 'nu', 'gammaDry', 'gammaSat', 'c/phi (effective local diagnostic)', 'su (undrained local diagnostic)', 'geometry', 'water heads', 'loads', 'phase factors'],
    inventoryOnlyParameterKeys: ['psi', 'kx', 'ky', 'kz', 'K0'],
    assumptions: [
      `Independent small-strain isotropic layered linear-elastic ${quadratic ? '10-node quadratic tetrahedral' : '4-node linear tetrahedral'} FEM. Each horizontal soil boundary is a conforming mesh interface. There is no plastic return mapping, strength-reduction analysis or global factor of safety.`,
      'Coordinates x across-bank, y vertical/elevation, z along-bank. Units m, kN, kPa. Stress [xx,yy,zz,xy,yz,zx] is tension positive; strain uses engineering shear [exx,eyy,ezz,gxy,gyz,gzx].',
      'Per-element E, nu, dry and saturated unit weight enter the stiffness and force assembly. Layer boundaries and properties remain model assumptions unless explicitly confirmed from investigation records.',
      'The reference is an elastic gravity/prescribed-water equilibrium from an artificial stress-free state. It is not K0 initialization or observed settlement. Default reference has no surcharge or riprap surface load.',
      'Every enabled phase is independently equilibrated with the specified water heads and load factors. parentId only defines a difference baseline; soil activation, excavation, plastic memory, consolidation and staged construction history are not simulated.',
      'Case displacements are differences from the common reference. phaseDisplacements are differences from the selected parent. Stress and strain outputs are absolute element-average model fields; phaseEffectiveStress and phaseStrain contain parent differences. Tet10 retains four integration-point stresses and strains per element.',
      'Element pore pressure is the exact volume-average gammaW*max(head-y,0). nodalPorePressure is evaluated at nodes. Total tension-positive stress is effective stress minus pore pressure times the identity.',
      'Internal heads are prescribed. kx, ky and kz are stored in m/s but do not affect this elastic solve; no steady or transient groundwater flow is calculated. K0 and dilation psi are stored but inactive.',
      'Effective-strength materials use local Mohr–Coulomb radius/capacity diagnostics. For materials marked undrained, utilization is N/A and undrainedShearRatio compares the pressure-invariant stress radius with supplied su only. It does not turn this into an undrained constitutive analysis or generate excess pore pressures.',
      'Tensile effective states have no reported strength ratio. Tet10 element strength ratios use the maximum sampled integration-point ratio and are N/A if any integration point is tensile. Exceedance counts are checks on elastic stress, not simulated plastic zones or proof of failure. Unknown source clay cohesion is not automatically interpreted as effective c-prime.',
      'Soil weight uses total dry/saturated unit weights and consistent pore-pressure equivalent forces; exposed top boundaries carry external hydrostatic traction. Base is fixed in XYZ, x sides are x rollers, and z ends are z rollers.',
      'Riprap is a phase-scaled equivalent surface weight with submerged-weight approximation. Sand veneer, toe key, interfaces and concrete members have no separate finite elements. The horizontal sand-fill material layer, if assigned, is a distinct bulk-soil idealization.',
      'Surcharge acts on a finite crest rectangle centered along z; its footprint and wet interfaces are integrated by clipping. Each phase scales the declared surcharge intensity and riprap load.',
      'Mesh convergence, domain sensitivity, pore-pressure boundary justification, source parameter interpretation and independent model comparison remain required before project design use.',
    ],
  };
}
