import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { restoreBankSafety, continueCoupledSafety } from '../web/soil3d/coupled-safety.mjs';
const args=process.argv.slice(2),source=args[0];
if(!source)throw Error('Usage: node scripts/run-coupled-safety.mjs <coupled result JSON> [--mode=frozen-pressure|sealed-fluid] [--max=1.5] [--increment=.1]');
function arg(name,fallback){const x=args.find(v=>v.startsWith('--'+name+'='));return x?x.slice(name.length+3):fallback;}
const result=JSON.parse(await readFile(source,'utf8')),restored=restoreBankSafety(result);
const mode=arg('mode','frozen-pressure'),maxMultiplier=Number(arg('max','1.5')),increment=Number(arg('increment','.1'));
const safety=continueCoupledSafety(restored.model,restored.state,{mode,maxMultiplier,increment,minIncrement:increment/4,onStep:v=>console.log(JSON.stringify(v))});
const output={source:restored.source,inputs:result.inputs,mesh:result.mesh,safety};
await mkdir('dist',{recursive:true});
const name='dist/S6006-Coupled-Safety-day'+restored.source.time+'-'+mode;
await writeFile(name+'.json',JSON.stringify(output,null,2));
const csv=['multiplier,accepted,delta_u_mm,max_pressure_change_kPa,plastic_points,active_points,plastic_norm,fluid_content_change_m3,force_residual,fluid_residual,reason',...safety.attempts.map(r=>[r.multiplier,r.accepted,r.maxDisplacementMm??'',r.maxPressureChangeKPa??'',r.plasticPoints??'',r.activePoints??'',r.maxPlastic??'',r.netFluidContentChange??'',r.mechanicalResidual??'',r.fluidRelative??'',JSON.stringify(r.reason??'')].join(','))].join('\n');
await writeFile(name+'.csv',csv+'\n');
console.log(JSON.stringify({source:restored.source,mode,lastConverged:safety.lastConverged,firstUnresolved:safety.firstUnresolved,termination:safety.termination,certifiedFS:null,accepted:safety.accepted.length-1,attempts:safety.attempts.length}));
// Numerical stop is an admissible diagnostic result, never a success claim
// for collapse. Fail the workflow if no strength increment was accepted.
if(safety.lastConverged<=1&&maxMultiplier>1)process.exitCode=2;
