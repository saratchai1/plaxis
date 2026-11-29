/**
 * Atmospheric seepage-face complementarity for saturated mixed Biot.
 * At exposed candidate nodes: gauge pressure <= 0, constrained inward
 * fluid flux/volume <= 0, and at least one is zero. No rainfall/evaporation.
 * This is a nodal unilateral boundary, not a retention law.
 */
import { steadyBiotPressure, stepSparseBiot } from './sparse-biot.mjs';

export const SEEPAGE_FACE_VERSION='0.8-saturated-seepage-face';
const finite=(x)=>typeof x==='number'&&Number.isFinite(x);
function validateBoundary(fixed,eligible,n){
  if(!fixed||fixed.length!==n||Array.from(fixed).some(v=>!finite(v)&&!Number.isNaN(v))||!eligible||eligible.length!==n||
    Array.from(eligible).some((v,i)=>(v!==0&&v!==1)||(v&&finite(fixed[i]))))throw Error('Invalid or overlapping essential/seepage-face boundary');
}
function verifyControls(pressureTolerance,exchangeTolerance,maxActiveIterations){
  if(!finite(pressureTolerance)||pressureTolerance<=0||pressureTolerance>1e-4||
    !finite(exchangeTolerance)||exchangeTolerance<=0||exchangeTolerance>1e-6||
    !Number.isInteger(maxActiveIterations)||maxActiveIterations<1||maxActiveIterations>500)throw Error('Invalid seepage-face tolerances');
}
export function atmosphericBoundary(bankBoundary){
  const {bc,kind}=bankBoundary;
  if(!bc||!kind||bc.length!==kind.length)throw Error('Invalid bank boundary');
  const eligible=Uint8Array.from(kind,v=>Number(v==='exposed-drain'));
  const fixed=Float64Array.from(bc,(v,i)=>eligible[i]?NaN:v);
  validateBoundary(fixed,eligible,bc.length);
  return {fixed,eligible,kind};
}
/** Diagnose the actual discrete nodal constraint reactions. Free-node
 * equation residual is numerical error, not imposed boundary exchange.
 * exchange units are m^3/day for steady or m^3 for a transient step. */
export function seepageFaceAudit(pressure,exchange,eligible,active){
  let count=0,candidates=0,maxPositivePressure=0,maxActivePressure=0,maxInactiveResidual=0,freeResidualL1=0,
    inward=0,outward=0,maxInward=0,complementarity=0;
  for(let i=0;i<eligible.length;i++)if(eligible[i]){
    if(!finite(pressure[i])||!finite(exchange[i]))throw Error('Nonfinite seepage-face state');
    candidates++;maxPositivePressure=Math.max(maxPositivePressure,pressure[i]);
    if(active[i]){
      count++;maxActivePressure=Math.max(maxActivePressure,Math.abs(pressure[i]));
      const v=exchange[i];inward+=Math.max(v,0);outward+=Math.max(-v,0);
      maxInward=Math.max(maxInward,v);complementarity=Math.max(complementarity,Math.abs(pressure[i]*v));
    }else{
      maxInactiveResidual=Math.max(maxInactiveResidual,Math.abs(exchange[i]));freeResidualL1+=Math.abs(exchange[i]);
    }
  }
  return {candidates,activeNodes:count,inactiveNodes:candidates-count,maxPositivePressure,maxActivePressure,
    inward,outward,maxInward,maxInactiveResidual,freeResidualL1,complementarity};
}
/** Equality solve is pure with respect to the previous committed physical state.
 * First try primal-dual simultaneous switching; if a mask repeats, switch to
 * feasible primal active-set steps with one blocking constraint at a time.
 * The inner equality solver's own force/fluid acceptance is mandatory.
 */
