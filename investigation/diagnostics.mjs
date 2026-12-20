import { sampler, stability } from '../teamg/compare.mjs';
import { sha256Text } from '../web/soil3d/advanced-project.mjs';
import { principalStresses } from '../web/soil3d/fem.mjs';
import { diagnosePressureMesh } from '../web/soil3d/riverbank-gradient-review.mjs';
import { buildBiotBank } from '../web/soil3d/biot-bank.mjs';
import { attachUnsaturatedLaw, evaluateUnsaturated } from '../web/soil3d/unsaturated-biot.mjs';

export const probe=[21.25,86,10];
const check=(test,message)=>{if(!test)throw Error(message);};
const maximum=(rows,f)=>Math.max(...rows.map(f));
const withVector=(v,i)=>v.slice(3*i,3*i+3);
const mm=x=>1000*x;

/** Match inputs and accepted states before allowing publication. Recompute
 * volume closure from the individual storage and boundary terms. */
export function audit(r,input) {
  check(r.inputHash===sha256Text(JSON.stringify(input)) &&
    r.inputHash===sha256Text(JSON.stringify(r.inputs)),'Input mismatch');
  check(r.status==='complete' && r.lastTime===input.flow.durationDays,'Run incomplete');
  const ok=r.steps.filter(x=>x.accepted);
  check(r.snapshots.length===input.outputDays.length &&
    r.snapshots.every((s,i)=>s.time===input.outputDays[i] && (!i||ok.some(t=>t.time===s.time))),
    'Missing accepted snapshot');
  let t=0;
  for(const a of ok) {
    check(a.dt>0 && Math.abs(t+a.dt-a.time)<1e-8,'Missing accepted step');
    t=a.time;
  }
  const closure=s=>s.compressionChange+s.retentionChange+s.strainStorageChange
    -s.riverNetInflow-s.inlandNetInflow-s.exposedDrainInflow+s.exposedDrainOutflow;
  const maxClosure_m3=maximum(r.snapshots,s=>Math.abs(closure(s)));
  check(r.snapshots.every(s=>Math.abs(closure(s)-s.cumulativeWaterBalance)<1e-8),'Volume ledger mismatch');
  check(maxClosure_m3<1e-6,'Absolute cumulative closure exceeded');
  const forceResidual=maximum(ok,s=>s.mechanicalResidual);
  const reactionError=maximum(ok,s=>s.reactionBalance);
  const fluidResidual=maximum(ok,s=>s.fluidRelative);
  check(forceResidual<=(input.mechanicalTolerance??input.verifyTolerance) &&
    reactionError<=input.verifyTolerance && fluidResidual<=(input.fluidTolerance??input.verifyTolerance),
    'Residual check failed');
  return {inputHash:r.inputHash,version:r.version,calculatedAt:r.calculatedAt,elapsedMs:r.elapsedMs,
    node:r.nodeVersion,elements:r.sizes.elements,dofs:r.sizes.freeMechanicalDofs+r.sizes.pressureNodes,
    accepted:ok.length,rejected:[...(r.initLog??[]),...r.steps].filter(s=>!s.accepted),
    forceResidual,reactionError,fluidResidual,maxClosure_m3,initialFluxL1:r.initialAudit.waterFluxL1,
    maxStepBalance_m3:maximum(ok,s=>Math.abs(s.balance)),maxInward_m3:maximum(ok,s=>s.faceAudit.inward)};
}

