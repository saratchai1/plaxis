/** S6006 bank geometry on the generalized saturated Biot kernel.
 * Diagnostic only: saturated elastic throughout, including the mathematically
 * negative gauge pressures in the exposed zone. Not unsaturated drawdown.
 */
import { createSparseBiot, steadyBiotPressure, biotEquilibrium, stepSparseBiot, SPARSE_BIOT_VERSION } from './sparse-biot.mjs';
import { assembleTet10Forces } from './tet10-loads.mjs';
import { trialFlowConfig, flowMesh } from './seepage-fem.mjs';
import { sha256Text } from './advanced-project.mjs';

export function trialBiotBank(){
  return {flow:trialFlowConfig(),biot:1,outputDays:[0,.25,1,3,7,15,30],maxDt:2,drawdownDt:.25,tolerance:1e-7,maxIterations:200,verifyTolerance:2e-6};
}
export function buildBiotBank(input=trialBiotBank()){
  const cfg=input.flow;
  if(!cfg||!Number.isFinite(input.biot)||input.biot<0||input.biot>1||![cfg.initialRiver,cfg.finalRiver,cfg.inlandHead,cfg.drawdownDays,cfg.durationDays].every(Number.isFinite)||cfg.finalRiver>cfg.initialRiver||cfg.drawdownDays<=0||cfg.durationDays<cfg.drawdownDays)throw Error('Invalid saturated bank inputs');
  const {p,mesh}=flowMesh(cfg),gammaW=p.water.gammaW;
  const mechMap=new Map(cfg.mechanical.materials.map(m=>[m.id,m])),hydMap=new Map(cfg.hydraulics.map(m=>[m.id,m]));
  const materials=mesh.elementMaterialIds.map(id=>{
    const m=mechMap.get(id),h=hydMap.get(id);
    if(!m||!h||![h.kx,h.ky,h.kz,h.Ss,m.gammaSat].every(Number.isFinite)||m.gammaSat<=0||h.Ss<=0||[h.kx,h.ky,h.kz].some(v=>v<=0))throw Error('Invalid Biot bank material '+id);
    return {...m,biot:input.biot,intrinsicStorage:h.Ss/gammaW,mobility:[h.kx,h.ky,h.kz].map(k=>k*86400/gammaW)};
  });
  const model=createSparseBiot(mesh,materials,{gammaW});
  const top=new Uint8Array(model.n);for(const face of mesh.surface)if(face.kind==='top')for(const i of face.nodes)top[i]=1;
  const xmax=mesh.bounds.max[0],run=(p.geometry.crestElevation-p.geometry.toeElevation)*p.geometry.slopeHV;
  const river=t=>cfg.initialRiver+(cfg.finalRiver-cfg.initialRiver)*Math.min(1,t/cfg.drawdownDays);
  function boundary(level){
    const bc=new Float64Array(model.n).fill(NaN),kind=new Array(model.n).fill('sealed');
    for(let i=0;i<model.n;i++){
      const [x,y]=mesh.nodes[i];
      if(Math.abs(x-xmax)<1e-8){bc[i]=gammaW*(cfg.inlandHead-y);kind[i]='inland';}
      else if(top[i]){
        // A fixed fully drained atmospheric surface, NOT complementarity:
        // exposed nodes may exchange water either way. Track inflow.
        if(x<=run+1e-8&&y<=level+1e-8){bc[i]=gammaW*(level-y);kind[i]='river';}
        else{bc[i]=0;kind[i]='exposed-drain';}
      }
    }
    return {bc,kind};
  }
  function forces(level){
    // Saturated total unit weight is held fixed everywhere. The original
    // external water/rock/surcharge integration is retained, and no internal
    // prescribed hydrostatic pressure is added (Q^T p handles it once).
    const tets=model.system.tetrahedra.map(t=>({...t,material:{...t.material,gammaDry:t.material.gammaSat,gammaSat:t.material.gammaSat}}));
    return assembleTet10Forces(p,mesh,{riverLevel:level,groundwaterLevel:mesh.bounds.min[1]-1},tets);
  }
  return {p,mesh,model,river,boundary,forces};
}
function maxDisplacement(a,b){let m=0;for(let i=0;i<a.length;i+=3)m=Math.max(m,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]));return m;}
function summarizePressure(model,p){
  let min=Infinity,max=-Infinity,negativeNodes=0,negativeGauss=0,negativeElements=0;
  for(const v of p){min=Math.min(min,v);max=Math.max(max,v);if(v< -1e-6)negativeNodes++;}
  for(const t of model.system.tetrahedra){let neg=false;for(const q of t.quadrature){const v=q.bary.reduce((a,L,i)=>a+L*p[t.cornerIds[i]],0);if(v< -1e-6){negativeGauss++;neg=true;}}if(neg)negativeElements++;}
  return {min,max,negativeNodes,negativeGauss,negativeElements};
}
export function runBiotBank(input=trialBiotBank(),{onStep=()=>{}}={}){
  const cfg=input.flow,{p,mesh,model,river,boundary,forces}=buildBiotBank(input);
  const dates=input.outputDays;
  if(!Array.isArray(dates)||dates.length<2||dates[0]!==0||dates.at(-1)!==cfg.durationDays||dates.some((v,i)=>!Number.isFinite(v)||(i>0&&v<=dates[i-1]))||![input.maxDt,input.drawdownDt].every(v=>Number.isFinite(v)&&v>0)||input.maxDt>30||input.drawdownDt>cfg.drawdownDays||!dates.includes(cfg.drawdownDays)||Math.ceil(cfg.durationDays/Math.min(input.maxDt,input.drawdownDt))>1000)throw Error('Invalid bank output/time schedule');
  const {bc}=boundary(river(0)),initial=steadyBiotPressure(model,bc);
  const base=biotEquilibrium(model,forces(river(0)),initial.pressure);let state=base,time=0,steps=[],snapshots=[],cum=0,cumBalance=0,cumExposedInflow=0,cumExposedOutflow=0;
  // fixed physical probe (same coordinate on preview and coarse meshes);
  // if no matching corner exists the nearest coordinate is explicitly reported.
  const target=[21.25,86,p.geometry.segmentLength/2];let probe=0;
  for(let i=1;i<model.n;i++)if(Math.hypot(...mesh.nodes[i].map((v,j)=>v-target[j]))<Math.hypot(...mesh.nodes[probe].map((v,j)=>v-target[j])))probe=i;
  function capture(t,stress=null){snapshots.push({time:t,river:river(t),probePressure:state.p[probe],pressure: Array.from(state.p),
    displacement:Array.from(state.u,(v,i)=>v-base.u[i]),effectiveStress:stress,
    maxDisplacement:maxDisplacement(state.u,base.u),pressureDiagnostics:summarizePressure(model,state.p),
    netBoundaryInflow:cum,cumulativeWaterBalance:cumBalance,exposedDrainInflow:cumExposedInflow,exposedDrainOutflow:cumExposedOutflow});}
  capture(0);
  let status='complete',reason=null;
  outer:for(const end of dates.slice(1)){
    while(time<end-1e-10){
      const limit=time<cfg.drawdownDays-1e-10?input.drawdownDt:input.maxDt;
      let dt=Math.min(limit,end-time);
      let ok=false;
      while(!ok){
        const next=time+dt,b=boundary(river(next));
        try{
          const r=stepSparseBiot(model,state,forces(river(next)),b.bc,{dt,tolerance:input.tolerance,maxIterations:input.maxIterations,verifyTolerance:input.verifyTolerance});
          let exposedIn=0,exposedOut=0,riverNet=0,inlandNet=0;
          for(let i=0;i<model.n;i++){
            const v=r.boundaryVolume[i];
            if(b.kind[i]==='exposed-drain'){if(v>0)exposedIn+=v;else exposedOut-=v;}
            else if(b.kind[i]==='river')riverNet+=v;else if(b.kind[i]==='inland')inlandNet+=v;
          }
          const log={time:next,river:river(next),accepted:true,...r.diagnostics,exposedDrainInflow:exposedIn,exposedDrainOutflow:exposedOut,riverNetInflow:riverNet,inlandNetInflow:inlandNet};
          cum+=r.diagnostics.boundaryInflow;cumBalance+=r.diagnostics.balance;cumExposedInflow+=exposedIn;cumExposedOutflow+=exposedOut;
          state=r.state;time=next;steps.push(log);onStep(log);ok=true;
          if(Math.abs(time-end)<1e-9)capture(time,r.stress);
        }catch(e){const log={time:next,dt,river:river(next),accepted:false,reason:e.message};steps.push(log);onStep(log);dt/=2;
          if(dt<1e-4||steps.length>=400){status='unresolved';reason=e.message;break outer;}}
        if(steps.length>=400&&time<dates.at(-1)-1e-9){status='unresolved';reason='step cap';break outer;}
      }
    }
  }
  const inputHash=sha256Text(JSON.stringify(input)),materialRecords=[...new Map(model.materials.map(m=>[m.id,m])).values()].map(m=>({id:m.id,E:m.E,nu:m.nu,gammaSat:m.gammaSat,biot:m.biot,intrinsicStorage:m.intrinsicStorage,mobility:m.mobility}));
  return {version:SPARSE_BIOT_VERSION,status,reason,inputHash,inputs:input,materialRecords,
    mesh:{nodes:mesh.nodes,elements:mesh.elements,pressureNodes:mesh.nodes.slice(0,model.n),pressureElements:mesh.cornerElements,surface:mesh.surface,materialIds:mesh.elementMaterialIds},
    sizes:{nodes:mesh.nodes.length,pressureNodes:model.n,elements:mesh.elements.length,freeMechanicalDofs:model.k,elasticNnz:model.elasticNnz,couplingNnz:model.couplingNnz,storageNnz:model.storageNnz,diffusionNnz:model.diffusionNnz},
    lastTime:time,initialSteadyResidual:initial.freeResidual,probe:{node:probe,xyz:mesh.nodes[probe]},steps,snapshots,stats:model.stats,cumulativeBalance:cumBalance,certifiedFS:null,
    applicability:'Saturated-linear mathematical diagnostic only: negative gauge pressures retained; exposed fixed drains permit inflow; unsaturated retention/plasticity and actual seepage-face switching not modeled. No field prediction or safety conclusion.'};
}
