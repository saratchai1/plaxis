import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {HS_LAB_TRIAL} from '../web/soil3d/hs-lab.mjs';
import {buildHSTargetStudy} from '../web/soil3d/hs-target-calibration.mjs';
import {calibratedTriaxialPatch,calibratedOedometerPatch} from '../web/soil3d/hs-target-fem.mjs';
const args=process.argv.slice(2);
if(args.length>1||args.some(a=>!/^--input=.+$/.test(a)))throw Error('Usage: node scripts/run-hs-target-calibration.mjs [--input=targets.json]');
const source=args.length?JSON.parse(await readFile(args[0].slice(8),'utf8')):null;
const study=buildHSTargetStudy(source?.targets??HS_LAB_TRIAL,source?.controls??{});
study.fem={triaxial:calibratedTriaxialPatch(study.calibration),oedometer:calibratedOedometerPatch(study.calibration)};
await mkdir('dist',{recursive:true});
const base='dist/GeoFlow-HS-Target-Calibration-v1.9';
await writeFile(base+'.json',JSON.stringify(study,null,2));
const header='test,stress_level_kPa,target_modulus_kPa,computed_modulus_kPa,relative_error,reference_fit';
const rows=[...study.triaxial.map(r=>['triaxial_E50',r.confinement,r.E50Target,r.E50,r.E50RelativeError,r.confinement===study.calibration.target.pref]),
 ...study.oedometer.map(r=>['oedometer_Eoed',r.verticalStress,r.EoedTarget,r.Eoed,r.EoedRelativeError,r.verticalStress===study.calibration.target.pref]),
 ['elastic_Eur',study.calibration.target.pref,study.Eur.target,study.Eur.measured,(study.Eur.measured-study.Eur.target)/study.Eur.target,true]];
await writeFile(base+'-moduli.csv',[header,...rows.map(r=>r.join(','))].join('\n')+'\n');
const triHeader='confinement_kPa,segment,step,q_target_kPa,p_kPa,q_kPa,axial_strain,volumetric_strain,shear_history,cap_history,branch,max_stress_error_kPa';
await writeFile(base+'-triaxial.csv',[triHeader,...study.triaxial.flatMap(s=>s.records.map(r=>[s.confinement,r.segment,r.step,r.qTarget,r.p,r.q,r.axialStrain,r.volumetricStrain,r.shearHistory,r.capHistory,r.branch,r.stressError].join(',')))].join('\n')+'\n');
const oedHeader='initial_vertical_kPa,strain,vertical_stress_kPa,lateral_stress_kPa,shear_history,cap_history,cap_deviatoric_history,branch';
await writeFile(base+'-oedometer.csv',[oedHeader,...study.oedometer.flatMap(s=>s.records.map(r=>[s.verticalStress,r.strain,r.verticalStress,r.lateralStress,r.shearHistory,r.capHistory,r.capDeviatoricHistory,r.branch].join(',')))].join('\n')+'\n');
console.log(JSON.stringify({version:study.version,material:study.calibration.material,Eur:study.Eur,triaxial:study.triaxial.map(r=>({confinement:r.confinement,E50:r.E50,target:r.E50Target,relativeError:r.E50RelativeError,maxStressError:r.maxStressError})),
 oedometer:study.oedometer.map(r=>({verticalStress:r.verticalStress,Eoed:r.Eoed,target:r.EoedTarget,relativeError:r.EoedRelativeError,tangentProbeError:r.tangentProbeError,loaded:r.loaded,reloaded:r.reloaded})),refinement:study.refinement,
 fem:{triaxial:{sizes:study.fem.triaxial.sizes,E50:study.fem.triaxial.E50,pointE50:study.fem.triaxial.pointE50,maxForceResidual:study.fem.triaxial.maxForceResidual,maxStressError:study.fem.triaxial.maxStressError,maxDisplacementError:study.fem.triaxial.maxDisplacementError},oedometer:{Eoed:study.fem.oedometer.Eoed,pointProbe:study.fem.oedometer.pointProbe,maxVerticalStressError:study.fem.oedometer.maxVerticalStressError,audit:study.fem.oedometer.audit}},certifiedFS:null}));
if(Math.abs(study.triaxial[1].E50RelativeError)>.001||Math.abs(study.oedometer[1].EoedRelativeError)>.001||!study.fem.oedometer.audit.accepted)process.exitCode=2;
