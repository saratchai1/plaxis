import { workerData, parentPort } from 'node:worker_threads';
import { solveAdvancedProject } from '../web/soil3d/advanced-fem.mjs';
import { ADVANCED_RESULT_SCHEMA, advancedResultsMatch } from '../web/soil3d/advanced-project.mjs';

const { project, projectHash } = workerData;
const result = {
  project, projectHash, schemaVersion: ADVANCED_RESULT_SCHEMA,
  ...solveAdvancedProject(project),
  calculatedAt: new Date().toISOString(),
};
if (!advancedResultsMatch(project, result)) {
  const diagnostics = [result.reference, ...result.cases].map(({id,solver}) =>
    [id, solver.converged, solver.iterations, solver.relativeResidual]);
  throw new Error('Rejected invalid or unconverged result ' + JSON.stringify(diagnostics));
}
parentPort.postMessage(result);
