import {mkdir,writeFile} from 'node:fs/promises';
import {runConfinedPatch} from '../web/soil3d/double-hardening-fem-study.mjs';
import {DOUBLE_HARDENING_FEM_VERSION} from '../web/soil3d/double-hardening-fem.mjs';
const cases=[runConfinedPatch(1,'hydrostatic'),runConfinedPatch(1,'mixed'),runConfinedPatch(2,'mixed')];
const result={version:DOUBLE_HARDENING_FEM_VERSION,cases,certifiedFS:null,
 applicability:'Confined effective-stress research patches, constant substep modulus. Not full Hardening Soil, hydraulic FEM, bank simulation, or design validation.'};
await mkdir('dist',{recursive:true});
await writeFile('dist/GeoFlow-Double-Hardening-Tet10.json',JSON.stringify(result,null,2));
const keys=['displacementError','stressError','strainError','shearHistoryError','capHistoryError'];
const rows=cases.flatMap(c=>['loaded','unloaded'].map(phase=>[c.kind,c.N,c.sizes.nodes,c.sizes.elements,c.sizes.gaussPoints,phase,...keys.map(k=>(phase==='loaded'?c.error:c.unloaded.error)[k]),c[phase].audit.relativeResidual,c[phase].audit.reactionBalance,c[phase].audit.momentBalance,c[phase].diagnostics.iterations].join(',')));
await writeFile('dist/GeoFlow-Double-Hardening-Tet10.csv',['kind,N,nodes,elements,gauss,phase,max_u_error_m,max_stress_error_kPa,max_strain_error,max_shear_history_error,max_cap_history_error,force_relative_residual,reaction_relative_balance,moment_relative_balance,iterations',...rows].join('\n')+'\n');
console.log(JSON.stringify({version:result.version,cases:cases.map(c=>({kind:c.kind,N:c.N,sizes:c.sizes,expected:c.expected,error:c.error,loaded:{forceResidual:c.loaded.audit.relativeResidual,momentBalance:c.loaded.audit.momentBalance,branches:c.loaded.diagnostics.branches,iterations:c.loaded.diagnostics.iterations},unloadError:c.unloaded.error})),certifiedFS:null}));
if(cases.some(c=>!c.loaded.audit.accepted||!c.unloaded.audit.accepted||c.error.displacementError>=1e-8||c.error.stressError>=2e-5||c.unloaded.error.displacementError>=1e-8||c.unloaded.error.stressError>=2e-5))process.exitCode=2;
