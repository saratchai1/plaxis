import { mkdir, writeFile } from 'node:fs/promises';
import { runBiotBank, trialBiotBank } from '../web/soil3d/biot-bank.mjs';
const input=trialBiotBank();
const flags=process.argv.slice(2);
if(flags.includes('--coarse'))input.flow.mechanical.resolution='coarse';
if(flags.includes('--half-dt')){input.maxDt/=2;input.drawdownDt/=2;}
if(flags.includes('--one-day')){input.flow.durationDays=1;input.outputDays=[0,.25,1];}
const suffix=flags.includes('--coarse')?'coarse':flags.includes('--half-dt')?'half-dt':flags.includes('--one-day')?'one-day':'preview';
const result=runBiotBank(input,{onStep:v=>console.log(JSON.stringify(v))});
await mkdir('dist',{recursive:true});
const name='dist/S6006-Biot-Bank-'+suffix;
await writeFile(name+'.json',JSON.stringify(result,null,2));
const table=['day,river_m,probe_kPa,max_delta_u_mm,min_pressure_kPa,negative_nodes,negative_gauss,net_boundary_m3,balance_m3,exposed_inflow_m3',...result.snapshots.map(s=>[s.time,s.river,s.probePressure,s.maxDisplacement*1000,s.pressureDiagnostics.min,s.pressureDiagnostics.negativeNodes,s.pressureDiagnostics.negativeGauss,s.netBoundaryInflow,s.cumulativeWaterBalance,s.exposedDrainInflow].join(','))].join('\n');
await writeFile(name+'.csv',table+'\n');
console.log(JSON.stringify({status:result.status,reason:result.reason,sizes:result.sizes,lastTime:result.lastTime,snapshots:result.snapshots.map(s=>({time:s.time,probe:s.probePressure,maxDisplacementMm:s.maxDisplacement*1000,negativeNodes:s.pressureDiagnostics.negativeNodes,negativeGauss:s.pressureDiagnostics.negativeGauss,balance:s.cumulativeWaterBalance})),certifiedFS:result.certifiedFS}));
if(result.status!=='complete')process.exitCode=2;
