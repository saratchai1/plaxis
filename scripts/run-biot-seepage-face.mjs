import { mkdir, writeFile } from 'node:fs/promises';
import { runAtmosphericBank, trialAtmosphericBank } from '../web/soil3d/biot-bank-seepage.mjs';
const input=trialAtmosphericBank(),flags=process.argv.slice(2);
if(flags.includes('--coarse'))input.flow.mechanical.resolution='coarse';
if(flags.includes('--half-dt')){input.maxDt/=2;input.drawdownDt/=2;}
if(flags.includes('--one-day')){input.flow.durationDays=1;input.outputDays=[0,.25,1];}
const suffix=flags.includes('--coarse')?'coarse':flags.includes('--half-dt')?'half-dt':flags.includes('--one-day')?'one-day':'preview';
const result=runAtmosphericBank(input,{onStep:v=>{const {activeSetTrace,...summary}=v;console.log(JSON.stringify(summary));}});
await mkdir('dist',{recursive:true});
const name='dist/S6006-Biot-SeepageFace-'+suffix;
await writeFile(name+'.json',JSON.stringify(result,null,2));
const table=['day,river_m,probe_kPa,max_delta_u_mm,min_pressure_kPa,negative_nodes,negative_gauss,active_face_nodes,exposed_inflow_m3,exposed_outflow_m3,net_boundary_m3,balance_m3',...result.snapshots.map(s=>[s.time,s.river,s.probePressure,s.maxDisplacement*1000,s.pressureDiagnostics.min,s.pressureDiagnostics.negativeNodes,s.pressureDiagnostics.negativeGauss,s.faceAudit.activeNodes,s.exposedDrainInflow,s.exposedDrainOutflow,s.netBoundaryInflow,s.cumulativeWaterBalance].join(','))].join('\n');
await writeFile(name+'.csv',table+'\n');
console.log(JSON.stringify({status:result.status,reason:result.reason,sizes:result.sizes,lastTime:result.lastTime,initialAudit:result.initialAudit,steps:result.steps.length,snapshots:result.snapshots.map(s=>({time:s.time,probe:s.probePressure,maxDisplacementMm:s.maxDisplacement*1000,negativeNodes:s.pressureDiagnostics.negativeNodes,negativeGauss:s.pressureDiagnostics.negativeGauss,balance:s.cumulativeWaterBalance,exposedInflow:s.exposedDrainInflow,exposedOutflow:s.exposedDrainOutflow,face:s.faceAudit})),certifiedFS:result.certifiedFS}));
if(result.status!=='complete')process.exitCode=2;