export function solveAtmosphericSet({n,fixed,eligible,initialPressure,initialActive=null,solve,pressureTolerance=1e-6,exchangeTolerance=1e-9,maxActiveIterations=100}){
  validateBoundary(fixed,eligible,n);verifyControls(pressureTolerance,exchangeTolerance,maxActiveIterations);
  if(!initialPressure||initialPressure.length!==n||Array.from(initialPressure).some(v=>!finite(v))||
     (initialActive&&(initialActive.length!==n||Array.from(initialActive).some(v=>v!==0&&v!==1))))throw Error('Invalid initial seepage-face iterate');
  let active=Uint8Array.from(eligible,(v,i)=>Number(Boolean(v&&(initialActive?.[i]||initialPressure[i]>pressureTolerance))));
  const trace=[],seen=new Set();let primal=false,feasible=null;
  const signature=()=>Array.from(active).join('');
  function beginPrimal(){
    // Algorithmic feasible iterate only. Never clip a returned pressure field.
    feasible=Float64Array.from(initialPressure,(v,i)=>finite(fixed[i])?fixed[i]:eligible[i]?Math.min(v,0):v);
    active=Uint8Array.from(eligible,(v,i)=>Number(Boolean(v&&feasible[i]===0)));
    primal=true;
  }
  for(let iteration=1;iteration<=maxActiveIterations;iteration++){
    const key=signature();
    if(!primal&&seen.has(key))beginPrimal();
    seen.add(signature());
    const bc=Float64Array.from(fixed,(v,i)=>active[i]?0:v),r=solve(bc);
    if(!r||r.pressure?.length!==n||r.exchange?.length!==n||
      Array.from(r.pressure).some(v=>!finite(v))||Array.from(r.exchange).some(v=>!finite(v)))throw Error('Invalid atmospheric equality solve');
    for(let i=0;i<n;i++)if(finite(bc[i])&&Math.abs(r.pressure[i]-bc[i])>pressureTolerance)throw Error('Equality solve did not enforce pressure boundary');
    const audit=seepageFaceAudit(r.pressure,r.exchange,eligible,active);
    const add=[],remove=[];
    for(let i=0;i<n;i++)if(eligible[i]){
      if(active[i]&&r.exchange[i]>exchangeTolerance)remove.push(i);
      if(!active[i]&&r.pressure[i]>pressureTolerance)add.push(i);
    }
    // Check cumulative inward exchange as well; many small positive values
    // cannot silently accumulate. Release the largest offending constraint.
    if(audit.inward>exchangeTolerance&&!remove.length){
      let worst=-1;for(let i=0;i<n;i++)if(active[i]&&r.exchange[i]>0&&(worst<0||r.exchange[i]>r.exchange[worst]))worst=i;
      if(worst>=0)remove.push(worst);
    }
    trace.push({iteration,method:primal?'feasible-primal':'primal-dual',...audit,activate:add.length,release:remove.length,innerIterations:r.innerIterations??null});
    if(!add.length&&!remove.length){
      if(audit.maxPositivePressure>pressureTolerance||audit.maxActivePressure>pressureTolerance||audit.inward>exchangeTolerance)throw Error('Seepage-face complementarity audit failed');
      return {...r,active:new Uint8Array(active),bc,audit,activeIterations:iteration,trace};
    }
    if(!primal){for(const i of add)active[i]=1;for(const i of remove)active[i]=0;continue;}
    if(add.length){
      // Move along the feasible segment to the first blocking constraint.
      let alpha=1,block=-1;
      for(const i of add){
        const a=-feasible[i]/(r.pressure[i]-feasible[i]);
        if(a<alpha||(a===alpha&&(block<0||i<block))){alpha=Math.max(0,a);block=i;}
      }
      if(block<0)throw Error('No blocking seepage-face constraint');
      for(let i=0;i<n;i++)feasible[i]+=alpha*(r.pressure[i]-feasible[i]);
      feasible[block]=0;active[block]=1;
    }else{
      feasible=Float64Array.from(r.pressure,(v,i)=>eligible[i]?Math.min(v,0):v);
      let worst=remove[0];for(const i of remove)if(r.exchange[i]>r.exchange[worst])worst=i;
      active[worst]=0;
    }
  }
  throw Error('Atmospheric seepage-face active set did not converge within '+maxActiveIterations+' iterations');
}
/** Initial steady flow with complementarity. Reconstruct the constrained
 * reaction from the full diffusion operator, in relative pressure-head units.
 */
export function steadyAtmosphericBiot(model,boundary,options={}){
  const {fixed,eligible}=boundary,anchor=Array.from(fixed).findIndex(Number.isFinite);
  if(anchor<0)throw Error('Steady atmosphere requires a reservoir head');
  const datum=fixed[anchor]+model.gravity[anchor];
  const initialPressure=options.initialPressure??Float64Array.from(model.gravity,v=>datum-v);
  return solveAtmosphericSet({n:model.n,fixed,eligible,initialPressure,initialActive:options.initialActive,
    pressureTolerance:options.pressureTolerance,exchangeTolerance:options.exchangeTolerance,maxActiveIterations:options.maxActiveIterations,
    solve:bc=>{
      // A common prescribed total head is the exact hydrostatic no-flow
      // solution. Remove machine-roundoff differences in its assembly,
      // but return the original essential pressures exactly.
      const same=Array.from(bc).every((v,i)=>!finite(v)||Math.abs(v+model.gravity[i]-datum)<=1e-12*Math.max(1,Math.abs(datum)));
      let pressure,relative;
      if(same){pressure=Float64Array.from(model.gravity,(v,i)=>finite(bc[i])?bc[i]:datum-v);relative=0;}
      else{const r=steadyBiotPressure(model,bc,{tolerance:1e-10});pressure=r.pressure;relative=r.freeResidual;}
      const h=Float64Array.from(pressure,(v,i)=>v+model.gravity[i]-datum),exchange=model.diffusion(h);
      const freeL1=Array.from(exchange).reduce((a,v,i)=>a+(finite(bc[i])?0:Math.abs(v)),0);
      const totalL1=Array.from(exchange).reduce((a,v)=>a+Math.abs(v),0);
      const balance=Array.from(exchange).reduce((a,v)=>a+v,0);
      if(freeL1>1e-10+1e-8*totalL1||Math.abs(balance)>1e-10+1e-8*totalL1)throw Error('Independent steady atmospheric fluid audit failed');
      return {pressure,exchange,freeResidual:relative,freeFluidL1:freeL1,waterBalanceRate:balance};
    }});
}
/** Advance a coupled time step; every rejected mask solves from previous,
 * not the state of a rejected mask. */
export function stepAtmosphericBiot(model,previous,f,boundary,options={}){
  const {fixed,eligible}=boundary;
  const r=solveAtmosphericSet({n:model.n,fixed,eligible,initialPressure:previous.p,initialActive:options.initialActive,
    pressureTolerance:options.pressureTolerance,exchangeTolerance:options.exchangeTolerance,maxActiveIterations:options.maxActiveIterations,
    solve:bc=>{
      const ans=stepSparseBiot(model,previous,f,bc,options);
      return {pressure:ans.state.p,exchange:ans.boundaryVolume,innerIterations:ans.diagnostics.iterations,ans};
    }});
  const {ans,active,bc,audit,activeIterations,trace}=r;
  return {...ans,active,bc,audit,activeIterations,trace};
}
