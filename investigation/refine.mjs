import { bankInputs } from '../teamg/drawdown.mjs';
import { runCoupledPlasticBank } from '../web/soil3d/biot-bank-plastic.mjs';
import { trial, variants } from './sensitivity.mjs';
import { run } from './plastic.mjs';
import { pathToFileURL } from 'node:url';

export function plasticTrial(id) {
  if(!Object.hasOwn(variants,id) && !['k0','wide'].includes(id))throw Error('Unknown sensitivity case');
  const c={...bankInputs('A','tight'),...trial(variants[id]),krylovTarget:.02,krylovLimit:64,maxIterations:60};
  // Coupled plasticity has independent mechanical/fluid residual controls.
  c.tolerance=bankInputs('A','tight').tolerance;
  const p=c.flow.mechanical.project;
  if(id==='k0')c.initialStress={method:'k0-overburden',materials:p.layers.map(l=>({id:l.materialId,OCR:1}))};
  if(id==='wide')p.geometry.crestWidth*=2;
  return c;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  for(const id of process.argv.slice(2))await run('mc-'+id,plasticTrial(id),runCoupledPlasticBank);
}