export function metrics(r,s) {
  const {mesh}=r, {gammaW}=r.inputs.flow.mechanical.project.water;
  const gradient=diagnosePressureMesh({nodes:mesh.pressureNodes,elements:mesh.pressureElements,
    surface:mesh.surface,materialIds:mesh.materialIds,pressure:s.pressure,active:s.active,gammaW});
  const u=s.displacement, magnitude=mesh.nodes.map((_,i)=>Math.hypot(...withVector(u,i)));
  const max=Math.max(...magnitude), index=magnitude.indexOf(max);
  check(Math.abs(max-s.maxDisplacement)<1e-12,'Incorrect displacement envelope');
  const pressure=sampler(mesh,s.pressure)(probe);
  check(Number.isFinite(pressure),'Probe outside mesh');
  const peak=gradient.elements.reduce((a,b)=>a.magnitude>=b.magnitude?a:b);
  const maxPlastic=s.fields.maxPlasticSinceHigh;
  const g=maxPlastic>0?s.fields.gauss.find(q=>q.plasticSinceHigh===maxPlastic):null;
  // All principal stresses on the same sampling support within a run.
  const principal=(s.effectiveStress??s.fields.gauss.map(g=>g.effectiveStress)).map(principalStresses);
  return {day:s.time,river_m:s.river,pressure_kPa:pressure,excess_kPa:pressure-gammaW*(s.river-probe[1]),
    max_mm:mm(max),xyz_m:mesh.nodes[index],vector_mm:withVector(u,index).map(mm),
    maxHorizontal_mm:mm(maximum(mesh.nodes,(_,i)=>Math.hypot(u[3*i],u[3*i+2]))),
    maxVertical_mm:mm(maximum(mesh.nodes,(_,i)=>Math.abs(u[3*i+1]))),
    principalRanges_kPa:[0,1,2].map(j=>[-maximum(principal,p=>-p[j]),maximum(principal,p=>p[j])]),
    maxGradient:peak.magnitude,gradientElement:gradient.elements.indexOf(peak),
    flux_m_d:maximum(s.fields.elements,e=>Math.hypot(...e.darcyFlux)),
    activeFaceNodes:s.faceAudit.activeNodes,riverIn_m3:s.riverNetInflow,inlandIn_m3:s.inlandNetInflow,
    exposedOut_m3:s.exposedDrainOutflow,storage_m3:s.strainStorageChange+s.retentionChange+s.compressionChange,
    plasticPoints:s.fields.plasticPointsSinceHigh,maxPlastic,plasticPeak_m:g?.xyz,
    plasticElements:maxPlastic===undefined?undefined:new Set(s.fields.gauss.filter(q=>q.plasticSinceHigh>1e-12).map(q=>q.element)).size};
}

/** Hold the computed hydraulic field fixed while changing ONLY external
 * tractions. Use the same stiffness to split the elastic response exactly.
 * Internal term includes both pore force and desaturation weight changes. */
export function splitElastic(r) {
  check(!r.checkpoint,'Elastic decomposition cannot be applied to plasticity');
  const {model:base,forces}=buildBiotBank(r.inputs);
  const model=attachUnsaturatedLaw(base,r.inputs.flow.hydraulics);
  const high=r.snapshots[0],low=r.snapshots.at(-1);
  function solve(load,water) {
    const q=evaluateUnsaturated(model,forces(load.river),water.pressure,null,{recover:true});
    check(q.mechanical.relativeResidual<1e-8&&q.mechanical.reactionBalance<1e-6,'Force split not equilibrated');
    return q.u;
  }
  const old=solve(high,high),unload=solve(low,high),internal=solve(high,low);
  const error=maximum(low.displacement,(v,i)=>Math.abs(unload[i]+internal[i]-2*old[i]-v));
  check(error<1e-8,'Elastic superposition mismatch');
  const mag=r.mesh.nodes.map((_,i)=>Math.hypot(...withVector(low.displacement,i)));
  const index=mag.indexOf(Math.max(...mag));
  const project=v=>withVector(low.displacement,index)
    .reduce((a,u,j)=>a+mm(u*(v[3*index+j]-old[3*index+j])/mag[index]),0);
  return {xyz_m:r.mesh.nodes[index],total_mm:mm(mag[index]),externalProjection_mm:project(unload),
    internalProjection_mm:project(internal),maxMismatch_m:error};
}

export function circles(r,s) {
  const {tested,valid,outsideMesh,best}=stability(r,s);
  return {day:s.time,tested,valid,outsideMesh,best};
}
