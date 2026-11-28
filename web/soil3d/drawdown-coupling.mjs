/** One-way transfer of computed hydraulic state to nonlinear mechanical FEM. */
import { assembleTet10Forces } from './tet10-loads.mjs';
import { tet10Shape, solveTet10System } from './tet10.mjs';
import { buildPlasticModel, zeroPlasticState, advanceLoad } from './nonlinear-fem.mjs';
import { hydraulicLaw, runSeepage, flowMesh, FLOW_VERSION, hydraulicInputHash, hydraulicTransferHash } from './seepage-fem.mjs';

export function seepageForces(p,system,head,river,hydraulics,{rockFactor=1,surchargeFactor=1}={}){
  const mesh=system.mesh,n=mesh.cornerNodeCount;
  if(head.length!==n||!Array.from(head).every(Number.isFinite))throw Error('Hydraulic head does not match corner mesh');
  const map=new Map(hydraulics.map(m=>[m.id,m])),gammaW=p.water.gammaW;
  // Reuse only exact external surface traction, rock and surcharge terms.
  // Zero material body forces and no positive prescribed internal head.
  const zeroTets=system.tetrahedra.map(t=>({...t,material:{gammaDry:0,gammaSat:0}}));
  const F=assembleTet10Forces({...p,geometry:{...p.geometry,rockThickness:p.geometry.rockThickness*rockFactor},loads:{...p.loads,surcharge:p.loads.surcharge*surchargeFactor}},mesh,{riverLevel:river,groundwaterLevel:mesh.bounds.min[1]-1},zeroTets);
  let bodyWeight=0,maxPore=0;
  for(let e=0;e<system.tetrahedra.length;e++){
    const t=system.tetrahedra[e],m=t.material,hyd=map.get(mesh.elementMaterialIds[e]);if(!hyd)throw Error('Missing hydraulic law');
    for(const q of t.quadrature){
      const H=q.bary.reduce((a,L,i)=>a+L*head[t.cornerIds[i]],0),psi=H-q.point[1],law=hydraulicLaw(psi,hyd);
      const pressure=gammaW*Math.max(0,psi),gamma=m.gammaDry+(m.gammaSat-m.gammaDry)*law.Se,w=t.volume*q.weight,N=tet10Shape(q.bary);
      maxPore=Math.max(maxPore,pressure);bodyWeight+=w*gamma;
      for(let i=0;i<10;i++){const a=3*t.ids[i],g=q.gradients[i];F[a+1]-=w*N[i]*gamma;for(let j=0;j<3;j++)F[a+j]+=w*g[j]*pressure;}
    }
  }
  return {forces:F,bodyWeight,maxPore};
}
function maxDelta(a,b){let m=0;for(let i=0;i<a.length;i+=3)m=Math.max(m,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]));return m;}
function verifyHandoffMesh(mesh,flowMesh){
  const n=mesh.cornerNodeCount, elements=mesh.cornerElements;
  const arraysEqual=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
  if(!flowMesh||!Array.isArray(flowMesh.nodes)||flowMesh.nodes.length!==n
    ||!flowMesh.nodes.every((v,i)=>arraysEqual(v,mesh.nodes[i]))
    ||!Array.isArray(flowMesh.elements)||flowMesh.elements.length!==elements.length
    ||!flowMesh.elements.every((v,i)=>arraysEqual(v,elements[i]))
    ||!arraysEqual(flowMesh.materialIds,mesh.elementMaterialIds))
    throw Error('Hydraulic mesh coordinates, connectivity or material mapping do not match');
}
// Reject bad evidence before assembling the mechanical stiffness matrix.
function verifyHydraulicHandoff(cfg,p,mesh,flow){
  const expectedHash=hydraulicInputHash(cfg,p),flowMesh=flow.mesh;
  if(flow.version!==FLOW_VERSION||flow.inputHash!==expectedHash)
    throw Error('Hydraulic inputs differ from this run; recalculate seepage');
  verifyHandoffMesh(mesh,flowMesh);
  const n=mesh.cornerNodeCount;
  const snapshots=flow.snapshots;
  if(!Array.isArray(snapshots)||snapshots.length<2||snapshots[0]?.time!==0
    ||Math.abs(snapshots.at(-1)?.time-cfg.durationDays)>1e-9
    ||!snapshots.every((s,i)=>s&&Number.isFinite(s.time)&&s.time>=0
      &&(!i||s.time>snapshots[i-1].time)&&Number.isFinite(s.river)
      &&Math.abs(s.river-(cfg.initialRiver+(cfg.finalRiver-cfg.initialRiver)*Math.min(1,s.time/cfg.drawdownDays)))<=1e-9
      &&Array.isArray(s.head)&&s.head.length===n&&s.head.every(Number.isFinite)))
    throw Error('Hydraulic snapshots are incomplete or do not match the river schedule');
  if(flow.transferHash!==hydraulicTransferHash(expectedHash,flowMesh,snapshots))
    throw Error('Hydraulic snapshot data changed; recalculate seepage');
}
export function coupleSeepage(cfg,flow,{onStep=()=>{},onProgress=()=>{}}={}){
  if(flow.status!=='complete')return {status:'blocked-hydraulic-not-converged',steps:[]};
  const {p,mesh}=flowMesh(cfg);
  verifyHydraulicHandoff(cfg,p,mesh,flow);
  const {system,laws}=buildPlasticModel({...cfg.mechanical,scenario:'service'});
  verifyHandoffMesh(system.mesh,flow.mesh);
  const count=cfg.mechanicalSnapshots;if(!Number.isInteger(count)||count<2||count>8)throw Error('Select 2–8 mechanical snapshots');
  let state=zeroPlasticState(system),baseline=null,steps=[],fields=[];
  const tangentMethod=cfg.mechanical.useTangent===true?'smooth-active-set-tangent-gmres':'elastic-modified-newton';
  const opts={loadSteps:cfg.mechanical.loadSteps,maxIter:cfg.mechanical.maxIter,tol:cfg.mechanical.tol,useTangent:cfg.mechanical.useTangent??false,onProgress,onStep};
  const first=flow.snapshots[0],sequence=[{snapshot:first,label:'gravity',rockFactor:0,surchargeFactor:0},{snapshot:first,label:'protection',rockFactor:1,surchargeFactor:0},{snapshot:first,label:'high-water service',rockFactor:1,surchargeFactor:1}];
  const selected=new Set([flow.snapshots.length-1]);if(count>=3)selected.add(flow.snapshots.findIndex(s=>Math.abs(s.time-cfg.drawdownDays)<1e-8));if(count>=4)selected.add(1);for(let i=1;i<count-1&&selected.size<count-1;i++)selected.add(Math.round(i*(flow.snapshots.length-1)/(count-1)));
  for(const i of [...selected].sort((a,b)=>a-b))if(i>0)sequence.push({snapshot:flow.snapshots[i],label:'drawdown snapshot',rockFactor:1,surchargeFactor:1});
  for(const s of sequence){
    const data=seepageForces(p,system,s.snapshot.head,s.snapshot.river,cfg.hydraulics,s);
    const r=advanceLoad(system,state,data.forces,laws,{...opts,onStep:v=>onStep({stage:s.label,time:s.snapshot.time,...v})});
    steps.push({stage:s.label,time:s.snapshot.time,river:s.snapshot.river,accepted:r.ok,fraction:r.fraction,reason:r.reason??null,maxPore:data.maxPore,bodyWeight:data.bodyWeight,loadLog:r.log});
    if(!r.ok)return {status:'mechanical-unresolved',steps,fields,tangentMethod,hydraulicTransferHash:flow.transferHash,certifiedFS:null};
    state=r.state;if(s.label==='high-water service')baseline=state;
    if(baseline){const delta=maxDelta(state.u,baseline.u),gauss=system.tetrahedra.flatMap((t,e)=>t.quadrature.map((q,j)=>({element:e,gauss:j,xyz:q.point,stress:Array.from(state.stress.subarray((4*e+j)*6,(4*e+j)*6+6)),plasticSinceHigh:state.history[4*e+j]-baseline.history[4*e+j]})));
      fields.push({time:s.snapshot.time,maxDisplacement:delta,activePoints:state.active.reduce((a,b)=>a+b,0),maxPlasticSinceHigh:Math.max(...gauss.map(g=>g.plasticSinceHigh)),displacements:Array.from(state.u,(v,i)=>v-baseline.u[i]),gauss});
    }
  }
  return {status:'complete',steps,fields,tangentMethod,mesh:{nodes:mesh.nodes,elements:mesh.elements,surface:mesh.surface},hydraulicTransferHash:flow.transferHash,certifiedFS:null};
}
/** Independent elastic comparison of each hydraulic snapshot, all at full
 * service surface loads. Displacements are relative to the high-water state. */
