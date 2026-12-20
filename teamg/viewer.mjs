// Derive the local viewer only from a full, accepted E history. Never commit raw fields.
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {buildOutput3D,renderOutput3D} from '../web/soil3d/output3d.mjs';
import {bankInputs,bankPath,solveBank} from './drawdown.mjs';
import assert from 'node:assert/strict';

const path=bankPath('E','tight',1);
let run;
try {
  run=JSON.parse(await readFile(path,'utf8'));
} catch(e) {
  if(e.code!=='ENOENT')throw e;
  await mkdir('runs/teamg',{recursive:true});
  run=solveBank('E','tight');
  await writeFile(path,JSON.stringify(run));
}
const report=JSON.parse(await readFile('reports/teamg-drawdown-tight-BCDEF.json','utf8'));
const record=report.scenarios.find(s=>s.id==='E');
assert.equal(run.inputHash,record.inputHash,'Input revision differs from scenario E');
assert.deepEqual(run.snapshots.map(s=>s.time),bankInputs('E','tight').outputDays);
const data=buildOutput3D({coupled:[run]});
const dataset=data.datasets[0];
for(const s of dataset.states)
  assert.ok(Math.abs(s.max-record.observations[s.time].maxDisplacement_mm)<1e-5,'Displacement mismatch on day '+s.time);
dataset.description+=' · S6006 E · '+run.calculatedAt+' · '+run.inputHash;
await mkdir('web/workbench-data',{recursive:true});
await writeFile('web/workbench-data/day30.html',renderOutput3D(data));
console.log('Verified '+dataset.states.length+' daily checkpoints. Open /workbench-data/day30.html via npm run dev.');
