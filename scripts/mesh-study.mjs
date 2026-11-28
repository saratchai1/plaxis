import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdvancedProject, normalizeAdvancedProject, advancedProjectHash } from '../web/soil3d/advanced-project.mjs';
import { solveAdvancedProject } from '../web/soil3d/advanced-fem.mjs';
import { tetraGeometry } from '../web/soil3d/fem.mjs';
import { tet10Shape } from '../web/soil3d/tet10.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const norm = v => Math.hypot(...v);
const difference = (a, b) => a.map((v, i) => v - b[i]);
const percent = (value, reference) => Math.abs(reference) > 1e-12 ? 100 * (value - reference) / Math.abs(reference) : null;

/** Evaluate the same physical point on every mesh. No nearest-node snapping. */
function locateProbe(mesh, point) {
  const candidates = [];
  mesh.elements.forEach((ids, element) => {
    const points = ids.map(id => mesh.nodes[id]);
    if ([0, 1, 2].some(a => point[a] < Math.min(...points.map(p => p[a])) - 1e-8 || point[a] > Math.max(...points.map(p => p[a])) + 1e-8)) return;
    const { gradients } = tetraGeometry(points.slice(0, 4)), delta = difference(point, points[0]);
    const bary = gradients.map((g, i) => g.reduce((s, v, a) => s + v * delta[a], i === 0 ? 1 : 0));
    if (bary.every(w => w >= -1e-8 && w <= 1 + 1e-8)) {
      const weights = ids.length === 10 ? tet10Shape(bary) : bary;
      const reconstructed = [0, 1, 2].map(a => points.reduce((sum, p, i) => sum + weights[i] * p[a], 0));
      if (norm(difference(reconstructed, point)) > 1e-7 || Math.abs(weights.reduce((a, b) => a + b, 0) - 1) > 1e-8) throw new Error('Probe barycentric reconstruction failed.');
      candidates.push({ element, ids, weights });
    }
  });
  if (!candidates.length) throw new Error('The physical probe is not inside any tetrahedron.');
  return candidates;
}

function interpolateProbe(candidates, displacements) {
  const samples = candidates.map(({ ids, weights }) => [0, 1, 2].map(a => ids.reduce((sum, id, i) => sum + weights[i] * displacements[id][a] * 1000, 0)));
  const vectorMm = [0, 1, 2].map(a => samples.reduce((sum, v) => sum + v[a], 0) / samples.length);
  const sharedFaceSpreadMm = Math.max(...samples.map(v => norm(difference(v, vectorMm))));
  if (sharedFaceSpreadMm > 1e-5) throw new Error('Displacement interpolation is not continuous at the physical probe.');
  return { vectorMm, magnitudeMm: norm(vectorMm), sharedFaceSpreadMm, containingElements: candidates.length };
}

