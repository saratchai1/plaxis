import {parentPort,workerData} from 'node:worker_threads';
import {dispatch} from '../web/model.mjs';
import {solveColumn} from '../web/column-solve.mjs';
const {model,text}=workerData;
const result=dispatch(model,new Map([['confined-column', m=>solveColumn({parameters:m.parameters,text})]]));
const maxError=Math.max(...result.refined.samples.map(s=>Math.abs(s.error_mm)));
const settlement=result.refined.samples.at(-1).settlement_mm;
result.verification={maxError_mm:maxError,settlement_mm:settlement,
  spatialChange_mm:result.spatial.samples.at(-1).settlement_mm-result.coarse.samples.at(-1).settlement_mm,
  temporalChange_mm:settlement-result.spatial.samples.at(-1).settlement_mm};
if (!Number.isFinite(maxError+settlement)) throw Error('Nonfinite solution');
parentPort.postMessage(result);
