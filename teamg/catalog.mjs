import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { solveBiotTet10Column, trialBiotTet10Column } from '../web/soil3d/biot-tet10-column.mjs';
import { solveBeam } from '../web/soil3d/riverbank-structural-review.mjs';
import { trialProject, searchSlope } from '../web/soil3d/stability-kernel.mjs';
import { runSeepage, trialFlowConfig } from '../web/soil3d/seepage-fem.mjs';
import { sha256Text } from '../web/soil3d/advanced-project.mjs';
import { ring, drain } from './radial.mjs';

const groups = [
  ['BSC','Bangkok Soft Clay',10,'column','Confined clay, top drainage, stiffness sweep'],
  ['EXC','Deep Excavation',10,'beam','Wall strip, two ideal braces, lateral pressure and elastic toe springs'],
  ['EMB','Embankment on Soft Soil',10,'column','Broad embankment centre, instantaneous uniform fill pressure'],
  ['PVD','PVD and Vacuum Consolidation',5,'drain','Ideal radial drainage, imposed vacuum pressure'],
  ['RIV','Riverbank Stability',10,'bishop','Circular search with prescribed water, limit equilibrium only'],
  ['RDD','Rapid Drawdown',5,'flow','3D transient slope seepage with changing reservoir stage'],
  ['PIL','Pile Foundations',10,'beam','Lateral head loading on a sprung pile'],
  ['TUN','Tunnels and Underground Structures',5,'ring','Annular lining under uniform external pressure'],
  ['DAM','Earth Dams and Seepage',10,'flow','Upstream half-section seepage, fixed internal head'],
  ['SSI','Soil-Structure Interaction',5,'beam','Footing beam on independent elastic springs']
];

function parameters(code,i) {
  switch(code) {
    case 'BSC': return {height:6,E:2500+500*i,load:20};
    case 'EMB': return {height:8,E:6000,load:18*(1+i/4)};
    case 'PVD': return {elements:48,inner:.03,outer:.55,ch:.003,dt:.25,steps:120,initialPressure:30,drainPressure:-10*i};
    case 'TUN': return {elements:32,inner:3,outer:3.3,E:28e6,nu:.2,internalPressure:0,externalPressure:50*i};
    case 'RIV': return {ratio:1.5+i*.2,head:96,river:89};
    case 'RDD': return {drawdownDays:i,durationDays:7,finalRiver:91};
    case 'DAM': return {drawdownDays:1,durationDays:5,finalRiver:98.5-.5*i};
    case 'EXC': return {EI:1.4e6,spring:9000,head:0,lateral:10+i,spacing:1,braces:[2,7],embed:12};
    case 'PIL': return {EI:5e5,spring:2000+i*400,head:50,lateral:0,spacing:1,braces:[],embed:0};
    case 'SSI': return {EI:3e5,spring:2000*i,head:0,lateral:40,spacing:.5,braces:[],embed:0};
  }
}

export const cases = groups.flatMap(([code,category,count,solver,scope]) =>
  Array.from({length:count},(_,k)=>({
    id:'TG-'+code+'-'+String(k+1).padStart(2,'0'),classification:'SYNTHETIC',
    category,solver,scope,parameters:parameters(code,k+1)
  })));

export function execute(c) {
  const p=c.parameters;
  if (c.solver==='column') {
    const input={...trialBiotTet10Column(),...p,layers:8,mobility:1e-5,times:[0,1,7,30],timeStep:.25};
    const result=solveBiotTet10Column(input);
    const end=result.snapshots.at(-1);
    if (!(Math.abs(end.waterBalanceError)<1e-8 && Math.abs(end.supportReaction[1]-input.load)<1e-6))
      throw Error('Column equilibrium or water audit failed');
    return {input,result,summary:{settlement_m:end.settlement,balance_m3_m2:end.waterBalanceError}};
  }
  if (c.solver==='beam') {
    const nodes=Array.from({length:17},(_,i)=>i*p.spacing);
    const input={nodes,EI:p.EI,distributedLoads:nodes.slice(1).map(x=>p.embed && x>p.embed ? 0:p.lateral),
      pointLoads:[{x:0,load:p.head}],supports:nodes.map((x,node)=>({
        node,rotationFixed:false,verticalFixed:p.braces.includes(node),
        verticalSpring:x>=p.embed ? p.spacing*p.spring*(node===16||x===p.embed?.5:1) : 0
      }))};
    const result=solveBeam(input);
    return {input,result,summary:{sampledMaxDeflection_m:result.sampledMaxAbsDeflection,...result.audit}};
  }
  if (c.solver==='bishop') {
    const input={...trialProject(),...p};
    const result=searchSlope(input,32);
    if (!result.best?.ok) throw Error('Unresolved circular search');
    return {input,result,summary:{trialBishop:result.best.fs,convergedCircles:result.valid,tested:result.tested}};
  }
  if (c.solver==='flow') {
    const input={...trialFlowConfig(),...p};
    const result=runSeepage(input);
    if (result.status!=='complete') throw Error(result.reason);
    return {input,result,summary:{pressure_kPa:result.snapshots.at(-1).probePressure,balance_m3:result.cumulativeBalance}};
  }
  if(c.solver==='drain') {
    const result=drain(p);
    return {input:p,result,summary:{dissipation:result.meanDissipation,balance:result.relativeBalance}};
  }
  if(c.solver==='ring') {
    const result=ring(p);
    return {input:p,result,summary:{innerDisplacement_m:result.innerDisplacement_m,residual:result.residual}};
  }
  throw Error('Unsupported TEAMG GeoBench solver');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const save=(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n');
  const version='TEAMG GeoBench/1';
  await mkdir('reports',{recursive:true});
  await save('reports/teamg-catalog.json',{version,cases});
  if(process.argv.includes('--run')) {
    await mkdir('runs/teamg',{recursive:true});
    const results=[];
    for(const c of cases) {
      const start=performance.now();
      const row={id:c.id,classification:c.classification,solver:c.solver,calculatedAt:new Date().toISOString()};
      try {
        const raw=execute(c);
        row.elapsedMs=performance.now()-start;
        row.inputHash=sha256Text(JSON.stringify(raw.input));
        await save('runs/teamg/'+c.id+'.json',{version,...row,...raw});
        Object.assign(row,{status:'complete',...raw.summary});
      } catch(error) {
        console.error(c.id,error.message);
        Object.assign(row,{status:'failed',reason:error.message});
        process.exitCode=1;
      }
      results.push(row);
    }
    await save('reports/teamg-results.json',{version,nodeVersion:process.version,results});
  }
}
