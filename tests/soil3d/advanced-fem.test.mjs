import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultProject } from '../../web/soil3d/project.mjs';
import { tetraGeometry, createElasticSystem, solveElasticSystem, assembleForces } from '../../web/soil3d/fem.mjs';
import { buildAdvancedMesh, solveAdvancedProject } from '../../web/soil3d/advanced-fem.mjs';

const close = (actual, expected, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);

function project() {
  const p = createDefaultProject();
  p.analysis.mesh = 'coarse'; p.analysis.tolerance = 1e-9;
  p.materials = [
    { ...p.material, id: 'sand', name: 'Sand', strengthBasis: 'effective', c: 1, phi: 32, E: 20000, gammaDry: 18, gammaSat: 20 },
    { ...p.material, id: 'clay', name: 'Clay', strengthBasis: 'undrained', c: 0, phi: 0, su: 30, E: 40000, gammaDry: 19, gammaSat: 21 },
    { ...p.material, id: 'base', name: 'Base', strengthBasis: 'undrained', c: 0, phi: 0, su: 90, E: 80000, gammaDry: 20, gammaSat: 22 },
  ];
  p.layers = [
    { id: 'fill', name: 'Fill', materialId: 'sand', bottomElevation: 99 },
    { id: 'clay1', name: 'Clay 1', materialId: 'clay', bottomElevation: 94 },
    { id: 'clay2', name: 'Clay 2', materialId: 'base', bottomElevation: 86 },
    { id: 'foundation', name: 'Foundation', materialId: 'base', bottomElevation: 78 },
  ];
  p.initial = { rockFactor: 0, surchargeFactor: 0 };
  p.phases = [
    { id: 'initial', label: 'Initial', parentId: null, riverLevel: 97.3, groundwaterLevel: 97.3, surchargeFactor: 0, rockFactor: 0, enabled: true },
    { id: 'protection', label: 'Protection', parentId: 'initial', riverLevel: 97.3, groundwaterLevel: 97.3, surchargeFactor: 0, rockFactor: 1, enabled: true },
    { id: 'service', label: 'Service', parentId: 'protection', riverLevel: 97.3, groundwaterLevel: 97.3, surchargeFactor: 1, rockFactor: 1, enabled: true },
    { id: 'drawdown', label: 'Drawdown', parentId: 'service', riverLevel: 87.4, groundwaterLevel: 99.1, surchargeFactor: 1, rockFactor: 1, enabled: true },
  ];
  delete p.material; delete p.scenarios;
  return p;
}

/** Two unit cubes stacked vertically; topology is independent of bank mesher. */
function column() {
  const nodes = [];
  for (let y = 0; y <= 2; y++) for (let z = 0; z <= 1; z++) for (let x = 0; x <= 1; x++) nodes.push([x, y, z]);
  const elements = [];
  for (let j = 0; j < 2; j++) {
    const a = j * 4, b = a + 1, c = a + 5, d = a + 4, e = a + 2, f = a + 3, h = a + 6, q = a + 7;
    elements.push(...[[a, b, c, q], [a, c, d, q], [a, d, h, q], [a, h, e, q], [a, e, f, q], [a, f, b, q]]);
  }
  const top = [[8, 11, 9], [8, 10, 11]]; // outward normal +Y
  const surface = top.map(nodes => ({ nodes, kind: 'top', element: 6 }));
  const fixed = nodes.flatMap((p, i) => p[1] === 0 ? [i * 3, i * 3 + 1, i * 3 + 2] : [i * 3, i * 3 + 2]);
  return { nodes, elements, surface, bounds: { min: [0, 0, 0], max: [1, 2, 1] }, fixed };
}

test('heterogeneous serial-column benchmark matches independent compliance solution', () => {
  const mesh = column(), materials = mesh.elements.map((_, e) => ({ E: e < 6 ? 1000 : 2000, nu: 0, gammaDry: 0, gammaSat: 0 }));
  const system = createElasticSystem(mesh, materials, { fixedDofs: mesh.fixed });
  const rhs = new Float64Array(mesh.nodes.length * 3);
  for (const face of mesh.surface) for (const n of face.nodes) rhs[n * 3 + 1] -= 10 * 0.5 / 3;
  const result = solveElasticSystem(system, rhs, { tolerance: 1e-12 });
  for (let n = 0; n < mesh.nodes.length; n++) {
    const y = mesh.nodes[n][1], expected = y <= 1 ? -10 * y / 1000 : -10 / 1000 - 10 * (y - 1) / 2000;
    close(result.displacements[n * 3 + 1], expected, 1e-12);
  }
  for (const s of result.effectiveStress) { close(s[1], -10, 1e-11); for (const i of [0, 2, 3, 4, 5]) close(s[i], 0, 1e-11); }
  close(result.solver.supportReaction[1], 10, 1e-11);
});

