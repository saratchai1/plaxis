// Keep the source model in SI. Convert engineering units only at the form boundary.
export const day=86400;
export const fields={
  width:[.01,10000], nx:[1,40,1,true], depth:[.01,10000], nz:[1,12,1,true],
  thickness:[.001,1000], cells:[1,160,1,true], E:[1e3,1e12,1e6], nu:[0,.49],
  k:[1e-14,.1], storage:[0,.001], alpha:[0,1],
  duration:[1,1e11,day], steps:[1,1000,1,true], surcharge:[0,1e9,1e3]
};
export const layerKeys=['thickness','cells','E','nu','k','storage','alpha'];
export const stageKeys=['duration','surcharge','steps'];
export const baseModel={
  units:'SI',analysis:'site',mode:'plane_strain',width:9,nx:2,
  layers:[
    {thickness:4,cells:6,E:15e6,nu:.28,k:2e-8,storage:2e-8,alpha:.9},
    {thickness:2,cells:4,E:8e6,nu:.33,k:6e-9,storage:3e-8,alpha:.95}
  ],
  stages:[
    {duration:10*day,surcharge:35000,steps:8},
    {duration:30*day,surcharge:70000,steps:12}
  ]
};

function exact(item,keys){
  return item && typeof item==='object' && !Array.isArray(item)
    && Object.keys(item).length===keys.length && keys.every(k=>Object.hasOwn(item,k));
}

export function valid(k,v){
  const [min,max,,integer]=fields[k];
  return Number.isFinite(v) && v>=min && v<=max && (k!=='alpha'||v>0)
    && (!integer||Number.isInteger(v));
}

export function options(model){
  return model.mode==='3d'?['width','nx','depth','nz']:['width','nx'];
}

export function sizes(m) {
  const ny=m.layers.reduce((s,l)=>s+l.cells,0);
  const steps=m.stages.reduce((s,v)=>s+v.steps,0);
  const across=(m.nx+1)*((m.nz||0)+1);
  return {steps,nodes:across*(ny+1),refinedNodes:across*(ny*2+1),elements:m.nx*ny*(m.nz||1)};
}

export function problem(m){
  if(!m || m.units!=='SI'||m.analysis!=='site'||!['plane_strain','3d'].includes(m.mode)
    ||!exact(m,['units','analysis','mode','layers','stages',...options(m)])
    ||!Array.isArray(m.layers)||m.layers.length<1||m.layers.length>12
    ||!Array.isArray(m.stages)||m.stages.length<1||m.stages.length>24
    ||m.layers.some(v=>!exact(v,layerKeys))||m.stages.some(v=>!exact(v,stageKeys)))return 'schema';
  if(options(m).some(k=>!valid(k,m[k]))||[...m.layers,...m.stages].some(
    v=>Object.keys(v).some(k=>!valid(k,v[k]))))return 'invalid';
  const {nodes,refinedNodes,steps}=sizes(m);
  if(m.layers.some(v=>v.cells>80)||m.stages.some(v=>v.steps>500)
    ||refinedNodes>(m.mode==='3d'?1500:3000)||steps>750||2*nodes*steps>240000)return 'overflow';
  return null;
}

export function checkResponse(m,packet){
  const r=packet?.result;
  if(problem(m))return false;
  const {steps,nodes,elements,refinedNodes}=sizes(m);
  const dof=m.mode==='3d'?4:3;
  const same=(a,b)=>a===b || !!(a&&b&&typeof a==='object'&&typeof b==='object'
    &&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length
    &&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k])));
  if(!same(m,packet?.model)||r?.converged!==true||!same(m,r.model)
    ||r.analysis!=='site'||r.units!=='SI'||r.designApproved!==false||!Array.isArray(r.history)||r.history.length!==steps
    ||r.mesh?.nodes!==nodes||r.mesh?.elements!==elements||r.mesh?.dof!==dof*nodes
    ||typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256)
    ||!Number.isFinite(Date.parse(r.calculatedAt))||!Number.isFinite(r.cumulativeOutflow)
    ||!Array.isArray(r.warnings)||!r.warnings.every(x=>typeof x==='string'))return false;
  if(r.study?.matchedSteps!==steps||r.study.designApproved!==false)return false;
  for(const key of ['mesh','time']){
    const trial=r.study[key],refine=key==='mesh';
    const count=refine?refinedNodes:nodes;
    if(trial?.steps!==(refine?steps:steps*2)||trial.mesh?.nodes!==count
      ||trial.mesh?.elements!==(refine?elements*2:elements)||trial.mesh?.dof!==dof*count
      ||!['maxResidual','maxForceError','maxWaterError'].every(k=>Number.isFinite(trial[k])&&trial[k]>=0)
      ||trial.maxResidual>1e-7)return false;
    for(const quantity of ['pressure','settlement']){
      const d=trial.differences?.[quantity];
      if(!Number.isFinite(trial[quantity])||!Number.isFinite(d?.maxAbs)||d.maxAbs<0
        ||!Number.isFinite(d.atTime)||d.atTime<=0||!Number.isFinite(d.finalDelta)
        ||Math.abs(d.finalDelta)>d.maxAbs
        ||!(d.relativeToPeak===null||(Number.isFinite(d.relativeToPeak)&&d.relativeToPeak>=0)))return false;
    }
  }
  let index=0,time=0;
  for(const [i,v] of m.stages.entries()){
    for(let j=0;j<v.steps;j++){
      time+=v.duration/v.steps;
      const s=r.history[index++];
      if(!s||!['time','settlement','pressure','relativeResidual','surcharge','outflow',
        'forceBalanceError','waterBalanceError'].every(k=>Number.isFinite(s[k]))
        ||s.stage!==i+1||s.surcharge!==v.surcharge||Math.abs(time-s.time)>1e-9*Math.max(1,time)
        ||s.relativeResidual<0||s.relativeResidual>1e-7||s.forceBalanceError<0||s.waterBalanceError<0)return false;
    }
  }
  return true;
}
