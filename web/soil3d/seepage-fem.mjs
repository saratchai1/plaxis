/** Experimental variably saturated seepage on the conforming Tet4 corner mesh.
 * H = y + pressure head; m, days, m/day, volumetric water content.
 * Mixed-form Richards, lumped material-specific storage, backward Euler,
 * element-averaged Mualem relative conductivity and seepage-face active set.
 * No deformation-to-flow feedback, no rainfall, no hysteresis.
 */
import { tetraGeometry, solveSparseSystem } from './fem.mjs';
import { buildAdvancedMesh } from './advanced-fem.mjs';
import { trialNonlinearProject } from './nonlinear-fem.mjs';
import { normalizeAdvancedProject, advancedProjectKey, sha256Text } from './advanced-project.mjs';

export const FLOW_VERSION='0.6-experimental';
const DAY=86400;
const sum=a=>a.reduce((s,v)=>s+v,0);
const finite=(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v))throw Error('Invalid '+name);return v;};
export function hydraulicLaw(psi,m){
  const {thetaR,thetaS,alpha,n,Ss,krFloor}=m;
  if(psi>=0)return {theta:thetaS,storage:thetaS+Ss*psi,capacity:Ss,Se:1,kr:1};
  const h=-psi,b=1-1/n,x=(alpha*h)**n,Se=(1+x)**(-b);
  const theta=thetaR+(thetaS-thetaR)*Se;
  const capacity=(thetaS-thetaR)*b*n*alpha*(alpha*h)**(n-1)*(1+x)**(-b-1);
  // Numerically stable Mualem expression; the floor is explicit regularization.
  const term=1-(x/(1+x))**b,kr=Math.max(krFloor,Math.sqrt(Se)*term*term);
  return {theta,storage:theta,capacity:Math.max(0,capacity),Se,kr};
}
export function validateHydraulic(m){
  for(const k of ['kx','ky','kz','thetaR','thetaS','alpha','n','Ss','krFloor'])finite(m[k],k);
  if(![m.kx,m.ky,m.kz].every(k=>k>0&&k<=1)||m.thetaR<0||m.thetaS<=m.thetaR||m.thetaS>=.9||m.alpha<=0||m.alpha>100||m.n<=1.01||m.n>6||m.Ss<=0||m.Ss>.1||m.krFloor<=0||m.krFloor>1e-2)throw Error('Hydraulic parameters outside supported range');
  return m;
}
export function createFlowModel(mesh,hydraulics){
  const n=mesh.cornerNodeCount??mesh.nodes.length,nodes=mesh.nodes.slice(0,n),elements=mesh.cornerElements??mesh.elements.map(e=>e.slice(0,4));
  const map=new Map();for(const m of hydraulics){validateHydraulic(m);if(map.has(m.id))throw Error('Duplicate hydraulic material');map.set(m.id,m);}
  const tets=elements.map((ids,e)=>{
    if(ids.length!==4||ids.some(i=>!Number.isInteger(i)||i<0||i>=n))throw Error('Invalid hydraulic corner mesh');
    const m=map.get(mesh.elementMaterialIds[e]);if(!m)throw Error('Missing hydraulic material '+mesh.elementMaterialIds[e]);
    const g=tetraGeometry(ids.map(i=>nodes[i])),K=[m.kx*DAY,m.ky*DAY,m.kz*DAY];
    const local=g.gradients.map(a=>g.gradients.map(b=>g.volume*sum(a.map((x,j)=>x*K[j]*b[j]))));
    return {ids,m,volume:g.volume,gradients:g.gradients,K,local};
  });
  const links=Array.from({length:n},()=>new Map()),weights=Array.from({length:n},()=>new Map());
  for(const t of tets)for(const i of t.ids){const w=weights[i];w.set(t.m.id,(w.get(t.m.id)||0)+t.volume/4);for(const j of t.ids)links[i].set(j,0);}
  const rows=links.map(m=>Array.from(m.keys()).sort((a,b)=>a-b)),rowPtr=new Int32Array(n+1);
  rows.forEach((row,i)=>{rowPtr[i+1]=rowPtr[i]+row.length;});const colIndex=Int32Array.from(rows.flat()),lookup=rows.map((r,i)=>new Map(r.map((j,k)=>[j,rowPtr[i]+k])));
  tets.forEach(t=>t.positions=t.ids.map(i=>t.ids.map(j=>lookup[i].get(j))));
  const lump=weights.map(w=>Array.from(w,([id,v])=>({m:map.get(id),v})));
  if(lump.some(w=>!w.length))throw Error('Isolated hydraulic node');
  return {nodes,tets,lump,rowPtr,colIndex,lookup,n,datum:Math.min(...nodes.map(p=>p[1])),mesh};
}
function stateTerms(model,H){
  const {nodes,n,tets,rowPtr,colIndex,lump}=model,W=new Float64Array(n),C=new Float64Array(n),values=new Float64Array(colIndex.length),flux=new Float64Array(n),elements=[];
  for(let i=0;i<n;i++){const psi=H[i]-nodes[i][1];for(const {m,v} of lump[i]){const law=hydraulicLaw(psi,m);W[i]+=v*law.storage;C[i]+=v*Math.max(law.capacity,1e-10);}}
  for(const t of tets){
    const law=t.ids.map(i=>hydraulicLaw(H[i]-nodes[i][1],t.m)),kr=sum(law.map(v=>v.kr))/4,grad=[0,0,0];
    for(let a=0;a<4;a++){const h=H[t.ids[a]]-H[t.ids[0]];for(let j=0;j<3;j++)grad[j]+=h*t.gradients[a][j];}
    const darcy=grad.map((v,j)=>-kr*t.K[j]*v);
    for(let a=0;a<4;a++)for(let b=0;b<4;b++){
      const v=t.local[a][b]*kr;values[t.positions[a][b]]+=v;
      flux[t.ids[a]]+=v*(H[t.ids[b]]-H[t.ids[0]]);
    }
    elements.push({kr,Se:sum(law.map(v=>v.Se))/4,darcy});
  }
  return {W,C,values,flux,elements};
}
function reducedSolve(model,terms,oldW,H,boundary,dt){
  const {n,rowPtr,colIndex}=model,free=[],index=new Int32Array(n).fill(-1),shift=model.datum;
  for(let i=0;i<n;i++)if(!Number.isFinite(boundary[i])){index[i]=free.length;free.push(i);}
  if(!free.length)return {head:new Float64Array(boundary),iterations:0};
  const rp=new Int32Array(free.length+1),col=[],val=[],diag=new Float64Array(free.length),rhs=new Float64Array(free.length);
  for(let k=0;k<free.length;k++){
    const i=free[k],c=dt>0?terms.C[i]/dt:0;let b=dt>0?c*(H[i]-shift)-(terms.W[i]-oldW[i])/dt:0;
    for(let j=rowPtr[i];j<rowPtr[i+1];j++){
      const node=colIndex[j],v=terms.values[j]+(node===i?c:0);
      if(index[node]>=0){col.push(index[node]);val.push(v);if(node===i)diag[k]=v;}
      else b-=v*(boundary[node]-shift);
    }
    rp[k+1]=col.length;rhs[k]=b;
    if(!(diag[k]>0&&Number.isFinite(diag[k])))throw Error('Invalid hydraulic diagonal');
  }
  const result=solveSparseSystem({rowPtr:rp,colIndex:Int32Array.from(col),values:Float64Array.from(val),diagonal:diag},rhs,{initial:Float64Array.from(free,i=>H[i]-shift),tolerance:1e-11,maxIterations:6000});
  const head=new Float64Array(boundary);free.forEach((i,k)=>head[i]=result.x[k]+shift);
  return {head,iterations:result.iterations};
}
/** Fixed head nodes are finite; all others NaN. dryFace nodes may only discharge
 * at H=y (atmospheric); if unsaturated they have zero imposed flux.
 */