test('homogeneous material-array path gives identical stiffness and solution', () => {
  const mesh = column(), material = { E: 2000, nu: 0.25, gammaDry: 18, gammaSat: 20 };
  const old = createElasticSystem(mesh, material, { fixedDofs: mesh.fixed });
  const layered = createElasticSystem(mesh, mesh.elements.map(() => material), { fixedDofs: mesh.fixed });
  assert.deepEqual(layered.values, old.values); assert.deepEqual(layered.colIndex, old.colIndex);
  const rhs = new Float64Array(mesh.nodes.length * 3); rhs[9 * 3 + 1] = -5;
  assert.deepEqual(solveElasticSystem(layered, rhs), solveElasticSystem(old, rhs));
});

test('layered bank mesh conforms to interfaces and independent exact layer volumes', () => {
  const p = project(), mesh = buildAdvancedMesh(p), g = p.geometry;
  let upper = g.crestElevation;
  const run = (g.crestElevation - g.toeElevation) * g.slopeHV, xmax = run + g.crestWidth;
  for (const layer of p.layers) {
    const low = layer.bottomElevation, a = Math.max(low, g.toeElevation), b = upper;
    const below = Math.max(0, Math.min(upper, g.toeElevation) - low) * (xmax + g.riverBench);
    const above = b > a ? xmax * (b - a) - g.slopeHV * ((b - g.toeElevation) ** 2 - (a - g.toeElevation) ** 2) / 2 : 0;
    const expected = (below + above) * g.segmentLength;
    close(mesh.layerStats.find(l => l.id === layer.id).volume, expected, 1e-11);
    mesh.elements.forEach((tet, e) => { if (mesh.elementLayerIds[e] === layer.id) for (const n of tet) assert.ok(mesh.nodes[n][1] >= low - 1e-9 && mesh.nodes[n][1] <= upper + 1e-9); });
    upper = low;
  }
  assert.equal(mesh.quality.conformingLayers, true);
  assert.ok(mesh.quality.volumeRelativeError < 1e-12);
  for (const tet of mesh.elements) assert.ok(tetraGeometry(tet.map(n => mesh.nodes[n])).signedDeterminant > 0);
  assert.ok(mesh.surface.some(f => f.kind === 'top'));
});

test('dry heterogeneous body-force resultant equals sum of layer unit-weight volumes', () => {
  const p = project(), mesh = buildAdvancedMesh(p), map = new Map(p.materials.map(m => [m.id, m]));
  const system = createElasticSystem(mesh, mesh.elementMaterialIds.map(id => map.get(id)));
  const bare = { ...p, material: p.materials[0], geometry: { ...p.geometry, rockThickness: 0 }, loads: { ...p.loads, surcharge: 0 } };
  const rhs = assembleForces(bare, mesh, { riverLevel: 0, groundwaterLevel: 0, includeSurcharge: false }, system.tetrahedra);
  const total = [0, 0, 0]; rhs.forEach((v, i) => total[i % 3] += v);
  close(total[0], 0); close(total[2], 0);
  close(total[1], -mesh.layerStats.reduce((sum, layer) => sum + layer.volume * map.get(layer.materialId).gammaDry, 0), 1e-11);
});

test('hydrostatic submerged column has zero effective stress when unit weight equals water', () => {
  const mesh = column(), m = { E: 1000, nu: 0.2, gammaDry: 9.81, gammaSat: 9.81 };
  const materials = mesh.elements.map((_, e) => ({ ...m, E: e < 6 ? 1000 : 5000 }));
  const system = createElasticSystem(mesh, materials, { fixedDofs: mesh.fixed });
  const p = createDefaultProject(); p.material = m; p.geometry.rockThickness = 0; p.loads.surcharge = 0;
  const rhs = assembleForces(p, mesh, { riverLevel: 3, groundwaterLevel: 3, includeSurcharge: false }, system.tetrahedra);
  const result = solveElasticSystem(system, rhs, { tolerance: 1e-12 });
  for (const u of result.displacements) close(u, 0, 1e-12);
  for (const s of result.effectiveStress) for (const value of s) close(value, 0, 1e-10);
});

