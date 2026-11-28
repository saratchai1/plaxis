/**
 * Independent verification against closed-form geometry and continuum results.
 * These are mathematical fixtures, not calibration of S6006 ground properties.
 * Some load-isolation fixtures use zero soil density outside the UI input range.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultProject } from '../../web/soil3d/project.mjs';
import {
  assembleForces, buildMesh, clippedTetraIntegrals,
  createElasticSystem, solveElasticSystem,
} from '../../web/soil3d/fem.mjs';

function close(actual, expected, message, relative = 2e-8, absolute = 2e-9) {
  assert.ok(Number.isFinite(actual), `${message}: nonfinite value`);
  assert.ok(Math.abs(actual - expected) <= absolute + relative * Math.abs(expected),
    `${message}: expected ${expected}; got ${actual}`);
}

function triangleArea(points) {
  const a = points[1].map((value, i) => value - points[0][i]);
  const b = points[2].map((value, i) => value - points[0][i]);
  return Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2;
}

// Rectangular column assembled independently from the production bank mesher.
// Every horizontal layer has four corner nodes; sides are normal rollers.
function columnMesh(height = 4, width = 2, length = 3, layers = 9) {
  const nodes = [], elements = [];
  for (let layer = 0; layer <= layers; layer++) {
    const y = height * layer / layers;
    nodes.push([0, y, 0], [width, y, 0], [0, y, length], [width, y, length]);
  }
  const split = [[0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7], [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7]];
  for (let layer = 0; layer < layers; layer++) {
    const lo = layer * 4, hi = lo + 4;
    const cube = [lo, lo + 1, hi, hi + 1, lo + 2, lo + 3, hi + 2, hi + 3];
    split.forEach(tet => elements.push(tet.map(i => cube[i])));
  }
  const top = layers * 4;
  const surface = [
    { nodes: [top, top + 2, top + 3], kind: 'top' },
    { nodes: [top, top + 3, top + 1], kind: 'top' },
  ];
  return { nodes, elements, surface, bounds: { min: [0, 0, 0], max: [width, height, length] } };
}

test('independent clipped-tetra mass moments match analytic similar-tetra subtraction', () => {
  const points = [[0, 0, 0], [2, 0, 0], [0, 3, 0], [0, 0, 4]];
  const volume = 4, height = 3;
  for (const fraction of [0.07, 0.37, 0.83]) {
    const head = height * fraction, cap = 1 - fraction;
    const expectedVolume = volume * (1 - cap ** 3);
    const baseMoment = volume * (1 - cap ** 4) / 4;
    const highMoment = volume * (1 - cap ** 3 * (1 + 3 * fraction)) / 4;
    const expected = [baseMoment, baseMoment, highMoment, baseMoment];
    for (const permutation of [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1]]) {
      const clipped = clippedTetraIntegrals(permutation.map(i => points[i]), head);
      close(clipped.volume, expectedVolume, `wet volume at ${fraction}`, 1e-12);
      clipped.shapeIntegrals.forEach((value, i) => close(value, expected[permutation[i]], `parent shape integral ${i}`, 1e-12));
      close(clipped.shapeIntegrals.reduce((a, b) => a + b, 0), clipped.volume, 'partition of unity', 1e-12);
      close(clipped.headIntegral, head * expectedVolume - height * highMoment, 'integral of head minus elevation', 1e-12);
    }
  }
});

test('independent mixed wet/dry column matches analytical mean settlement, stress and total reaction', () => {
  const height = 4, width = 2, length = 3, area = width * length, volume = area * height;
  const project = createDefaultProject();
  project.geometry = { ...project.geometry, toeElevation: 0, crestElevation: height, rockThickness: 0, segmentLength: length };
  project.loads.surcharge = 0;
  const mesh = columnMesh(height, width, length);
  const system = createElasticSystem(mesh, project.material);
  const { E, nu, gammaDry, gammaSat } = project.material, gammaW = project.water.gammaW;
  const confinedModulus = E * (1 - nu) / ((1 + nu) * (1 - 2 * nu));
  const elasticK0 = nu / (1 - nu);
  // First case cuts the tetrahedra; the second also tests a ponded top pressure.
  for (const head of [1.37, 4.83]) {
    const wetHeight = Math.min(height, head), dryHeight = height - wetHeight;
    const load = assembleForces(project, mesh, { riverLevel: head, groundwaterLevel: head, includeSurcharge: false });
    const solution = solveElasticSystem(system, load, { tolerance: 1e-11, maxIterations: 4000 });
    // Integral of effective vertical overburden over the column height.
    const effectiveStressIntegral = (gammaDry * (height ** 2 - wetHeight ** 2) + (gammaSat - gammaW) * wetHeight ** 2) / 2;
    const expectedMeanTop = -effectiveStressIntegral / confinedModulus;
    let surfaceIntegral = 0;
    for (const face of mesh.surface) {
      const a = triangleArea(face.nodes.map(i => mesh.nodes[i]));
      surfaceIntegral += a * face.nodes.reduce((sum, i) => sum + solution.displacements[3 * i + 1], 0) / 3;
    }
    close(surfaceIntegral / area, expectedMeanTop, `area-weighted settlement at water level ${head}`, 2e-8, 2e-11);
    const meanStress = [0, 0, 0];
    system.tetrahedra.forEach((tet, i) => meanStress.forEach((_, axis) => {
      meanStress[axis] += solution.effectiveStress[i][axis] * tet.volume / volume;
    }));
    const expectedVertical = -effectiveStressIntegral / height;
    close(meanStress[1], expectedVertical, 'volume-mean vertical effective stress');
    close(meanStress[0], elasticK0 * expectedVertical, 'volume-mean x effective stress');
    close(meanStress[2], elasticK0 * expectedVertical, 'volume-mean z effective stress');
    const topWater = gammaW * Math.max(0, head - height) * area;
    const totalGravity = area * (gammaDry * dryHeight + gammaSat * wetHeight);
    close(solution.solver.supportReaction[1], totalGravity + topWater, 'total vertical support reaction');
    assert.ok(solution.solver.reactionBalance < 1e-9, 'equilibrium must balance independently of stress interpretation');
  }
});

test('independent hydrostatic force and moment on the inclined bank match continuum integrals', () => {
  const project = createDefaultProject();
  project.analysis.mesh = 'coarse';
  project.material.gammaDry = 0;
  project.material.gammaSat = 0;
  project.geometry.rockThickness = 0;
  project.loads.surcharge = 0;
  const mesh = buildMesh(project), g = project.geometry, gamma = project.water.gammaW;
  const depth = 1.73, riverLevel = g.toeElevation + depth;
  const f = assembleForces(project, mesh, { riverLevel, groundwaterLevel: mesh.bounds.min[1] - 1, includeSurcharge: false });
  const force = [0, 0, 0];
  let momentAboutToeZ = 0;
  mesh.nodes.forEach(([x, y], node) => {
    for (let axis = 0; axis < 3; axis++) force[axis] += f[3 * node + axis];
    momentAboutToeZ += x * f[3 * node + 1] - (y - g.toeElevation) * f[3 * node];
  });
  const factor = gamma * g.segmentLength;
  close(force[0], factor * depth ** 2 / 2, 'horizontal water thrust');
  close(force[1], -factor * (g.riverBench * depth + g.slopeHV * depth ** 2 / 2), 'vertical water thrust');
  close(force[2], 0, 'longitudinal water thrust');
  close(momentAboutToeZ, factor * (depth * g.riverBench ** 2 / 2 - (g.slopeHV ** 2 + 1) * depth ** 3 / 6), 'moment of nodal water loads about toe');
});

test('independent off-grid crest surcharge preserves footprint centroid as well as resultant', () => {
  const project = createDefaultProject();
  project.analysis.mesh = 'coarse';
  project.material.gammaDry = 0;
  project.material.gammaSat = 0;
  project.geometry.rockThickness = 0;
  project.loads = { ...project.loads, surcharge: 13.9, surchargeWidth: 6.27, surchargeLength: 7.83, surchargeOffset: 2.31 };
  const mesh = buildMesh(project), g = project.geometry, l = project.loads;
  const below = mesh.bounds.min[1] - 1;
  const f = assembleForces(project, mesh, { riverLevel: below, groundwaterLevel: below });
  let vertical = 0, xMoment = 0, zMoment = 0;
  mesh.nodes.forEach(([x, , z], node) => {
    const fy = f[3 * node + 1];
    vertical += fy; xMoment += x * fy; zMoment += z * fy;
    close(f[3 * node], 0, 'surcharge x component');
    close(f[3 * node + 2], 0, 'surcharge z component');
  });
  const total = -l.surcharge * l.surchargeWidth * l.surchargeLength;
  const centerX = (g.crestElevation - g.toeElevation) * g.slopeHV + l.surchargeOffset + l.surchargeWidth / 2;
  close(vertical, total, 'surcharge total force');
  close(xMoment, total * centerX, 'surcharge cross-section first moment');
  close(zMoment, total * g.segmentLength / 2, 'surcharge longitudinal first moment');
});
