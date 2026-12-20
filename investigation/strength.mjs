import { bankInputs, bankPath } from '../teamg/drawdown.mjs';
import { sha256Text } from '../web/soil3d/advanced-project.mjs';
import { restoreBankSafety, continueCoupledSafety } from '../web/soil3d/coupled-safety.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

// v5 terminal checkpoints end exactly at low water, before the new hold.
// restoreBankSafety independently rebuilds the model and audits the state.
await mkdir('runs/r17',{recursive:true});
for (const id of process.argv[2]||'ABCDEF') {
  const mode=id==='A'?'plastic':'tight';
  const result=JSON.parse(await readFile(bankPath(id,mode,1)));
  if(result.inputHash!==sha256Text(JSON.stringify(bankInputs(id,mode)))) throw Error('Unexpected case');
  const {model,state,source}=restoreBankSafety(result);
  const extended=process.argv.includes('--extend');
  const settings={mode:'frozen-pressure',maxMultiplier:extended?3:1.5,increment:.1,minIncrement:.025,maxAttempts:extended?24:8};
  const start=performance.now();
  const safety=continueCoupledSafety(model,state,settings);
  const elapsedMs=performance.now()-start;
  console.log(id,safety.lastConverged,safety.termination,elapsedMs);
  await writeFile('runs/r17/strength-'+(extended?'extended-':'')+id+'.json',
    JSON.stringify({source,settings,safety,elapsedMs,inputHash:result.inputHash}),{flag:'wx'});
}