test('phase increments telescope, strength bases stay separate and total stress identity holds', () => {
  const p = project(), r = solveAdvancedProject(p);
  assert.equal(r.engineVersion, '0.4.0'); assert.equal(r.cases.length, p.phases.length);
  assert.equal(r.cases[0].summary.maxDisplacementMm, 0);
  const prev = new Map(r.cases.map(c => [c.id, c]));
  for (const c of r.cases) {
    assert.equal(c.solver.converged, true); assert.ok(c.solver.relativeResidual <= p.analysis.tolerance);
    assert.ok(c.solver.reactionBalance < 1e-6);
    const parent = prev.get(c.parentId);
    if (parent) c.displacements.forEach((u, n) => u.forEach((v, a) => close(v, parent.displacements[n][a] + c.phaseDisplacements[n][a], 1e-12)));
    c.effectiveStress.forEach((s, e) => {
      s.forEach((v, a) => close(c.totalStress[e][a], v - (a < 3 ? c.porePressure[e] : 0), 1e-12));
      const material = p.materials.find(m => m.id === r.mesh.elementMaterialIds[e]);
      if (material.strengthBasis === 'undrained') { assert.equal(c.utilization[e], null); assert.equal(c.strengthCriterion[e], 'undrained-shear-diagnostic'); }
      else { assert.equal(c.undrainedShearRatio[e], null); assert.equal(c.strengthCriterion[e], 'effective-mohr-coulomb'); }
      close(c.meanEffectiveCompression[e], -(s[0] + s[1] + s[2]) / 3, 1e-12);
    });
  }
  assert.ok(r.cases[2].summary.maxPhaseDisplacementMm > 0);
  assert.ok(r.cases[3].summary.maxPorePressure > r.cases[2].summary.maxPorePressure);
});

test('doubling every E halves displacement without changing stresses; inventory parameters are inactive', () => {
  const p = project(); p.phases = p.phases.slice(0, 3);
  const doubled = structuredClone(p); doubled.materials.forEach(m => { m.E *= 2; m.psi = 20; m.K0 = 0.9; m.kx = 1e-3; m.ky = 1e-4; m.kz = 1e-3; });
  const a = solveAdvancedProject(p), b = solveAdvancedProject(doubled);
  a.cases.forEach((c, i) => {
    c.displacements.forEach((v, n) => v.forEach((x, axis) => close(b.cases[i].displacements[n][axis] * 2, x, 1e-10)));
    c.effectiveStress.forEach((s, e) => s.forEach((x, axis) => close(b.cases[i].effectiveStress[e][axis], x, 1e-8)));
  });
  assert.deepEqual(a.inventoryOnlyParameterKeys, ['psi', 'kx', 'ky', 'kz', 'K0']);
});

test('unknown layer materials, invalid interfaces and phase ancestry are blocked', () => {
  let p = project(); p.layers[0].materialId = 'missing'; assert.throws(() => buildAdvancedMesh(p), /unknown material/);
  p = project(); p.layers.at(-1).bottomElevation = 79; assert.throws(() => buildAdvancedMesh(p), /model base/);
  p = project(); p.layers[1].bottomElevation = 100; assert.throws(() => buildAdvancedMesh(p), /decrease/);
  p = project(); p.phases[1].parentId = 'future'; assert.throws(() => solveAdvancedProject(p), /earlier enabled phase/);
  p = project(); p.phases[0].enabled = false; assert.throws(() => solveAdvancedProject(p), /earlier enabled phase/);
  p = project(); p.materials[1].su = 0; assert.throws(() => solveAdvancedProject(p), /su > 0/);
});

test('direct mesh API never downgrades an unknown formulation to Tet4', () => {
  for (const elementType of [null, 'tet100', '', 'Tet10']) {
    const p = project();
    p.analysis.elementType = elementType;
    assert.throws(() => buildAdvancedMesh(p), /Unsupported element type/);
  }
});