/** Reproducible numerical study; runtimes and timestamps are observations. */
export async function runMeshStudy(input = createAdvancedProject()) {
  const baseProject = normalizeAdvancedProject(input);
  const g = baseProject.geometry, l = baseProject.loads;
  const probe = {
    name: 'Crest surcharge-patch centre',
    coordinates: [(g.crestElevation - g.toeElevation) * g.slopeHV + l.surchargeOffset + l.surchargeWidth / 2, g.crestElevation, g.segmentLength / 2],
    coordinateUnits: 'm', displacementUnits: 'mm', interpolation: `${baseProject.analysis.elementType === 'tet10' ? 'Tet10 quadratic' : 'Tet4 linear'} shape functions at exact barycentric location; no nearest-node substitution`,
  };
  const levels = [];
  for (const level of ['coarse', 'standard', 'fine']) {
    const project = normalizeAdvancedProject({ ...baseProject, analysis: { ...baseProject.analysis, mesh: level } });
    const started = performance.now(), result = solveAdvancedProject(project), elapsedMs = performance.now() - started;
    const candidates = locateProbe(result.mesh, probe.coordinates);
    const solvers = [result.reference.solver, ...result.cases.map(c => c.solver)];
    if (!solvers.every(s => s.converged && s.relativeResidual <= project.analysis.tolerance)) throw new Error(`${level} did not meet its algebraic solver tolerance.`);
    const phases = result.cases.map(c => {
      let node = 0;
      for (let i = 1; i < c.magnitude.length; i++) if (c.magnitude[i] > c.magnitude[node]) node = i;
      return { id: c.id, label: c.label, parentId: c.parentId,
        globalMaximumDisplacementMm: c.summary.maxDisplacementMm,
        globalMaximumCoordinates: result.mesh.nodes[node], globalMaximumNode: node,
        probe: interpolateProbe(candidates, c.displacements),
        relativeResidual: c.solver.relativeResidual, reactionBalance: c.solver.reactionBalance, iterations: c.solver.iterations,
        tensionElements: c.summary.tensionElements, excludedElements: c.summary.excludedElements,
      };
    });
    levels.push({ level, elementType: result.elementType, projectHash: await advancedProjectHash(project), nodes: result.mesh.nodes.length, elements: result.mesh.elements.length,
      elapsedMs, maximumRelativeResidual: Math.max(...solvers.map(s => s.relativeResidual)),
      maximumReactionBalance: Math.max(...solvers.map(s => s.reactionBalance)),
      minimumElementVolume: result.mesh.quality.minVolume, maximumAspectRatio: result.mesh.quality.maxAspectRatio,
      volumeRelativeError: result.mesh.quality.volumeRelativeError, phases,
    });
  }
  const comparisons = levels.slice(1).map((current, index) => {
    const previous = levels[index];
    return { from: previous.level, to: current.level,
      phases: current.phases.map(c => {
        const p = previous.phases.find(p => p.id === c.id);
        return { id: c.id,
          globalMaximumChangePercent: percent(c.globalMaximumDisplacementMm, p.globalMaximumDisplacementMm),
          probeMagnitudeChangePercent: percent(c.probe.magnitudeMm, p.probe.magnitudeMm),
          probeVectorChangeMm: norm(difference(c.probe.vectorMm, p.probe.vectorMm)),
          probeVectorChangePercent: p.probe.magnitudeMm > 1e-12 ? 100 * norm(difference(c.probe.vectorMm, p.probe.vectorMm)) / p.probe.magnitudeMm : null,
        };
      }),
    };
  });
  return { schemaVersion: 'riverbank-mesh-study/1', createdAt: new Date().toISOString(), engineVersion: '0.4.0', elementType: baseProject.analysis.elementType,
    runtime: { node: process.version, platform: process.platform, architecture: process.arch },
    project: baseProject, probe, levels, comparisons,
    comparisonDefinition: 'Successive-level signed scalar change = 100*(new-old)/abs(old). Probe vector change uses ||u_new-u_old||/||u_old||. A zero denominator yields null.',
    displacementBasis: 'Each phase minus the bare-bank reference on its own mesh; all physical inputs and layer interfaces are fixed across mesh levels.',
    maximumLocationDefinition: 'Maximum over all corner and midside nodes; this is not an optimized maximum inside the continuous quadratic element field.',
    interpretation: [
      'Three discretizations provide mesh sensitivity evidence, not proof of convergence or a continuum error bound. No project-specific acceptance tolerance is assumed.',
      'A true algebraic residual below tolerance checks the assembled linear system; it does not quantify mesh error, model-form error or parameter uncertainty.',
      'The fixed physical probe avoids confusing a moving mesh node with a change in physical position. Global maxima and their locations are recorded separately.',
      'Stress peaks, corner singularities and local strength-ratio maxima are not used as convergence criteria in this study.',
      'No domain-boundary sensitivity was tested. The same finite domain and roller conditions remain in every run.',
      `This study uses the independent ${baseProject.analysis.elementType} linear-elastic solver. It is not a PLAXIS run or a numerical equivalence certificate.`,
    ],
  };
}

export async function saveMeshStudy(output = path.join(root, 'dist/S6006-Mesh-Study.json')) {
  const study = await runMeshStudy();
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(study, null, 2) + '\n');
  return { study, output };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { study, output } = await saveMeshStudy();
  console.log(JSON.stringify({ output, probe: study.probe.coordinates, levels: study.levels.map(l => ({ level: l.level, nodes: l.nodes, elements: l.elements,
    elapsedMs: Math.round(l.elapsedMs), maxResidual: l.maximumRelativeResidual,
    phases: l.phases.map(p => ({ id: p.id, maxMm: p.globalMaximumDisplacementMm, probeMm: p.probe.magnitudeMm })) })), comparisons: study.comparisons }, null, 2));
}