export function elasticDrawdown(cfg,flow,{onStep=()=>{}}={}){
  if(flow.status!=='complete')return {status:'blocked-hydraulic-not-converged',steps:[],fields:[]};
  const {p,mesh}=flowMesh(cfg);
  verifyHydraulicHandoff(cfg,p,mesh,flow);
  const {system}=buildPlasticModel({...cfg.mechanical,scenario:'service'});
  verifyHandoffMesh(system.mesh,flow.mesh);
  const fields=[],steps=[];let baseline=null,previous=null;
  for(const s of flow.snapshots){
    try{
      const load=seepageForces(p,system,s.head,s.river,cfg.hydraulics);
      const sol=solveTet10System(system,load.forces,{initial:previous?.displacements,tolerance:1e-8,maxIterations:6000});
      if(!baseline)baseline=sol;
      const row={time:s.time,river:s.river,maxDisplacement:maxDelta(sol.displacements,baseline.displacements),residual:sol.solver.relativeResidual,reactionBalance:sol.solver.reactionBalance,bodyWeight:load.bodyWeight,maxPore:load.maxPore,accepted:true};
      steps.push(row);onStep({stage:'elastic hydraulic snapshot',...row});previous=sol;
      fields.push({...row,displacements:Array.from(sol.displacements,(v,i)=>v-baseline.displacements[i]),effectiveStress:sol.effectiveStress});
    }catch(e){steps.push({time:s.time,accepted:false,reason:e.message});return {status:'mechanical-unresolved',analysis:'linear-elastic independent snapshots',steps,fields,hydraulicTransferHash:flow.transferHash,certifiedFS:null};}
  }
  return {status:'complete',analysis:'linear-elastic independent snapshots',steps,fields,mesh:{nodes:system.mesh.nodes,elements:system.mesh.elements,surface:system.mesh.surface},hydraulicTransferHash:flow.transferHash,certifiedFS:null};
}
export function runDrawdown(cfg,{onStep=()=>{},onProgress=()=>{}}={}){
  const flow=runSeepage(cfg,{onStep:v=>onStep({type:'hydraulic',...v})});
  const mode=cfg.mechanicsMode??(cfg.mechanics?'plastic':'none');if(!['none','elastic','plastic'].includes(mode))throw Error('Unknown mechanical mode');
  const mechanical=mode==='plastic'?coupleSeepage(cfg,flow,{onStep:v=>onStep({type:'mechanical',...v}),onProgress}):mode==='elastic'?elasticDrawdown(cfg,flow,{onStep:v=>onStep({type:'mechanical',...v})}):null;
  return {flow,mechanical,notice:'Experimental one-way hydro-mechanical coupling; no fully coupled consolidation, no verified FS.'};
}
