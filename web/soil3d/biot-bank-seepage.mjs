/** No-inflow atmospheric boundary on the same S6006 saturated Biot model.
 * Keeps legacy PR26 fixed-drain solver unchanged for comparison. */
import { buildBiotBank, trialBiotBank } from './biot-bank.mjs';
import { biotEquilibrium } from './sparse-biot.mjs';
import { atmosphericBoundary, steadyAtmosphericBiot, stepAtmosphericBiot, SEEPAGE_FACE_VERSION } from './biot-seepage-face.mjs';
import { sha256Text } from './advanced-project.mjs';

export function trialAtmosphericBank(){
  return {...trialBiotBank(),pressureTolerance:1e-6,exchangeTolerance:1e-9,maxActiveIterations:100};
}
function normDelta(a,b){let m=0;for(let i=0;i<a.length;i+=3)m=Math.max(m,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]));return m;}
function pressureSummary(model,p){
  let min=Infinity,max=-Infinity,negativeNodes=0,negativeGauss=0,negativeElements=0;
  for(const v of p){min=Math.min(min,v);max=Math.max(max,v);if(v< -1e-6)negativeNodes++;}
  for(const t of model.system.tetrahedra){let neg=false;for(const q of t.quadrature){const v=q.bary.reduce((a,L,i)=>a+L*p[t.cornerIds[i]],0);if(v< -1e-6){negativeGauss++;neg=true;}}if(neg)negativeElements++;}
  return {min,max,negativeNodes,negativeGauss,negativeElements};
}
export function runAtmosphericBank(input=trialAtmosphericBank(),{onStep=()=>{}}={}){
  const cfg=input.flow,{p,mesh,model,river,boundary,forces}=buildBiotBank(input),dates=input.outputDays;
  if(!Array.isArray(dates)||dates.length<2||dates[0]!==0||dates.at(-1)!==cfg.durationDays||dates.some((v,i)=>!Number.isFinite(v)||(i>0&&v<=dates[i-1]))||![input.maxDt,input.drawdownDt].every(v=>Number.isFinite(v)&&v>0)||input.maxDt>30||input.drawdownDt>cfg.drawdownDays||!dates.includes(cfg.drawdownDays)||Math.ceil(cfg.durationDays/Math.min(input.maxDt,input.drawdownDt))>1000)throw Error('Invalid atmospheric bank output/time schedule');
  const options={pressureTolerance:input.pressureTolerance,exchangeTolerance:input.exchangeTolerance,maxActiveIterations:input.maxActiveIterations,tolerance:input.tolerance,maxIterations:input.maxIterations,verifyTolerance:input.verifyTolerance};
  const b0=atmosphericBoundary(boundary(river(0))),initial=steadyAtmosphericBiot(model,b0,options);
  const base=biotEquilibrium(model,forces(river(0)),initial.pressure);
  let state=base,active=initial.active,time=0,steps=[],snapshots=[],cum=0,cumBalance=0,cumIn=0,cumOut=0,cumRiver=0,cumInland=0,cumInactiveResidual=0,lastAudit=initial.audit;
  const target=[21.25,86,p.geometry.segmentLength/2];let probe=0;
  for(let i=1;i<model.n;i++)if(Math.hypot(...mesh.nodes[i].map((v,j)=>v-target[j]))<Math.hypot(...mesh.nodes[probe].map((v,j)=>v-target[j])))probe=i;
  function capture(t,stress=null){
    snapshots.push({time:t,river:river(t),probePressure:state.p[probe],pressure:Array.from(state.p),displacement:Array.from(state.u,(v,i)=>v-base.u[i]),effectiveStress:stress,
      maxDisplacement:normDelta(state.u,base.u),pressureDiagnostics:pressureSummary(model,state.p),active:Array.from(active),faceAudit:lastAudit,
      netBoundaryInflow:cum,cumulativeWaterBalance:cumBalance,exposedDrainInflow:cumIn,exposedDrainOutflow:cumOut,riverNetInflow:cumRiver,inlandNetInflow:cumInland,inactiveFaceResidualL1:cumInactiveResidual});
  }
  capture(0);
  let status='complete',reason=null;
  outer:for(const end of dates.slice(1)){
    while(time<end-1e-10){
      const limit=time<cfg.drawdownDays-1e-10?input.drawdownDt:input.maxDt;
      let dt=Math.min(limit,end-time),ok=false;
      while(!ok){
        const next=time+dt,b=atmosphericBoundary(boundary(river(next)));
        try{
          const r=stepAtmosphericBiot(model,state,forces(river(next)),b,{...options,initialActive:active,dt});
          let riverNet=0,inlandNet=0;
          for(let i=0;i<model.n;i++)if(b.kind[i]==='river')riverNet+=r.boundaryVolume[i];else if(b.kind[i]==='inland')inlandNet+=r.boundaryVolume[i];
          const budget=riverNet+inlandNet+r.audit.inward-r.audit.outward;
          if(Math.abs(budget-r.diagnostics.boundaryInflow)>1e-9+1e-10*Math.max(1,Math.abs(budget)))throw Error('Atmospheric boundary volume ledger mismatch');
          const log={time:next,river:river(next),accepted:true,...r.diagnostics,activeSetIterations:r.activeIterations,faceAudit:r.audit,
            riverNetInflow:riverNet,inlandNetInflow:inlandNet,exposedDrainInflow:r.audit.inward,exposedDrainOutflow:r.audit.outward,activeSetTrace:r.trace};
          cum+=budget;cumBalance+=r.diagnostics.balance;cumIn+=r.audit.inward;cumOut+=r.audit.outward;cumRiver+=riverNet;cumInland+=inlandNet;cumInactiveResidual+=r.audit.freeResidualL1;
          state=r.state;active=r.active;lastAudit=r.audit;time=next;steps.push(log);onStep(log);ok=true;
          if(Math.abs(time-end)<1e-9)capture(time,r.stress);
        }catch(e){
          const log={time:next,dt,river:river(next),accepted:false,reason:e.message};steps.push(log);onStep(log);dt/=2;
          if(dt<1e-4||steps.length>=400){status='unresolved';reason=e.message;break outer;}
        }
        if(steps.length>=400&&time<dates.at(-1)-1e-9){status='unresolved';reason='step cap';break outer;}
      }
    }
  }
  return {version:SEEPAGE_FACE_VERSION,status,reason,inputHash:sha256Text(JSON.stringify(input)),inputs:input,
    materialRecords:[...new Map(model.materials.map(m=>[m.id,m])).values()].map(m=>({id:m.id,E:m.E,nu:m.nu,gammaSat:m.gammaSat,biot:m.biot,intrinsicStorage:m.intrinsicStorage,mobility:m.mobility})),
    mesh:{nodes:mesh.nodes,elements:mesh.elements,pressureNodes:mesh.nodes.slice(0,model.n),pressureElements:mesh.cornerElements,surface:mesh.surface,materialIds:mesh.elementMaterialIds},
    sizes:{nodes:mesh.nodes.length,pressureNodes:model.n,elements:mesh.elements.length,freeMechanicalDofs:model.k,elasticNnz:model.elasticNnz,couplingNnz:model.couplingNnz,storageNnz:model.storageNnz,diffusionNnz:model.diffusionNnz},
    initialAudit:{...initial.audit,units:'m³/day for boundary exchange; kPa for pressure',activeSetIterations:initial.activeIterations,freeFluidL1:initial.freeFluidL1,waterBalanceRate:initial.waterBalanceRate},
    lastTime:time,probe:{node:probe,xyz:mesh.nodes[probe]},steps,snapshots,stats:model.stats,cumulativeBalance:cumBalance,certifiedFS:null,
    applicability:'Saturated linear elastic two-way Biot, with nodal atmospheric no-inflow complementarity. Negative pressure remains a saturated extrapolation; no unsaturated storage/conductivity, no plasticity, no field prediction or safety conclusion.'};
}
