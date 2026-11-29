/** S6006 coupled unsaturated perfect-plasticity research analysis.
 * Start from hydrostatic pressure and a documented proportional mechanical
 * initialization at fixed pressure. No K0/geostatic field calibration. */
import { buildBiotBank } from './biot-bank.mjs';
import { trialUnsaturatedBank, unsaturatedFields } from './biot-bank-unsaturated.mjs';
import { atmosphericBoundary, seepageFaceAudit } from './biot-seepage-face.mjs';
import { attachUnsaturatedLaw, unsaturatedTerms } from './unsaturated-biot.mjs';
import { coupledPlasticLaws, zeroCoupledPlastic, rebaseCoupledPlastic, stepCoupledPlastic, stepAtmosphericCoupledPlastic, COUPLED_PLASTIC_VERSION } from './coupled-plastic.mjs';
import { sha256Text } from './advanced-project.mjs';
import { buildBankK0Seed, seedK0State } from './geostatic-k0.mjs';

export function trialCoupledPlasticBank(){
  return {...trialUnsaturatedBank(),mechanicalTolerance:1e-6,fluidTolerance:1e-7,maxIterations:60,krylovLimit:32,krylovTarget:.12,fdStep:1e-5,initialLoadSteps:4,minDt:1e-3,maxAttempts:200};
}
const sum=a=>a.reduce((s,v)=>s+v,0);
function maxDelta(a,b){let m=0;for(let i=0;i<a.length;i+=3)m=Math.max(m,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]));return m;}
function snapshotFields(model,state,baseline){
  const hydraulic=unsaturatedFields(model,state.p);let yielded=0,active=0,maxPlastic=0,plasticVol=0;
  for(let i=0;i<hydraulic.gauss.length;i++){
    const g=hydraulic.gauss[i],v=state.history[i]-baseline.history[i],a=6*i;
    Object.assign(g,{effectiveStress:Array.from(state.stress.subarray(a,a+6)),plasticTensor:Array.from(state.plastic.subarray(a,a+6)),
      plasticNorm:state.history[i],plasticSinceHigh:v,lastPlasticIncrement:state.stepPlastic?.[i]??0,active:Boolean(state.active?.[i]),tension:Boolean(state.tension?.[i])});
    if(v>1e-12)yielded++;if(g.active)active++;maxPlastic=Math.max(maxPlastic,v);
    const t=model.system.tetrahedra[g.element],q=t.quadrature[g.gauss];
    plasticVol+=t.volume*q.weight*sum([0,1,2].map(j=>state.plastic[a+j]-baseline.plastic[a+j]));
  }
  return {...hydraulic,plasticPointsSinceHigh:yielded,activePoints:active,maxPlasticSinceHigh:maxPlastic,integratedPlasticVolumetricStrain:plasticVol};
}
/** Only committed steps enter snapshots. Failed targets are retained in the
 * solver log, and no strength-reduction or safety result is inferred. */
