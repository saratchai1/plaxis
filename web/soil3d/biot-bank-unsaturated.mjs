/** Coupled variably saturated elastic S6006 research calculation.
 * Separate from the previous saturated solver. Initial common reservoir head
 * is exact hydrostatic equilibrium; arbitrary unequal initial heads are not
 * yet supported by this entry point. No plasticity or design FS. */
import { buildBiotBank } from './biot-bank.mjs';
import { trialAtmosphericBank } from './biot-bank-seepage.mjs';
import { atmosphericBoundary, seepageFaceAudit } from './biot-seepage-face.mjs';
import { attachUnsaturatedLaw, evaluateUnsaturated, unsaturatedEquilibrium, unsaturatedTerms, stepAtmosphericUnsaturated, UNSAT_BIOT_VERSION } from './unsaturated-biot.mjs';
import { sha256Text } from './advanced-project.mjs';

export function trialUnsaturatedBank(){
  return {...trialAtmosphericBank(),maxIterations:80,linearTolerance:1e-6,maxLinearIterations:160};
}
const sum=a=>a.reduce((s,v)=>s+v,0);
function deltaNorm(a,b){let m=0;for(let i=0;i<a.length;i+=3)m=Math.max(m,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]));return m;}
export function unsaturatedFields(model,p){
  const terms=unsaturatedTerms(model,p),gauss=[],elements=[];
  let minSe=1,maxSe=0,minKr=1,unsat=0,negative=0;
  for(let e=0;e<model.tets.length;e++){
    const t=model.tets[e],q=model.system.tetrahedra[e],{law,kr}=terms.local[e];
    const grad=[0,0,0],h0=p[t.ids[0]]+model.gravity[t.ids[0]];
    for(let a=0;a<4;a++){const h=p[t.ids[a]]+model.gravity[t.ids[a]]-h0;for(let j=0;j<3;j++)grad[j]+=q.cornerGradients[a][j]*h;}
    const flux=grad.map((v,j)=>-kr*t.m.mobility[j]*v);
    elements.push({effectiveSaturation:sum(law.map(v=>v.Se))/4,relativeConductivity:kr,darcyFlux:flux});
    q.quadrature.forEach((g,j)=>{
      const pressure=sum(g.bary.map((v,i)=>v*p[t.ids[i]])),Se=sum(g.bary.map((v,i)=>v*law[i].Se)),pi=sum(g.bary.map((v,i)=>v*law[i].pi));
      minSe=Math.min(minSe,Se);maxSe=Math.max(maxSe,Se);minKr=Math.min(minKr,kr);
      if(Se<1-1e-6)unsat++;if(pressure< -1e-6)negative++;
      gauss.push({element:e,gauss:j,xyz:g.point,pressure,effectiveSaturation:Se,effectivePorePressure:pi});
    });
  }
  return {gauss,elements,minSe,maxSe,minKr,unsaturatedGauss:unsat,negativeGauss:negative,minPressure:Math.min(...p),maxPressure:Math.max(...p)};
}
export function runUnsaturatedBank(input=trialUnsaturatedBank(),{onStep=()=>{}}={}){
  const cfg=input.flow,{p,mesh,model:baseModel,river,boundary,forces}=buildBiotBank(input),dates=input.outputDays;
  if(!Array.isArray(dates)||dates.length<2||dates[0]!==0||dates.at(-1)!==cfg.durationDays||dates.some((v,i)=>!Number.isFinite(v)||(i>0&&v<=dates[i-1]))||![input.maxDt,input.drawdownDt].every(v=>Number.isFinite(v)&&v>0)||input.maxDt>30||input.drawdownDt>cfg.drawdownDays||!dates.includes(cfg.drawdownDays)||Math.ceil(cfg.durationDays/Math.min(input.maxDt,input.drawdownDt))>1000)throw Error('Invalid unsaturated bank time schedule');
  if(Math.abs(cfg.initialRiver-cfg.inlandHead)>1e-9)throw Error('Unsaturated bank currently requires equal initial river and inland heads for verified hydrostatic initialization');
  const model=attachUnsaturatedLaw(baseModel,cfg.hydraulics),b0=atmosphericBoundary(boundary(river(0)));
  const head0=model.gammaW*cfg.initialRiver,initialP=Float64Array.from(model.gravity,v=>head0-v);
  const active0=new Uint8Array(model.n);
  // No steady flow with common head. All dry-face candidates must have p<=0.
  for(let i=0;i<model.n;i++)if((Number.isFinite(b0.fixed[i])&&Math.abs(initialP[i]-b0.fixed[i])>1e-8)||(b0.eligible[i]&&initialP[i]>input.pressureTolerance))throw Error('Initial hydrostatic boundary incompatible');
  const t0=unsaturatedTerms(model,initialP),initialAudit=seepageFaceAudit(initialP,t0.flux,b0.eligible,active0);
  if(sum(Array.from(t0.flux,Math.abs))>1e-9)throw Error('Initial hydrostatic flux audit failed');
  const initial=evaluateUnsaturated(model,forces(river(0)),initialP,null,{recover:true});
  if(initial.mechanical.relativeResidual>1e-8||initial.mechanical.reactionBalance>1e-6)throw Error('Initial mechanical equilibrium not accepted');
  const base={u:initial.u,p:initial.p,f:initial.f,referenceU:initial.referenceU,content:initial.content};
  const options={pressureTolerance:input.pressureTolerance,exchangeTolerance:input.exchangeTolerance,maxActiveIterations:input.maxActiveIterations,tolerance:input.tolerance,maxIterations:input.maxIterations,verifyTolerance:input.verifyTolerance,linearTolerance:input.linearTolerance,maxLinearIterations:input.maxLinearIterations};
  let state=base,active=active0,time=0,steps=[],snapshots=[],cum=0,cumBalance=0,cumIn=0,cumOut=0,cumRiver=0,cumInland=0,cumStrain=0,cumRetention=0,cumCompression=0,lastAudit=initialAudit;
  const target=[21.25,86,p.geometry.segmentLength/2];let probe=0;
  for(let i=1;i<model.n;i++)if(Math.hypot(...mesh.nodes[i].map((v,j)=>v-target[j]))<Math.hypot(...mesh.nodes[probe].map((v,j)=>v-target[j])))probe=i;
  function capture(t,stress){
    snapshots.push({time:t,river:river(t),probePressure:state.p[probe],pressure:Array.from(state.p),displacement:Array.from(state.u,(v,i)=>v-base.u[i]),effectiveStress:stress,
      maxDisplacement:deltaNorm(state.u,base.u),fields:unsaturatedFields(model,state.p),active:Array.from(active),faceAudit:lastAudit,
      netBoundaryInflow:cum,cumulativeWaterBalance:cumBalance,exposedDrainInflow:cumIn,exposedDrainOutflow:cumOut,riverNetInflow:cumRiver,inlandNetInflow:cumInland,
      strainStorageChange:cumStrain,retentionChange:cumRetention,compressionChange:cumCompression});
  }
  capture(0,initial.stress);
  let status='complete',reason=null;
  outer:for(const end of dates.slice(1)){
    while(time<end-1e-10){
      const limit=time<cfg.drawdownDays-1e-10?input.drawdownDt:input.maxDt;
      let dt=Math.min(limit,end-time),ok=false;
      while(!ok){
        const next=time+dt,b=atmosphericBoundary(boundary(river(next)));
        try{
          const r=stepAtmosphericUnsaturated(model,state,forces(river(next)),b,{...options,initialActive:active,dt});
          let riverNet=0,inlandNet=0;
          for(let i=0;i<model.n;i++)if(b.kind[i]==='river')riverNet+=r.boundaryVolume[i];else if(b.kind[i]==='inland')inlandNet+=r.boundaryVolume[i];
          const budget=riverNet+inlandNet+r.audit.inward-r.audit.outward;
          if(Math.abs(budget-r.diagnostics.boundaryInflow)>1e-9+1e-10*Math.max(1,Math.abs(budget)))throw Error('Unsaturated boundary volume ledger mismatch');
          const log={time:next,river:river(next),accepted:true,...r.diagnostics,activeSetIterations:r.activeIterations,faceAudit:r.audit,
            riverNetInflow:riverNet,inlandNetInflow:inlandNet,exposedDrainInflow:r.audit.inward,exposedDrainOutflow:r.audit.outward,activeSetTrace:r.activeTrace};
          cum+=budget;cumBalance+=r.diagnostics.balance;cumIn+=r.audit.inward;cumOut+=r.audit.outward;cumRiver+=riverNet;cumInland+=inlandNet;
          cumStrain+=r.diagnostics.strainStorageChange;cumRetention+=r.diagnostics.retentionChange;cumCompression+=r.diagnostics.compressionChange;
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
  return {version:UNSAT_BIOT_VERSION,status,reason,inputHash:sha256Text(JSON.stringify(input)),inputs:input,
    materialRecords:[...new Map(model.materials.map(m=>[m.id,m])).values()].map(m=>({id:m.id,E:m.E,nu:m.nu,gammaDry:m.gammaDry,gammaSat:m.gammaSat,biot:m.biot,intrinsicStorage:m.intrinsicStorage,mobility:m.mobility,hydraulic:model.hydraulics.find(h=>h.id===m.id)})),
    mesh:{nodes:mesh.nodes,elements:mesh.elements,pressureNodes:mesh.nodes.slice(0,model.n),pressureElements:mesh.cornerElements,surface:mesh.surface,materialIds:mesh.elementMaterialIds},
    sizes:{nodes:mesh.nodes.length,pressureNodes:model.n,elements:mesh.elements.length,freeMechanicalDofs:model.k,elasticNnz:model.elasticNnz,couplingNnz:model.couplingNnz},
    initialAudit:{...initialAudit,waterFluxL1:sum(Array.from(t0.flux,Math.abs)),mechanicalResidual:initial.mechanical.relativeResidual,reactionBalance:initial.mechanical.reactionBalance},
    lastTime:time,probe:{node:probe,xyz:mesh.nodes[probe]},steps,snapshots,stats:model.stats,cumulativeBalance:cumBalance,certifiedFS:null,
    applicability:'Experimental variably saturated elastic two-way model, equivalent pore pressure integral Se, reciprocal deformation content, VG/Mualem retention and Darcy flow; no plasticity, field calibration, native PLAXIS equivalence or design FS.'};
}
