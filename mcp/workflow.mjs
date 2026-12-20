import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jobStore } from '../workflows/jobs.mjs';

export const workflowUnits='Model m N Pa s. Time history in days, settlement mm positive down, water residual m, force residual kN.';
export const workflowModel='Confined saturated Tet10/Tet4 Biot column only. Drained top, sealed sides and base, instantaneous surcharge. Human review required.';
export const workflowEngine='GeoFlow 5.0.0-rc.1';

export function registerWorkflow({tool,root,digest,fail,busy,audit}) {
  const folder=join(root,'workflows');
  const store=jobStore(folder);
  let running=null;
  const uuid=z.uuidv4();
  const input={workflowId:uuid};
  const definition={
    workflowId:uuid,status:z.string(),attempts:z.int(),maxAttempts:z.int(),
    modelSha256:z.string().nullable(),calculationSha256:z.string().nullable(),
    intent:z.record(z.string(),z.unknown()),lastEvent:z.record(z.string(),z.unknown()),
    designApproved:z.literal(false),
  };
  const summarize=j=>({
    workflowId:j.id,status:j.status,intent:j.intent,attempts:j.attempts,maxAttempts:j.maxAttempts,
    modelSha256:j.modelSha256??null,calculationSha256:j.calculationSha256??null,
    lastEvent:j.history.at(-1),designApproved:false,
  });
  const get=id=>{
    let j;
    try {j=store.state(id);}
    catch {fail('NOT_FOUND','Workflow unavailable');}
    if (j.id!==id || j.designApproved!==false ||
        (j.model && digest(JSON.stringify(j.model))!==j.modelSha256))
      fail('INTEGRITY','Invalid workflow state');
    return j;
  };
  const calculation=id=>{
    const j=get(id);
    if (j.status!=='REVIEW_REQUIRED') fail('NO_VERIFIED_RESULT',j.status);
    const file=readFileSync(join(folder,id,'calculation.json'));
    if (digest(file)!==j.calculationSha256) fail('INTEGRITY','Calculation checksum mismatch');
    const r=JSON.parse(file);
    if (r.modelSha256!==j.modelSha256 || digest(JSON.stringify(r.model))!==j.modelSha256)
      fail('INTEGRITY','Model checksum mismatch');
    return r;
  };
  const register=(name,description,out,run,args=input)=>tool(name,description,args,out,run,true);
  register('create_workflow_job','Classify English or Thai instruction and stage inputs. Only READY can run.',definition,
    ({instruction,timeoutMs,maxAttempts})=>summarize(store.create(instruction,{provider:'mcp',timeoutMs,maxAttempts})),
    {instruction:z.string().trim().min(1).max(8000),timeoutMs:z.int().min(1).max(120000).optional(),
      maxAttempts:z.int().min(1).max(3).optional()});
  register('get_workflow_status','Inspect persisted workflow, missing inputs and last transition.',definition,
    ({workflowId})=>summarize(get(workflowId)));
  register('run_workflow_job','Start or retry bounded column job. Poll get_workflow_status.',definition,
    ({workflowId})=>{
      const j=get(workflowId);
      if (busy()||running) fail('BUSY','A worker is active');
      if (!['READY','FAILED','RUNNING'].includes(j.status)) fail(j.status,'Cannot run this job');
      if (j.attempts>=j.maxAttempts) fail('EXHAUSTED','Retry budget exhausted');
      running=workflowId;
      store.resume(workflowId)
        .then(job=>audit({jobId:workflowId,status:job.status,projectHash:job.modelSha256,engine:job.solver}))
        .catch(e=>audit({jobId:workflowId,error:e.message,engine:workflowEngine}))
        .finally(()=>{running=null;});
      return summarize(get(workflowId));
    });
  register('cancel_workflow_job','Cancel a pending, running or failed job.',definition,({workflowId})=>{
    if (!['READY','RUNNING','FAILED'].includes(get(workflowId).status)) fail('NOT_RUNNING','No cancellable job');
    return summarize(store.cancel(workflowId));
  });
  const num=z.number();
  const sample=z.strictObject({day:num,settlement_mm:num,reference_mm:num,error_mm:num,waterResidual_m:num,forceResidual_kN:num});
  register('get_time_history','Read solved refined samples and independent series comparison.',
    {samples:z.array(sample),model:z.record(z.string(),z.unknown()),calculatedAt:z.string()},({workflowId})=>{
      const r=calculation(workflowId);
      return {samples:r.refined.samples,model:r.model,calculatedAt:r.timestamp};
    });
  register('check_mass_balance','Check maximum absolute integrated water residual across output samples on all grids.',
    {passed:z.boolean(),maxResidual_m:num,tolerance_m:num,calculatedAt:z.string()},({workflowId})=>{
      const r=calculation(workflowId);
      const maxResidual_m=Math.max(...[r.coarse,r.spatial,r.refined].flatMap(g=>g.samples.map(s=>Math.abs(s.waterResidual_m))));
      return {passed:maxResidual_m<=1e-8,maxResidual_m,tolerance_m:1e-8,calculatedAt:r.timestamp};
    });
  const grid=z.strictObject({layers:z.int(),maxStep_days:num,finalSettlement_mm:num});
  const compare=g=>({layers:g.config.layers,maxStep_days:g.config.timeStep,finalSettlement_mm:g.samples.at(-1).settlement_mm});
  for (const name of ['check_mesh_sensitivity','check_time_step_sensitivity']) {
    register(name,'Change one discretization parameter. Report signed change in final settlement without an acceptance threshold.',
      {initial:grid,refined:grid,change_mm:num,calculatedAt:z.string()},({workflowId})=>{
        const r=calculation(workflowId);
        const [initial,refined]=(name==='check_mesh_sensitivity'?[r.coarse,r.spatial]:[r.spatial,r.refined]).map(compare);
        return {initial,refined,change_mm:refined.finalSettlement_mm-initial.finalSettlement_mm,calculatedAt:r.timestamp};
      });
  }
  return {busy:()=>!!running,close:()=>{if(running)store.cancel(running);},hash:id=>{try{return get(uuid.parse(id)).modelSha256;}catch{return null;}}};
}