export function runCoupledPlasticBank(input=trialCoupledPlasticBank(),{onStep=()=>{}}={}){
  const cfg=input.flow,{p,mesh,model:baseModel,river,boundary,forces}=buildBiotBank(input),dates=input.outputDays;
  if(!Array.isArray(dates)||dates.length<2||dates[0]!==0||dates.at(-1)!==cfg.durationDays||dates.some((v,i)=>!Number.isFinite(v)||(i>0&&v<=dates[i-1]))||![input.maxDt,input.drawdownDt,input.minDt].every(v=>Number.isFinite(v)&&v>0)||input.maxDt>30||input.drawdownDt>cfg.drawdownDays||input.minDt>input.drawdownDt||!dates.includes(cfg.drawdownDays)||Math.ceil(cfg.durationDays/Math.min(input.maxDt,input.drawdownDt))>1000||!Number.isInteger(input.initialLoadSteps)||input.initialLoadSteps<1||input.initialLoadSteps>32||!Number.isInteger(input.maxAttempts)||input.maxAttempts<1||input.maxAttempts>1000)throw Error('Invalid coupled plastic bank schedule');
  if(Math.abs(cfg.initialRiver-cfg.inlandHead)>1e-9)throw Error('Coupled plastic bank requires equal initial heads');
  const model=attachUnsaturatedLaw(baseModel,cfg.hydraulics),laws=coupledPlasticLaws(model),b0=atmosphericBoundary(boundary(river(0)));
  const head0=model.gammaW*cfg.initialRiver,initialP=Float64Array.from(model.gravity,v=>head0-v),active0=new Uint8Array(model.n);
  for(let i=0;i<model.n;i++)if((Number.isFinite(b0.fixed[i])&&Math.abs(initialP[i]-b0.fixed[i])>1e-8)||(b0.eligible[i]&&initialP[i]>input.pressureTolerance))throw Error('Initial hydrostatic boundary incompatible');
  const t0=unsaturatedTerms(model,initialP),initialAudit=seepageFaceAudit(initialP,t0.flux,b0.eligible,active0);
  if(sum(Array.from(t0.flux,Math.abs))>1e-9)throw Error('Initial hydrostatic flux audit failed');
  const options={pressureTolerance:input.pressureTolerance,exchangeTolerance:input.exchangeTolerance,maxActiveIterations:input.maxActiveIterations,mechanicalTolerance:input.mechanicalTolerance,fluidTolerance:input.fluidTolerance,verifyTolerance:input.verifyTolerance,maxIterations:input.maxIterations,krylovLimit:input.krylovLimit,krylovTarget:input.krylovTarget,fdStep:input.fdStep};
  const targetForce=forces(river(0)),zero=zeroCoupledPlastic(model,initialP);
  const seed=input.initialStress===undefined?null:buildBankK0Seed(model,p,cfg.initialRiver,input.initialStress);
  const geostatic=seed?seedK0State(model,seed,targetForce):null;
  // Ramp the combined high-water equilibrium load at prescribed hydrostatic
  // pressure. The artificial compensating force at fraction 0 cancels
  // the fixed pore/weight correction; no hydraulic time or water budget
  // is attributed to this initialization. It is NOT a construction history.
  let state=geostatic?.state??{...zero,fSat:Float64Array.from(t0.rhs,v=>-v)},loadFraction=0,loadStep=1/input.initialLoadSteps,initLog=[],steps=[],snapshots=[],status='complete',reason=null;
  while(loadFraction<1-1e-10){
    const next=Math.min(1,loadFraction+loadStep),f=geostatic?Float64Array.from(targetForce,(v,i)=>v*next+geostatic.fStart[i]*(1-next)):Float64Array.from(targetForce,(v,i)=>next*v+(next-1)*t0.rhs[i]);
    try{
      const r=stepCoupledPlastic(model,state,f,initialP,laws,{...options,dt:0});
      const row={phase:'initialization',fraction:next,accepted:true,...r.diagnostics};initLog.push(row);onStep(row);
      state=r.state;loadFraction=next;loadStep=Math.min(1-loadFraction,loadStep*1.5);
    }catch(e){const row={phase:'initialization',fraction:next,accepted:false,reason:e.message};initLog.push(row);onStep(row);loadStep/=2;
      if(loadStep<1/128||initLog.length>=64){status='initialization-unresolved';reason=e.message;break;}}
    if(initLog.length>=64&&loadFraction<1-1e-10){status='initialization-unresolved';reason='initialization step cap';break;}
  }
  let time=0,active=active0,cum=0,cumBalance=0,cumIn=0,cumOut=0,cumRiver=0,cumInland=0,cumStrain=0,cumRetention=0,cumCompression=0,lastAudit=initialAudit,base=null;
  const target=[21.25,86,p.geometry.segmentLength/2];let probe=0;
  for(let i=1;i<model.n;i++)if(Math.hypot(...mesh.nodes[i].map((v,j)=>v-target[j]))<Math.hypot(...mesh.nodes[probe].map((v,j)=>v-target[j])))probe=i;
  function capture(t){
    snapshots.push({time:t,river:river(t),probePressure:state.p[probe],pressure:Array.from(state.p),displacement:Array.from(state.u,(v,i)=>v-base.u[i]),
      maxDisplacement:maxDelta(state.u,base.u),fields:snapshotFields(model,state,base),active:Array.from(active),faceAudit:lastAudit,
      netBoundaryInflow:cum,cumulativeWaterBalance:cumBalance,exposedDrainInflow:cumIn,exposedDrainOutflow:cumOut,riverNetInflow:cumRiver,inlandNetInflow:cumInland,
      strainStorageChange:cumStrain,retentionChange:cumRetention,compressionChange:cumCompression});
  }
  if(status==='complete'){
    state=rebaseCoupledPlastic(model,state);base=state;capture(0);
    outer:for(const end of dates.slice(1)){
      while(time<end-1e-10){
        const limit=time<cfg.drawdownDays-1e-10?input.drawdownDt:input.maxDt;
        let dt=Math.min(limit,end-time),ok=false;
        while(!ok){
          const next=time+dt,b=atmosphericBoundary(boundary(river(next)));
          try{
            const r=stepAtmosphericCoupledPlastic(model,state,forces(river(next)),b,laws,{...options,initialActive:active,dt});
            let riverNet=0,inlandNet=0;
            for(let i=0;i<model.n;i++)if(b.kind[i]==='river')riverNet+=r.boundaryVolume[i];else if(b.kind[i]==='inland')inlandNet+=r.boundaryVolume[i];
            const budget=riverNet+inlandNet+r.audit.inward-r.audit.outward;
            if(Math.abs(budget-r.diagnostics.boundaryInflow)>1e-9+1e-10*Math.max(1,Math.abs(budget)))throw Error('Coupled plastic boundary volume ledger mismatch');
            const log={phase:'drawdown',time:next,river:river(next),accepted:true,...r.diagnostics,activeSetIterations:r.activeIterations,faceAudit:r.audit,
              riverNetInflow:riverNet,inlandNetInflow:inlandNet,exposedDrainInflow:r.audit.inward,exposedDrainOutflow:r.audit.outward,activeSetTrace:r.activeTrace};
            cum+=budget;cumBalance+=r.diagnostics.balance;cumIn+=r.audit.inward;cumOut+=r.audit.outward;cumRiver+=riverNet;cumInland+=inlandNet;
            cumStrain+=r.diagnostics.strainStorageChange;cumRetention+=r.diagnostics.retentionChange;cumCompression+=r.diagnostics.compressionChange;
            state=r.state;active=r.active;lastAudit=r.audit;time=next;steps.push(log);onStep(log);ok=true;
            if(Math.abs(time-end)<1e-9)capture(time);
          }catch(e){
            const log={phase:'drawdown',time:next,dt,river:river(next),accepted:false,reason:e.message};steps.push(log);onStep(log);dt/=2;
            if(dt<input.minDt||steps.length>=input.maxAttempts){status='unresolved';reason=e.message;break outer;}
          }
          if(steps.length>=input.maxAttempts&&time<dates.at(-1)-1e-9){status='unresolved';reason='step cap';break outer;}
        }
      }
    }
  }
  // Checkpoint is only the most recent *accepted* state and has explicit
  // time and initialization fraction. No automatic resume/FS implementation.
  const checkpoint=base?{time,pressure:Array.from(state.p),absoluteDisplacement:Array.from(state.u),referenceU:Array.from(state.referenceU),stress:Array.from(state.stress),
    ...(state.stressOrigin===undefined?{}:{stressOrigin:Array.from(state.stressOrigin)}),plastic:Array.from(state.plastic),history:Array.from(state.history),shearHistory:Array.from(state.shearHistory),fSat:Array.from(state.fSat),content:Array.from(state.content),activeFace:Array.from(active)}:null;
  return {version:COUPLED_PLASTIC_VERSION,status,reason,inputHash:sha256Text(JSON.stringify(input)),inputs:input,
    materialRecords:[...new Map(model.materials.map(m=>[m.id,m])).values()].map(m=>({id:m.id,E:m.E,nu:m.nu,c:m.c,phi:m.phi,psi:m.psi,ft:m.ft,gammaDry:m.gammaDry,gammaSat:m.gammaSat,biot:m.biot,intrinsicStorage:m.intrinsicStorage,mobility:m.mobility,hydraulic:model.hydraulics.find(h=>h.id===m.id)})),
    mesh:{nodes:mesh.nodes,elements:mesh.elements,pressureNodes:mesh.nodes.slice(0,model.n),pressureElements:mesh.cornerElements,surface:mesh.surface,materialIds:mesh.elementMaterialIds},
    sizes:{nodes:mesh.nodes.length,pressureNodes:model.n,elements:mesh.elements.length,freeMechanicalDofs:model.k,elasticNnz:model.elasticNnz,couplingNnz:model.couplingNnz},
    initialAudit:{...initialAudit,waterFluxL1:sum(Array.from(t0.flux,Math.abs)),initialLoadFraction:loadFraction},initLog,
    ...(seed?{initialStress:{schema:seed.schema,method:'k0-overburden-relaxation',records:seed.records,seedMaxYield:seed.maxYield,seedVerticalRange:[seed.minVertical,seed.maxVertical],seedMaxHorizontal:seed.maxHorizontal,initialForceMismatch:geostatic.initialForceMismatch,seedGauss:seed.gauss,relaxationStatus:loadFraction===1?'accepted':'unresolved'}}:{}),
    lastTime:time,probe:{node:probe,xyz:mesh.nodes[probe]},steps,snapshots,checkpoint,cumulativeBalance:cumBalance,certifiedFS:null,
    applicability:'Experimental small-strain unsaturated two-way perfect Mohr-Coulomb plasticity; fixed-pressure initialization (proportional stress-free or K0 seed relaxation), trial strengths and hydraulic law; no calibrated soil, native PLAXIS parity, collapse mechanism or certified FS.'};
}
