import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { restoreBankSafety, continueCoupledSafety } from '../web/soil3d/coupled-safety.mjs';
const args=process.argv.slice(2),source=args[0];
if(!source)throw Error('Usage: node scripts/run-coupled-safety.mjs <coupled result JSON> [--mode=frozen-pressure|sealed-fluid] [--max=1.5] [--increment=.1]');
function arg(name,fallback){const x=args.find(v=>v.startsWith('--'+name+'='));return x?x.slice(name.length+3):fallback;}
const result=JSON.parse(await readFile(source,'utf8')),restored=restoreBankSafety(result);
const mode=arg('mode','frozen-pressure'),maxMultiplier=Number(arg('max','1.5')),increment=Number(arg('increment','.1'));
const maxAttempts=Number(arg('attempts','60'));
const kinematicPolicy=arg('kinematic-policy','stop');
const safety=continueCoupledSafety(restored.model,restored.state,{mode,maxMultiplier,increment,minIncrement:increment/4,maxAttempts,kinematicPolicy,onStep:v=>{
 const {localization,...summary}=v;
 const pick=x=>x?.thresholds?.find(t=>t.fraction===.25);
 console.log(JSON.stringify({...summary,localization:localization?{sinceBaselinePeak:localization.sinceBaseline.peak,lastIncrementPeak:localization.lastIncrement.peak,sinceBaseline25:pick(localization.sinceBaseline),lastIncrement25:pick(localization.lastIncrement)}:undefined}));
}});
const output={source:restored.source,inputs:result.inputs,mesh:result.mesh,safety};
await mkdir('dist',{recursive:true});
const name='dist/S6006-Coupled-Safety-day'+restored.source.time+'-'+mode;
await writeFile(name+'.json',JSON.stringify(output,null,2));
const csv=['multiplier,accepted,delta_u_mm,max_pressure_change_kPa,plastic_points,active_points,plastic_norm,fluid_content_change_m3,force_residual,fluid_residual,reason',...safety.attempts.map(r=>[r.multiplier,r.accepted,r.maxDisplacementMm??'',r.maxPressureChangeKPa??'',r.plasticPoints??'',r.activePoints??'',r.maxPlastic??'',r.netFluidContentChange??'',r.mechanicalResidual??'',r.fluidRelative??'',JSON.stringify(r.reason??'')].join(','))].join('\n');
await writeFile(name+'.csv',csv+'\n');

const locCsv=['multiplier,field,relative_threshold,absolute_threshold,peak_equivalent_plastic_shear,selected_gauss,selected_elements,sampled_volume_m3,component_count,largest_component_fraction,largest_component_volume_m3,selected_element_boundary_kinds',...safety.accepted.flatMap(r=>['sinceBaseline','lastIncrement'].flatMap(key=>r.localization[key].thresholds.map(t=>[r.multiplier,key,t.fraction,t.threshold,r.localization[key].peak,t.selectedGauss,t.selectedElements,t.sampledVolume,t.componentCount,t.largestSelectedVolumeFraction,t.largestComponent?.sampledVolume??0,(t.largestComponent?.selectedElementBoundaryKinds??[]).join(';')].join(','))))].join('\n');
await writeFile(name+'-localization.csv',locCsv+'\n');
const kinCsv=['multiplier,screen_status,total_gradient_max,increment_gradient_max,total_strain_max,increment_strain_max,total_min_sampled_J,increment_min_sampled_J,quadratic_strain_bound,total_J_positive_bound',...safety.accepted.map(r=>[r.multiplier,r.kinematics.status,r.kinematics.total.maxGradient,r.kinematics.increment.maxGradient,r.kinematics.total.maxSymmetricStrain,r.kinematics.increment.maxSymmetricStrain,r.kinematics.total.minSampledJacobian,r.kinematics.increment.minSampledJacobian,r.kinematics.total.quadraticTermUpperBound,r.kinematics.total.positiveJacobianGuaranteedByGradientBound].join(','))].join('\n');
await writeFile(name+'-kinematics.csv',kinCsv+'\n');

console.log(JSON.stringify({source:restored.source,mode,lastConverged:safety.lastConverged,firstUnresolved:safety.firstUnresolved,termination:safety.termination,lastWithinKinematicScreen:safety.lastWithinKinematicScreen,firstOutsideKinematicScreen:safety.firstOutsideKinematicScreen,certifiedFS:null,accepted:safety.accepted.length-1,attempts:safety.attempts.length}));
// Numerical stop is an admissible diagnostic result, never a success claim
// for collapse. Fail the workflow if no strength increment was accepted.
if(safety.lastConverged<=1&&maxMultiplier>1)process.exitCode=2;
