import { mkdir, writeFile } from 'node:fs/promises';
import { runUnsaturatedBank, trialUnsaturatedBank } from '../web/soil3d/biot-bank-unsaturated.mjs';
const input=trialUnsaturatedBank(),flags=process.argv.slice(2);
if(flags.includes('--coarse'))input.flow.mechanical.resolution='coarse';
if(flags.includes('--half-dt')){input.maxDt/=2;input.drawdownDt/=2;}
if(flags.includes('--one-day')){input.flow.durationDays=1;input.outputDays=[0,.25,1];}
const suffix=flags.includes('--coarse')?'coarse':flags.includes('--half-dt')?'half-dt':flags.includes('--one-day')?'one-day':'preview';
const result=runUnsaturatedBank(input,{onStep:v=>{const {activeSetTrace,trace,...summary}=v;console.log(JSON.stringify(summary));}});
await mkdir('dist',{recursive:true});
const name='dist/S6006-Unsaturated-Biot-'+suffix;
await writeFile(name+'.json',JSON.stringify(result,null,2));
const table=['day,river_m,probe_kPa,max_delta_u_mm,min_effective_saturation,unsaturated_gauss,exposed_inflow_m3,exposed_outflow_m3,retention_change_m3,compression_change_m3,strain_storage_change_m3,net_boundary_m3,balance_m3',...result.snapshots.map(s=>[s.time,s.river,s.probePressure,s.maxDisplacement*1000,s.fields.minSe,s.fields.unsaturatedGauss,s.exposedDrainInflow,s.exposedDrainOutflow,s.retentionChange,s.compressionChange,s.strainStorageChange,s.netBoundaryInflow,s.cumulativeWaterBalance].join(','))].join('\n');
await writeFile(name+'.csv',table+'\n');
console.log(JSON.stringify({status:result.status,reason:result.reason,sizes:result.sizes,lastTime:result.lastTime,initialAudit:result.initialAudit,steps:result.steps.length,snapshots:result.snapshots.map(s=>({time:s.time,probe:s.probePressure,maxDisplacementMm:s.maxDisplacement*1000,minSe:s.fields.minSe,unsaturatedGauss:s.fields.unsaturatedGauss,balance:s.cumulativeWaterBalance,exposedInflow:s.exposedDrainInflow,exposedOutflow:s.exposedDrainOutflow,strainStorageChange:s.strainStorageChange,retentionChange:s.retentionChange})),certifiedFS:result.certifiedFS}));
if(result.status!=='complete')process.exitCode=2;
