// One-command serial reproduction, intentionally excluded from routine CI.
// Reuse retained raw data only after checking the source against its inputs.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { bankInputs, bankPath, scenarios, solveBank } from '../teamg/drawdown.mjs';
import { audit } from './diagnostics.mjs';
import { variants } from './sensitivity.mjs';

await mkdir('runs/teamg',{recursive:true});
const path=id=>'runs/r17/'+id+'.json';
function launch(script,...args){
  const p=spawnSync(process.execPath,['investigation/'+script+'.mjs',...args],{stdio:'inherit'});
  if(p.status!==0){
    console.error(script,args,'failed',p.error??p.status);
    process.exitCode=1;
  }
}
for(const id of Object.keys(scenarios)){
  for(const mode of ['elastic',id==='A'?'plastic':'tight']){
    const file=bankPath(id,mode,1);
    if(!existsSync(file))await writeFile(file,JSON.stringify(solveBank(id,mode)),{flag:'wx'});
    audit(JSON.parse(await readFile(file)),bankInputs(id,mode));
  }
  if(!existsSync(path('plastic-'+id)))launch('plastic',id);
  if(!existsSync(path('refill-'+id)))launch('recovery',id);
  if(!existsSync(path('strength-'+id)))launch('strength',id);
  if(['A','F'].includes(id)&&!existsSync(path('strength-extended-'+id)))launch('strength',id,'--extend');
}
for(const id of Object.keys(variants))if(!existsSync(path('trial-'+id)))launch('sensitivity',id);
for(const id of [...Object.keys(variants),'k0','wide'])if(!existsSync(path('mc-'+id)))launch('refine',id);
for(const key of ['history','strength','sensitivity','recovery'])launch('extract',key);
if(!process.exitCode)launch('view');
