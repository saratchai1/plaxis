import { mkdir, writeFile } from 'node:fs/promises';
import { runCoupledPlasticBank, trialCoupledPlasticBank } from '../web/soil3d/biot-bank-plastic.mjs';
import { dailyOutputDays } from './daily-output-days.mjs';
const input=trialCoupledPlasticBank(),flags=process.argv.slice(2);
if(flags.includes('--coarse'))input.flow.mechanical.resolution='coarse';
if(flags.includes('--half-dt')){input.maxDt/=2;input.drawdownDt/=2;}
if(flags.includes('--mild'))input.flow.finalRiver=input.flow.initialRiver-2.2; // explicit 2.2 m comparison only
if(flags.includes('--k0')||flags.includes('--k0-ocr2')){
 const used=new Set(input.flow.mechanical.project.layers.map(l=>l.materialId));
 input.initialStress={method:'k0-overburden',materials:input.flow.mechanical.materials.filter(m=>used.has(m.id)).map(m=>({id:m.id,OCR:flags.includes('--k0-ocr2')?2:1}))};
}
if(flags.includes('--one-day')){input.flow.durationDays=1;input.outputDays=[0,.25,1];}
const daily=flags.includes('--daily-frames');
if(daily)input.outputDays=dailyOutputDays(input.outputDays,input.flow.durationDays);
const suffix=(flags.includes('--k0-ocr2')?'k0-ocr2':flags.includes('--k0')?'k0-nc':flags.includes('--coarse')?'coarse':flags.includes('--half-dt')?'half-dt':flags.includes('--mild')?'mild':flags.includes('--one-day')?'one-day':'preview')+(daily?'-daily':'');
const result=runCoupledPlasticBank(input,{onStep:v=>{const {activeSetTrace,trace,...summary}=v;console.log(JSON.stringify(summary));}});
await mkdir('dist',{recursive:true});
const name='dist/S6006-Coupled-Plastic-'+suffix;
await writeFile(name+'.json',JSON.stringify(result,null,2));
const table=['day,river_m,probe_kPa,max_delta_u_mm,min_Se,plastic_points_since_high,active_points,max_plastic_since_high,integrated_plastic_volume_m3,exposed_inflow_m3,exposed_outflow_m3,strain_storage_change_m3,net_boundary_m3,balance_m3',...result.snapshots.map(s=>[s.time,s.river,s.probePressure,s.maxDisplacement*1000,s.fields.minSe,s.fields.plasticPointsSinceHigh,s.fields.activePoints,s.fields.maxPlasticSinceHigh,s.fields.integratedPlasticVolumetricStrain,s.exposedDrainInflow,s.exposedDrainOutflow,s.strainStorageChange,s.netBoundaryInflow,s.cumulativeWaterBalance].join(','))].join('\n');
await writeFile(name+'.csv',table+'\n');
console.log(JSON.stringify({status:result.status,reason:result.reason,lastTime:result.lastTime,init:result.initialAudit,steps:result.steps.length,snapshots:result.snapshots.map(s=>({time:s.time,probe:s.probePressure,maxDisplacementMm:s.maxDisplacement*1000,plasticPoints:s.fields.plasticPointsSinceHigh,activePoints:s.fields.activePoints,plasticVol:s.fields.integratedPlasticVolumetricStrain,balance:s.cumulativeWaterBalance,inflow:s.exposedDrainInflow})),certifiedFS:result.certifiedFS}));
if(result.status!=='complete')process.exitCode=2;
