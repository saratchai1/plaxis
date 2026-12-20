/** Thin stateless MCP interface. This module intentionally has no project, case or grading imports. */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const root=fileURLToPath(new URL('../',import.meta.url));
const venv=root+(process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
const python=process.env.GEOFLOW_PYTHON||(existsSync(venv)?venv:'python');
const solverVersion='GeoFlow 7.0.0-rc.1';
export const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function reject(code,message) { throw Object.assign(new Error(message),{code}); }
export async function execute(argv,input,signal) {
  const source=JSON.stringify(input);
  if(Buffer.byteLength(source)>2*1024*1024) reject('LIMIT','Input exceeds 2 MiB');
  const env={PATH:process.env.PATH,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',
    PYTHONNOUSERSITE:'1',PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1'};
  if(process.platform==='win32') env.SystemRoot=process.env.SystemRoot;
  return new Promise((resolve,fail)=>{
    const child=execFile(python,argv,{cwd:root,timeout:45000,maxBuffer:8*1024*1024,env,signal,killSignal:'SIGKILL'},
      (err,out,stderr)=>{
        if(err) {
          const code=signal?.aborted?'CANCELLED':err.killed?'TIMEOUT':err.code==='ENOENT'?'MISSING_PYTHON':
            err.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER'?'LIMIT':'SOLVER_REJECTED';
          return fail(Object.assign(new Error((stderr||err.message).trim().slice(-800)),{code}));
        }
        try {resolve(JSON.parse(out));}catch(e){fail(new Error('Invalid solver output'));}
      });
    child.stdin.on('error',()=>{}); // Exit status and stderr are handled above.
    child.stdin.end(source);
  });
}
export async function solve(model,signal) {
  const result=await execute(['-m','general'],model,signal);
  if(result?.converged!==true) reject('UNCONVERGED','No verified solver result');
  return result;
}

const str=z.string(), obj=z.record(str,z.unknown());
const schema=t=>z.toJSONSchema(t,{target:'draft-7'});
const si='SI';
const output=z.strictObject({ok:z.boolean(),tool:str,units:str,engine:str,solverVersion:str,timestamp:str,
  parametersHash:str,modelSha256:str.nullable(),data:obj.nullable(),error:z.strictObject({code:str,message:str}).nullable()});

/** A slot is shared across the stateless tools in one process. */
let occupied=false;
export const busy=()=>occupied;
export function define(name,description,args,run,units=si) {
  const input=z.strictObject(args);
  const spec={name,description:description+' Units: '+units+'.',inputSchema:schema(input),outputSchema:schema(output)};
  const invoke=async(params,signal,blocked=false)=>{
    let data=null,error=null;
    try {
      const args=input.parse(params);
      if(blocked||occupied) reject('BUSY','One active analysis per session');
      occupied=true;
      try { data=await run(args,signal); }
      finally { occupied=false; }
    }catch(e) {error={code:String(e.code??'INVALID_INPUT'),message:String(e.message).slice(0,1024)};}
    const model=data?.model??params.model;
    const response=output.parse({ok:!error,tool:name,units,engine:solverVersion,solverVersion,
      timestamp:new Date().toISOString(),parametersHash:hash(params),modelSha256:model?hash(model):null,data,error});
    return {isError:!!error,structuredContent:response,content:[{type:'text',text:JSON.stringify(response)}]};
  };
  return {spec,invoke};
}
export const solveModel=define('solve_model',
  'Solve a complete GeoFlow model as JSON using the general solver. Use units=SI, analysis, mode, geometry, materials, constraints, loads, observations and stages per general/contract.md. m, Pa, s, N. Returns solver output with convergence information.',
  {model:obj},({model},signal)=>solve(model,signal));