export function solveFlowStep(model,oldHead,guess,bcs,{dt=0,maxIter=150,headTol=2e-5,massTol=2e-6}={}){
  if(oldHead.length!==model.n||guess.length!==model.n||bcs.fixed.length!==model.n||bcs.dryFace.length!==model.n||!Array.from(oldHead).every(Number.isFinite)||!Array.from(guess).every(Number.isFinite)||!(dt>=0&&Number.isFinite(dt))||!Number.isInteger(maxIter)||maxIter<1||maxIter>500||!(headTol>0&&massTol>0))throw Error('Invalid flow-step settings');
  if(!Array.from(bcs.fixed).some(Number.isFinite))throw Error('At least one prescribed head is required');
  const oldW=stateTerms(model,oldHead).W;let H=new Float64Array(guess),active=new Uint8Array(model.n),last=null;
  for(let i=0;i<model.n;i++){if(Number.isFinite(bcs.fixed[i]))H[i]=bcs.fixed[i];else if(bcs.dryFace[i]&&H[i]>model.nodes[i][1]){active[i]=1;H[i]=model.nodes[i][1];}}
  function inspect(head,terms){
    const residual=new Float64Array(model.n),storage=new Float64Array(model.n);
    for(let i=0;i<model.n;i++){storage[i]=dt>0?(terms.W[i]-oldW[i])/dt:0;residual[i]=storage[i]+terms.flux[i];}
    const scale=Math.max(1e-10,sum(Array.from(storage,Math.abs))+sum(Array.from(terms.flux,Math.abs)));
    const absTol=1e-10+massTol*scale;let freeError=0,fluxFixed=0,fluxSeep=0,violation=0,changes=0;
    for(let i=0;i<model.n;i++){
      if(Number.isFinite(bcs.fixed[i])){fluxFixed+=residual[i];continue;}
      if(active[i]){fluxSeep+=residual[i];if(residual[i]>absTol/Math.max(1,model.n)){changes++;active[i]=0;}}
      else {freeError+=Math.abs(residual[i]);if(bcs.dryFace[i]&&head[i]>model.nodes[i][1]+headTol){violation=Math.max(violation,head[i]-model.nodes[i][1]);active[i]=1;changes++;}}
    }
    return {residual,scale,absTol,freeError,fluxFixed,fluxSeep,violation,changes,storageRate:sum(storage),balanceRate:sum(storage)-fluxFixed-fluxSeep};
  }
  for(let iter=0;iter<=maxIter;iter++){
    const terms=stateTerms(model,H),d=inspect(H,terms);last=d;
    if(d.changes===0&&d.freeError<=d.absTol&&Math.abs(d.balanceRate)<=d.absTol){
      const storageChange=dt>0?sum(terms.W)-sum(oldW):0;
      return {ok:true,head:H,iterations:iter,active:new Uint8Array(active),storage:sum(terms.W),storageChange,
        fixedInflow:d.fluxFixed,seepageInflow:d.fluxSeep,balanceRate:d.balanceRate,freeResidualL1:d.freeError,relativeMassResidual:d.freeError/d.scale,waterBalanceError:dt>0?d.balanceRate*dt:0,elements:terms.elements};
    }
    if(iter===maxIter)break;
    const boundary=new Float64Array(bcs.fixed);
    for(let i=0;i<model.n;i++)if(!Number.isFinite(boundary[i])&&active[i])boundary[i]=model.nodes[i][1];
    let r;try{r=reducedSolve(model,terms,oldW,H,boundary,dt);}catch(e){return {ok:false,reason:e.message,iterations:iter};}
    const next=r.head;
    // Damping of free Picard iterates; imposed heads are enforced exactly.
    const damp=iter<8?.85:.55;
    H=Float64Array.from(next,(v,i)=>Number.isFinite(boundary[i])?boundary[i]:H[i]+damp*(v-H[i]));
    if(!H.every(Number.isFinite)||H.some(v=>Math.abs(v-model.datum)>1e5))return {ok:false,reason:'Nonfinite or excessive hydraulic head',iterations:iter};
  }
  return {ok:false,reason:'Picard/seepage-face iteration limit',iterations:maxIter,freeResidualL1:last?.freeError,relativeMassResidual:last?last.freeError/last.scale:null};
}
export function trialFlowConfig(){
  const mechanical=trialNonlinearProject(),p=mechanical.project;
  const params={'sand-fill':[.055,.36,3.0,2.1,1e-4],'cl-medium':[.08,.44,.7,1.35,3e-4],'cl-very-stiff':[.07,.42,.5,1.3,1e-4],'cl-hard':[.06,.38,.35,1.25,5e-5],'riprap':[.01,.30,6,2.5,1e-5],'clay-effective-trial':[.08,.44,.7,1.35,3e-4]};
  const conductivity={'sand-fill':[1e-4,5e-5,1e-4],'cl-medium':[2e-9,1e-9,2e-9],'cl-very-stiff':[6e-10,3e-10,6e-10],'cl-hard':[2e-10,1e-10,2e-10],'riprap':[1e-2,1e-2,1e-2],'clay-effective-trial':[2e-9,1e-9,2e-9]};
  return {mechanical,hydraulics:p.materials.map(m=>{const [thetaR,thetaS,alpha,n,Ss]=params[m.id];const [kx,ky,kz]=conductivity[m.id];return {id:m.id,kx,ky,kz,thetaR,thetaS,alpha,n,Ss,krFloor:1e-7,source:'Illustrative hydraulic trial, not measured'};}),initialRiver:99.1,finalRiver:87.4,inlandHead:99.1,drawdownDays:1,durationDays:30,initialDt:.125,maxDt:2,headTol:2e-5,massTol:2e-6,maxIter:150,mechanicsMode:'elastic',mechanicalSnapshots:4};
}
export function flowMesh(cfg){
  const p=normalizeAdvancedProject(cfg.mechanical.project),resolution=cfg.mechanical.resolution;
  if(!['preview','coarse','standard'].includes(resolution))throw Error('Invalid seepage mesh resolution');
  p.analysis.elementType='tet10';p.analysis.mesh=resolution==='preview'?'coarse':resolution;
  return {p,mesh:buildAdvancedMesh(p,resolution==='preview'?[8,5,2]:null)};
}
export function bankBoundary(model,p,river,inland){
  const n=model.n,top=new Uint8Array(n),fixed=new Float64Array(n).fill(NaN),dryFace=new Uint8Array(n);
  for(const f of model.mesh.surface)if(f.kind==='top')for(const i of f.nodes)top[i]=1;
  const xmax=model.mesh.bounds.max[0],run=(p.geometry.crestElevation-p.geometry.toeElevation)*p.geometry.slopeHV;
  for(let i=0;i<n;i++){const [x,y]=model.nodes[i];if(Math.abs(x-xmax)<1e-8)fixed[i]=inland;
    else if(top[i]){if(x<=run+1e-8&&y<=river+1e-8)fixed[i]=river;else dryFace[i]=1;}}
  return {fixed,dryFace};
}
function validateConfig(cfg,p){
  for(const k of ['initialRiver','finalRiver','inlandHead','drawdownDays','durationDays','initialDt','maxDt','headTol','massTol'])finite(cfg[k],k);
  const min=p.geometry.toeElevation-p.geometry.foundationDepth,crest=p.geometry.crestElevation;
  if(cfg.finalRiver>cfg.initialRiver||cfg.initialRiver>crest||cfg.finalRiver<min-5||cfg.inlandHead<min-5||cfg.inlandHead>crest+10||cfg.drawdownDays<=0||cfg.durationDays<cfg.drawdownDays||cfg.durationDays>365||cfg.initialDt<=0||cfg.maxDt<cfg.initialDt||cfg.maxDt>30||cfg.headTol<1e-7||cfg.headTol>.01||cfg.massTol<1e-9||cfg.massTol>.001||!Number.isInteger(cfg.maxIter)||cfg.maxIter<1||cfg.maxIter>500)throw Error('Invalid water schedule/solver controls');
}
const FLOW_FIELDS=['initialRiver','finalRiver','inlandHead','drawdownDays','durationDays','initialDt','maxDt','headTol','massTol','maxIter'];
const HYDRAULIC_FIELDS=['id','kx','ky','kz','thetaR','thetaS','alpha','n','Ss','krFloor'];

