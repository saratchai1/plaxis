import { readFile, writeFile } from 'node:fs/promises';
import { schedule } from './plastic.mjs';
import { audit } from './diagnostics.mjs';
import { buildBiotBank } from '../web/soil3d/biot-bank.mjs';
import { restoreBankSafety } from '../web/soil3d/coupled-safety.mjs';
import { atmosphericBoundary } from '../web/soil3d/biot-seepage-face.mjs';
import { coupledPlasticLaws, stepAtmosphericCoupledPlastic } from '../web/soil3d/coupled-plastic.mjs';

// Separate hypothetical refill branch after the 7-day low-water hold.
// Continue the audited coupled checkpoint with elapsed hydraulic time.
async function recover(id) {
  const r=JSON.parse(await readFile('runs/r17/plastic-'+id+'.json'));
  audit(r,schedule(id));
  const {model,state:start,source}=restoreBankSafety(r);
  const {forces,boundary}=buildBiotBank(r.inputs),laws=coupledPlasticLaws(model);
  const {initialRiver:high,finalRiver:low}=r.inputs.flow;
  const controls={...r.inputs,krylovTarget:.02,krylovLimit:64};
  const {displacement}=r.snapshots.at(-1);
  const base=start.u.map((v,i)=>v-displacement[i]);
  const record={id,source,riseDays:7,highHold:3,krylovTarget:.02,krylovLimit:64,
    started:new Date().toISOString(),status:'complete',steps:[],rows:[]};
  let state=start,active=r.checkpoint.activeFace,t=0;
  outer:for(let day=1;day<=record.riseDays+record.highHold;day++) {
    let dt=1;
    while(t<day) {
      dt=Math.min(dt,day-t);
      const next=t+dt,river=low+(high-low)*Math.min(1,next/record.riseDays);
      try {
        const result=stepAtmosphericCoupledPlastic(model,state,forces(river),atmosphericBoundary(boundary(river)),laws,
          {...controls,initialActive:active,dt});
        const {mechanicalResidual,reactionBalance,fluidRelative,storageChange,boundaryInflow,balance}=result.diagnostics;
        record.steps.push({accepted:true,next,river,dt,mechanicalResidual,reactionBalance,
          fluidRelative,storageChange,boundaryInflow,balance,faceInflow:result.audit.inward});
        state=result.state;active=result.active;t=next;
        if(day===t){
          const u=state.u.map((v,i)=>v-base[i]);
          const max_mm=1000*Math.max(...r.mesh.nodes.map((_,i)=>Math.hypot(...u.slice(3*i,3*i+3))));
          record.rows.push({day:r.lastTime+day,river,max_mm,pressure_kPa:state.p[r.probe.node],
            maxAdditionalPlastic:Math.max(...state.history.map((v,i)=>v-start.history[i]))});
        }
      } catch(e){
        record.steps.push({accepted:false,next,river,dt,reason:e.message});
        dt/=2;
        if(dt<r.inputs.minDt||record.steps.length>100){
          record.status='unresolved';process.exitCode=1;break outer;
        }
      }
    }
  }
  console.log(id,record.status,record.rows.at(-1));
  await writeFile('runs/r17/refill-'+id+'.json',JSON.stringify(record),{flag:'wx'});
}
for(const id of process.argv[2]||'ABCDEF')await recover(id);
