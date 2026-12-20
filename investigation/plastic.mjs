import { bankInputs, scenarios } from '../teamg/drawdown.mjs';
import { runCoupledPlasticBank } from '../web/soil3d/biot-bank-plastic.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function schedule(id,hold=7) {
  const days = scenarios[id], c = bankInputs(id,id==='A'?'plastic':'tight');
  c.flow.durationDays = days+hold;
  c.outputDays = Array.from({length:days+hold+1},(_,i)=>i);
  return c;
}

export async function run(id, inputs, solver) {
  const start=performance.now(), calculatedAt=new Date().toISOString();
  let result;
  try {
    result=solver(inputs);
  } catch (e) {result={inputs, status:'failed',reason:e.message};}
  const row={...result, id, calculatedAt, elapsedMs:performance.now()-start, nodeVersion:process.version};
  await mkdir('runs/r17',{recursive:true});
  const path='runs/r17/'+id+'.json';
  await writeFile(path,JSON.stringify(row),{flag:'wx'});
  console.log(id,row.status,row.lastTime,row.reason,row.elapsedMs);
  if (row.status!=='complete') process.exitCode=1;
  return row;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  for (const id of process.argv[2]||'ABCDEF') {
    await run('plastic-'+id,schedule(id),runCoupledPlasticBank);
  }
}