export function hydraulicInputHash(cfg,p){
  validateConfig(cfg,p);
  const hydraulic=cfg.hydraulics.map(m=>{const material=validateHydraulic(m);return HYDRAULIC_FIELDS.map(k=>material[k]);});
  hydraulic.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  return sha256Text(JSON.stringify([FLOW_VERSION,advancedProjectKey(p),cfg.mechanical.resolution,
    FLOW_FIELDS.map(k=>cfg[k]),hydraulic]));
}
export function hydraulicTransferHash(inputHash,mesh,snapshots){
  return sha256Text(JSON.stringify([inputHash,mesh.nodes,mesh.elements,mesh.materialIds,
    snapshots.map(s=>[s.time,s.river,s.head])]));
}
export function runSeepage(cfg,{onStep=()=>{}}={}){
  const {p,mesh}=flowMesh(cfg);validateConfig(cfg,p);const model=createFlowModel(mesh,cfg.hydraulics);
  const inputHash=hydraulicInputHash(cfg,p);
  const river=t=>cfg.initialRiver+(cfg.finalRiver-cfg.initialRiver)*Math.min(1,t/cfg.drawdownDays);
  const options={maxIter:cfg.maxIter,headTol:cfg.headTol,massTol:cfg.massTol};
  const start=new Float64Array(model.n).fill(cfg.initialRiver);
  const s0=solveFlowStep(model,start,start,bankBoundary(model,p,river(0),cfg.inlandHead),{...options,dt:0});
  if(!s0.ok)return {version:FLOW_VERSION,status:'initial-not-converged',reason:s0.reason,steps:[],snapshots:[]};
  const probeTarget=[p.geometry.slopeHV*(p.geometry.crestElevation-p.geometry.toeElevation)*.65,p.geometry.toeElevation-1,p.geometry.segmentLength/2];
  let probe=0;for(let i=1;i<model.n;i++)if(Math.hypot(...model.nodes[i].map((v,j)=>v-probeTarget[j]))<Math.hypot(...model.nodes[probe].map((v,j)=>v-probeTarget[j])))probe=i;
  const dates=[0,...[cfg.drawdownDays/4,cfg.drawdownDays,cfg.drawdownDays*3,cfg.drawdownDays*7,cfg.durationDays/2,cfg.durationDays].filter(v=>v>0&&v<=cfg.durationDays)].sort((a,b)=>a-b).filter((v,i,a)=>i===0||v-a[i-1]>1e-10);
  const snapshots=[],steps=[];let H=s0.head,t=0,dt=cfg.initialDt,cumulativeBoundary=0,cumulativeBalance=0,failed=0;
  function snapshot(r,time){const pressure=Array.from(r.head,(h,i)=>p.water.gammaW*Math.max(h-model.nodes[i][1],0)),psi=Array.from(r.head,(h,i)=>h-model.nodes[i][1]);
    snapshots.push({time,river:river(time),head:Array.from(r.head),pressure,pressureHead:psi,active:Array.from(r.active),elementFields:r.elements,storage:r.storage,probePressure:pressure[probe],maxPressure:Math.max(...pressure),cumulativeBoundary,cumulativeBalance});
  }
  snapshot(s0,0);onStep({time:0,river:river(0),accepted:true,iterations:s0.iterations});
  for(const end of dates.slice(1)){
    while(t<end-1e-10){
      const step=Math.min(dt,end-t),target=t+step;
      const r=solveFlowStep(model,H,H,bankBoundary(model,p,river(target),cfg.inlandHead),{...options,dt:step});
      const log={time:target,dt:step,river:river(target),accepted:r.ok,iterations:r.iterations,reason:r.reason??null};
      if(r.ok){const boundaryVolume=step*(r.fixedInflow+r.seepageInflow);cumulativeBoundary+=boundaryVolume;cumulativeBalance+=r.waterBalanceError;Object.assign(log,{storageChange:r.storageChange,boundaryVolume,waterBalanceError:r.waterBalanceError,freeResidualL1:r.freeResidualL1,relativeMassResidual:r.relativeMassResidual,seepageInflow:r.seepageInflow});H=r.head;t=target;dt=Math.min(cfg.maxDt,step*(r.iterations<20?1.6:1.15));if(Math.abs(t-end)<1e-9)snapshot(r,t);}
      else {failed++;dt=step/2;}
      steps.push(log);onStep(log);
      if((!r.ok&&dt<Math.min(cfg.initialDt/128,1e-4))||steps.length>=700)return {version:FLOW_VERSION,status:'time-step-unresolved',reason:r.reason??'Step cap',lastTime:t,steps,snapshots,probe:{node:probe,xyz:model.nodes[probe]},mesh:{nodes:model.nodes,elements:model.tets.map(t=>t.ids),surface:mesh.surface,materialIds:mesh.elementMaterialIds},cumulativeBalance,failed};
    }
  }
  const outputMesh={nodes:model.nodes,elements:model.tets.map(t=>t.ids),surface:mesh.surface,materialIds:mesh.elementMaterialIds};
  return {version:FLOW_VERSION,status:'complete',lastTime:t,steps,snapshots,probe:{node:probe,xyz:model.nodes[probe]},
    mesh:outputMesh,cumulativeBalance,failed,inputHash,transferHash:hydraulicTransferHash(inputHash,outputMesh,snapshots)};
}
