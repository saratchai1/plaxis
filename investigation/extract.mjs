import { readFile, writeFile } from 'node:fs/promises';
import { scenarios, bankInputs, bankPath } from '../teamg/drawdown.mjs';
import { schedule } from './plastic.mjs';
import { trial, variants } from './sensitivity.mjs';
import { plasticTrial } from './refine.mjs';
import { audit, metrics, circles, probe, splitElastic } from './diagnostics.mjs';

const read=async path=>JSON.parse(await readFile(path));
const load=id=>read('runs/r17/'+id+'.json');
const write=(id,value)=>writeFile('reports/s6006-'+id+'.json',JSON.stringify(value,(k,v)=>{
  if(typeof v==='number'&&!Number.isFinite(v))throw Error('Nonfinite '+k);
  return typeof v==='number'?Number(v.toPrecision(9)):v;
})+'\n');
const round=(x,n=5)=>x===null?null:Number(x.toFixed(n));

function surfaceNodes(mesh) {
  const top=mesh.surface.filter(f=>f.kind==='top').flatMap(f=>f.nodes);
  return [...new Set(top)].filter(i=>mesh.nodes[i][2]===10)
    .sort((a,b)=>mesh.nodes[a][0]-mesh.nodes[b][0]);
}

async function history() {
  const cases=[];
  for(const [id,days] of Object.entries(scenarios)) {
    const r=await load('plastic-'+id), checks=audit(r,schedule(id));
    const nodes=surfaceNodes(r.mesh);
    const section=nodes.map(i=>r.mesh.nodes[i].slice(0,2));
    const frames=[], detail=[], lem=[];
    for(const s of r.snapshots) {
      const m=metrics(r,s), l=circles(r,s);
      if([0,1,days,days+7].includes(s.time)){detail.push(m);lem.push(l);}
      const profile=nodes.flatMap(i=>s.displacement.slice(3*i,3*i+2).map(v=>round(v*1000,4)));
      frames.push([m.day,round(m.river_m),round(m.max_mm),round(m.maxHorizontal_mm),
        round(m.maxVertical_mm),round(m.pressure_kPa),round(m.excess_kPa),round(m.maxGradient),
        round(m.flux_m_d,8),m.plasticPoints,round(m.maxPlastic,8),
        round(l.best?.spencer??null),round(l.best?.bishop??null),round(m.exposedOut_m3),
        round(m.storage_m3),profile]);
    }
    const peak=r.snapshots.reduce((a,b)=>a.maxDisplacement>b.maxDisplacement?a:b);
    const mode=id==='A'?'plastic':'tight';
    const v5=await read(bankPath(id,mode,1));
    audit(v5,bankInputs(id,mode));
    // Verify every daily displacement and pressure field on the original ramp.
    for(const s of v5.snapshots)for(const k of ['pressure','displacement']) {
      const next=r.snapshots[s.time][k];
      if(s[k].length!==next.length||s[k].some((v,i)=>Math.abs(v-next[i])>1e-10))
        throw Error('Original ramp differs on '+id+' day '+s.time+' '+k);
    }
    const elastic=await read(bankPath(id,'elastic',1));
    audit(elastic,bankInputs(id,'elastic'));
    cases.push({id,days,checks,section,detail,lem,peakDay:peak.time,peak_mm:peak.maxDisplacement*1e3,
      originalHash:v5.inputHash,elasticSplit:{inputHash:elastic.inputHash,...splitElastic(elastic)},frames});
    console.log('Verified',id,frames.length,'solved states');
  }
  await write('history',{classification:'FIELD_DATA_PENDING',model:'Trial coupled elastoplastic Tet10/Tet4',
    probe_m:probe,holdDays:7,section_z_m:10,certifiedFS:null,designApproval:false,
    columns:['day','river_m','max_mm','maxHorizontal_mm','maxVertical_mm','pressure_kPa','excess_kPa',
      'maxGradient','flux_m_d','plasticPoints','maxPlastic','spencer','bishop','exposedOut_m3',
      'storage_m3','sectionDxDy_mm'],cases});
}

async function sensitivities() {
  const rows=[];
  for(const [tag,keys] of [['trial',Object.keys(variants)],['mc',[...Object.keys(variants),'k0','wide']]]){
    for(const id of keys) {
      const r=await load(tag+'-'+id);
      const input=tag==='mc'?plasticTrial(id):trial(variants[id]);
      const run={tag,id,change:variants[id]??id,status:r.status};
      if(r.status!=='complete') {
        rows.push({...run,reason:r.reason,failed:r.steps?.filter(s=>!s.accepted),lastTime:r.lastTime});
        continue;
      }
      rows.push({...run,checks:audit(r,input),endpoint:metrics(r,r.snapshots.at(-1))});
    }
  }
  await write('sensitivity',{classification:'SYNTHETIC',scope:'One-day trial perturbations',probe_m:probe,rows});
  if(rows.some(s=>s.status!=='complete'))process.exitCode=1;
}

async function strength(){
  const rows=[];
  for(const id of ['A','B','C','D','E','F','extended-A','extended-F']) {
    const {source,settings,safety:s,elapsedMs}=await load('strength-'+id);
    const last=s.accepted.at(-1),field=last.localization.sinceBaseline;
    rows.push({id,source,settings,elapsedMs,lastConverged:s.lastConverged,
      lastWithinScreen:s.lastWithinKinematicScreen,firstUnresolved:s.firstUnresolved,
      termination:s.termination,certifiedFS:s.certifiedFS,
      attempts:s.attempts.map(t=>({M:t.multiplier,accepted:t.accepted,reason:t.reason,
        maxDisplacementMm:t.maxDisplacementMm,reactionBalance:t.reactionBalance,
        screen:t.kinematics?.status})),
      localizationAtLast:field.thresholds.find(t=>t.fraction===.25)});
  }
  await write('strength',{classification:'FIELD_DATA_PENDING',rows});
}

async function recovery(){
  const rows=[];
  for(const id of Object.keys(scenarios)){
    const {source,riseDays,highHold,steps,rows:days,status,started,krylovTarget,krylovLimit}=await load('refill-'+id);
    const ok=steps.filter(s=>s.accepted);
    const max=f=>Math.max(...ok.map(f));
    const failed=steps.filter(s=>!s.accepted);
    const closure=ok.reduce((sum,s)=>sum+s.storageChange-s.boundaryInflow,0);
    if(status!=='complete'||days.length!==riseDays+highHold||Math.abs(ok.reduce((a,s)=>a+s.dt,0)-riseDays-highHold)>1e-8||
      days.at(-1).river!==schedule(id).flow.initialRiver||
      max(s=>s.mechanicalResidual)>1e-6||max(s=>s.reactionBalance)>1e-6||
      max(s=>s.fluidRelative)>1e-7||max(s=>s.faceInflow)>1e-9)throw Error('Check refill '+id);
    rows.push({id,source,riseDays,highHold,krylovTarget,krylovLimit,started,failed,days,closure_m3:closure,
      maxStepBalance_m3:max(s=>Math.abs(s.balance)),forceResidual:max(s=>s.mechanicalResidual),
      reactionError:max(s=>s.reactionBalance),fluidResidual:max(s=>s.fluidRelative)});
  }
  await write('recovery',{classification:'SYNTHETIC',scope:'Hypothetical refill after low-water hold',rows});
}

for (const key of process.argv.length>2?process.argv.slice(2):['history','sensitivity','strength','recovery']){
  await ({history,sensitivity:sensitivities,strength,recovery})[key]();
}
