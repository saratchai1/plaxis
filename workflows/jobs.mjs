import {Worker} from 'node:worker_threads';
import {randomUUID,createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseIntent} from '../web/intent.mjs';
import {columnModel} from '../web/model.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
function save(file,data){
  const tmp=file+'.'+randomUUID();
  writeFileSync(tmp,JSON.stringify(data,null,2),{mode:0o600});
  renameSync(tmp,file);
}
const active=new Set();
export function jobStore(root='runs/jobs'){
  function path(id){
    if(!/^[a-zA-Z0-9-]{1,64}$/.test(id))throw Error('Invalid id');
    return join(root,id);
  }
  const state=id=>JSON.parse(readFileSync(join(path(id),'state.json'),'utf8'));
  const event=(job,status,detail={})=>{
    job.status=status;
    job.history.push({time:new Date().toISOString(),status,...detail});
    save(join(path(job.id),'state.json'),job);
    return job;
  };
  function create(text,{provider='local',timeoutMs=30000,maxAttempts=2}={}){
    if(!['local','codex','mcp'].includes(provider)||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000||
      !Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>3)throw Error('Invalid provider or resource budget');
    const intent=parseIntent(text);
    const job={schema:'geoflow.job/1',id:randomUUID(),text,provider,intent,timeoutMs,maxAttempts,
      solver:'GeoFlow 5.0.0-rc.1',attempts:0,history:[],designApproved:false};
    if(intent.analysis==='consolidation'&&!intent.errors.length&&!intent.missing.length){
      job.model=columnModel(intent.parameters);
      job.modelSha256=sha(JSON.stringify(job.model));
    }
    mkdirSync(path(job.id),{recursive:true,mode:0o700});
    return event(job,job.model?'READY':intent.missing.length||intent.errors.length?'NEEDS_INPUT':'UNSUPPORTED_CAPABILITY');
  }
  function cancel(id){
    const job=state(id);
    if(['RUNNING','READY','FAILED'].includes(job.status)){
      writeFileSync(join(path(id),'cancel'),'');
      return event(job,'CANCELLED');
    }
    return job;
  }
  async function resume(id){
    const job=state(id),dir=path(id),key=resolve(dir);
    const cancelled=()=>existsSync(join(dir,'cancel'));
    if(!['READY','FAILED','RUNNING'].includes(job.status)||cancelled())return job;
    if(active.has(key))throw Error('Job busy');
    if(job.attempts>=job.maxAttempts)return event(job,'EXHAUSTED');
    if(job.id!==id||sha(JSON.stringify(job.model))!==job.modelSha256)throw Error('Model integrity mismatch');
    active.add(key);
    let timer,poll,worker;
    try {
      event(job,'RUNNING',{attempt:++job.attempts,pid:process.pid});
      worker=new Worker(new URL('./column.mjs',import.meta.url),{workerData:job,resourceLimits:{maxOldGenerationSizeMb:192}});
      const result=await new Promise((accept,reject)=>{
        worker.once('message',accept);
        worker.once('error',reject);
        worker.once('exit',()=>reject(Error('Worker exited without verified result')));
        timer=setTimeout(()=>reject(Error('Time budget exceeded')),job.timeoutMs);
        poll=setInterval(()=>{if(cancelled())reject(Error('Cancelled'));},50);
      });
      if(cancelled())return event(job,'CANCELLED');
      const output=join(dir,'calculation.json');
      save(output,{solver:job.solver,model:job.model,modelSha256:job.modelSha256,...result});
      job.calculationSha256=sha(readFileSync(output));
      job.verification=result.verification;
      return event(job,'REVIEW_REQUIRED',{output:'calculation.json'});
    }catch(e){
      return event(job,cancelled()?'CANCELLED':'FAILED',{reason:e.message});
    }finally{
      clearInterval(poll);clearTimeout(timer);await worker?.terminate();active.delete(key);
    }
  }
  return {create,state,resume,cancel};
}
// Adapters accept caller-provided text. No inference API or command evaluation.
export async function intake(store,provider,payload){
  const text=provider==='codex'?payload.prompt:provider==='mcp'?payload.arguments.instruction:payload;
  const job=store.create(text,{provider});
  return store.resume(job.id);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [cmd,...args]=process.argv.slice(2), store=jobStore();
  if(!['run','state','cancel','resume'].includes(cmd))throw Error('Expected run TEXT, state ID, cancel ID or resume ID');
  console.log(JSON.stringify(cmd==='run'?await intake(store,'local',args.join(' ')):await store[cmd](args[0]),null,2));
}
