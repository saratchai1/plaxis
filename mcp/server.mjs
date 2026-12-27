import {v7Tools} from './v7.mjs';
import {engineeringTools} from './engineering.mjs';
import {busy as generalBusy} from './bridge.mjs';
import { registerWorkflow, workflowEngine, workflowUnits, workflowModel } from './workflow.mjs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { Worker } from 'node:worker_threads';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, appendFileSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildAdvancedMesh } from '../web/soil3d/advanced-fem.mjs';
import { buildAdvancedReport } from '../web/soil3d/advanced-report.mjs';
import {
  ADVANCED_ENGINE_VERSION, createAdvancedProject, normalizeAdvancedProject,
  advancedProjectKey, advancedResultsMatch,
} from '../web/soil3d/advanced-project.mjs';
import { key, geometry, loads, layer, levels, phase, material, permeability, density, tetra, projectSchema } from './model.mjs';

const root = process.env.GEOFLOW_MCP_HOME || fileURLToPath(new URL('../geoflow-runs/mcp/',import.meta.url));
mkdirSync(root, { recursive:true, mode:0o700 });
const path = id => join(root, id + '.json');
const digest = text => createHash('sha256').update(text).digest('hex');
const time = () => new Date().toISOString();
const units = 'm, kN, kPa, kN/m³, m/s, degrees. Y up, Z along bank. Tension positive. Engineering shear. Components xx yy zz xy yz zx.';
const model = '3D small-strain layered linear elasticity with prescribed hydrostatic heads. Separate static phases. Uncalibrated.';
const projects = new Map();
let active;
function audit(event) {
  appendFileSync(join(root,'audit.jsonl'), JSON.stringify({timestamp:time, engine:ADVANCED_ENGINE_VERSION, ...event})+'\n', {mode:0o600});
}
function fail(code, message) { throw Object.assign(new Error(message), {code}); }
function state(id) {
  return projects.get(id) ?? fail('NOT_OPEN','Open or create the project first');
}
function byId(items, id) {
  return items.find(i => i.id === id) ?? fail('NOT_FOUND','Unknown item ' + id);
}
function info({project,status}) {
  return { name:project.name, analysis:project.analysis, phases:project.phases.map(i=>i.id), status };
}
function init(id, input) {
  const project = normalizeAdvancedProject(input);
  const entry = { project, hash:digest(advancedProjectKey(project)), status:'ready' };
  projects.set(id, entry);
  return info(entry);
}
function ensureNew(id) {
  if (projects.has(id) || projects.size >= 16) fail('CONFLICT','Project already open or session limit reached');
}
function archive(id, project) {
  const temp = join(root, randomUUID()+'.tmp');
  writeFileSync(temp, JSON.stringify(project), {flag:'wx',mode:0o600});
  renameSync(temp,path(id));
}
function begin({id,timeoutSeconds=120}) {
  const entry = state(id);
  if (active || generalBusy() || workflows.busy()) fail('BUSY','One running analysis per server');
  if ([...projects.values()].filter(s=>s!==entry && s.result).length>=2)
    fail('LIMIT','Export results and restart after two distinct projects');
  const worker = new Worker(new URL('./solve.mjs',import.meta.url), {
    workerData:{project:entry.project, projectHash:entry.hash}, resourceLimits:{maxOldGenerationSizeMb:1024},
  });
  const jobId = randomUUID();
  active = worker;
  Object.assign(entry, { status:'running', jobId, result:null, failure:null, startedAt:time() });
  const finish = (status, result, failure) => {
    if (active !== worker) return;
    clearTimeout(deadline);
    active = undefined;
    Object.assign(entry,{status,result,failure,stop:undefined});
    audit({id,jobId,projectHash:entry.hash,status,failure});
  };
  entry.stop = reason => {
    worker.terminate();
    finish(reason==='cancelled' ? 'cancelled':'failed', null, reason);
  };
  const deadline = setTimeout(()=>entry.stop('timeout'),timeoutSeconds*1000);
  worker.once('message', result => finish('complete',result,null));
  worker.once('error', error => finish('failed',null,error.message));
  worker.once('exit', code => finish('failed',null,'Unexpected worker exit '+code));
  return {jobId,status:entry.status};
}
function resultOf(id) {
  const s = state(id);
  return s.result ?? fail('NO_VERIFIED_RESULT',s.failure ?? s.status);
}
function states(result) { return [result.reference,...result.cases]; }
const tools = new Map();
const str = z.string(), num = z.number(), obj = z.record(str,z.unknown());
const summary = { name:str, analysis:obj, phases:z.array(str), status:str };
const indexed = {phase:key,index:z.int().nonnegative()};
const schema = shape => z.toJSONSchema(z.strictObject(shape), {target:'draft-7'});
function tool(name, description, args, data, run, workflow=false) {
  const input = workflow?args:{id:key,...args};
  const output = {
    ok:z.boolean(), tool:str, units:str, model:str, timestamp:str, engine:str,
    projectHash:str.nullable(), jobId:str.nullable(), calculatedAt:str.nullable(),
    data:z.strictObject(data).nullable(),
    error:z.strictObject({code:str,message:str}).nullable(),
  };
  tools.set(name, {
    workflow,spec:{name,description:description+' '+(workflow?workflowUnits:units),inputSchema:schema(input),outputSchema:schema(output)},
    validate:z.strictObject(input), output:z.strictObject(output), run,
  });
}
function edit(name, description, args, update) {
  tool(name, description+' Invalidates prior results.',args,summary, a=>{
    const current = state(a.id);
    if (current.status === 'running') fail('BUSY','Cancel analysis before editing');
    const p = structuredClone(current.project);
    update(p,a);
    return init(a.id,p);
  });
}

tool('create_project','New in-memory project. Omitting project uses the illustrative S6006 trial.',{project:projectSchema.optional()},summary,({id,project})=>{
  ensureNew(id);
  if (existsSync(path(id))) fail('CONFLICT','Open existing saved project');
  return init(id,project ?? createAdvancedProject());
});
tool('open_project','Open saved project in a new session.',{},summary,({id})=>{
  ensureNew(id);
  if (!existsSync(path(id))) fail('NOT_FOUND','No saved project');
  return init(id,projectSchema.parse(JSON.parse(readFileSync(path(id),'utf8'))));
});
tool('save_project','Persist normalized inputs under this id in the private server directory.',{},summary,({id})=>{
  const entry=state(id);
  archive(id,entry.project);
  return info(entry);
});
tool('get_project_info','Inspect model and execution state.',{},summary,({id})=>info(state(id)));
tool('export_project','Export entire normalized model as JSON.',{},{project:projectSchema},({id})=>({project:state(id).project}));
tool('validate_project','Validate model, cross-references and solver ranges.',{},{valid:z.boolean()},({id})=>{
  normalizeAdvancedProject(state(id).project);
  return {valid:true};
});
edit('create_geometry','Replace bank section parameters. slopeHV is horizontal / vertical.',{geometry},(p,a)=>{p.geometry=a.geometry;});
edit('create_soil_layer','Insert a horizontal layer by bottom elevation.',{layer},(p,a)=>{
  p.layers.push(a.layer);
  p.layers.sort((a,b)=>b.bottomElevation-a.bottomElevation);
  p.basis.layering='user-specified-horizontal';
});
tool('list_material_models','Show executable material models and inventory-only fields.',{},{models:z.array(str),inactive:z.array(str)},()=>({
  models:['linear-elastic'],inactive:['kx','ky','kz','psi','K0'],
}));
edit('create_material','Add material. E,c,su in kPa. phi and psi in degrees.',{material},(p,a)=>p.materials.push(a.material));
edit('update_material','Replace all parameters of an existing material.',{material},(p,a)=>Object.assign(byId(p.materials,a.material.id),a.material));
edit('assign_material','Assign one bulk material to a layer.',{layerId:key, materialId:key},(p,a)=>{byId(p.layers,a.layerId).materialId=a.materialId;});
tool('validate_material_parameters','Validate material in current model context.',{material},{valid:z.boolean()},({id,material})=>{
  const p=structuredClone(state(id).project);
  const existing=p.materials.find(m=>m.id===material.id);
  if (existing) Object.assign(existing,material);
  else p.materials.push(material);
  normalizeAdvancedProject(p);
  return {valid:true};
});
edit('set_water_level','Prescribe internal and external static heads for one phase.',{phase:key,levels},(p,a)=>Object.assign(byId(p.phases,a.phase),a.levels));
edit('set_permeability','Inventory only. Permeability does not affect this prescribed-head solve.',{materialId:key,permeability},(p,a)=>Object.assign(byId(p.materials,a.materialId),a.permeability));
edit('apply_surface_load','Set crest surcharge and rectangular footprint, scaled by phase factors.',{loads},(p,a)=>{p.loads=a.loads;});
edit('create_phase','Append independent equilibrium. Parent defines displacement differences only.',{phase},(p,a)=>p.phases.push(a.phase));
const meshStats={elementType:str,nodes:num,elements:num,quality:obj};
function meshOf(id) {
  const e=state(id);
  return e.result?.mesh ?? buildAdvancedMesh(e.project);
}
function describeMesh(m) {
  return {elementType:m.elementType,nodes:m.nodes.length,elements:m.elements.length,quality:m.quality};
}
for (const name of ['generate_mesh','refine_mesh','inspect_mesh','validate_mesh_quality']) {
  tool(name,'Build conforming mesh and check orientation, layer conformity and volume closure. Inspect maxAspectRatio separately.',
    name==='generate_mesh'?{mesh:density,elementType:tetra}:{},meshStats,a=>{
      const entry=state(a.id);
      const p=structuredClone(entry.project);
      if (name==='generate_mesh') Object.assign(p.analysis,{mesh:a.mesh,elementType:a.elementType});
      if (name==='refine_mesh') {
        if (p.analysis.mesh==='fine') fail('LIMIT','Maximum mesh level reached');
        p.analysis.mesh=p.analysis.mesh==='coarse'?'standard':'fine';
      }
      const changed=entry.hash!==digest(advancedProjectKey(p));
      if (changed && entry.status==='running') fail('BUSY','Cancel analysis before editing');
      const mesh=buildAdvancedMesh(p), q=mesh.quality;
      if (!(q.positiveOrientation && q.minVolume>0 && q.conformingLayers && q.volumeRelativeError<1e-8))
        fail('MESH_QUALITY','Invalid orientation, layers or volume closure');
      if (changed) init(a.id,p);
      return describeMesh(mesh);
    });
}
tool('run_analysis','Start bounded worker. Poll status and check convergence before using results.',
  {timeoutSeconds:z.int().min(1).max(600).optional()},{jobId:str,status:str},begin);
tool('cancel_analysis','Terminate a running analysis.',{},{status:str},({id})=>{
  const s=state(id);
  if (!s.stop) fail('NOT_RUNNING','No active job');
  s.stop('cancelled');
  return {status:s.status};
});
tool('get_analysis_status','Return job status and any failure.',{},{status:str,failure:str.nullable(),startedAt:str.nullable()},({id})=>{
  const s=state(id);
  return {status:s.status,failure:s.failure??null,startedAt:s.startedAt??null};
});
for (const name of ['check_convergence','check_equilibrium','validate_results']) {
  tool(name,'Audit every solved phase. Equilibrium threshold 1e-6 relative imbalance.',
    {},{passed:z.boolean(),diagnostics:z.array(obj)},({id})=>{
      const r=resultOf(id);
      const diagnostics=states(r).map(s=>({phase:s.id,...s.solver}));
      const passed=diagnostics.every(d=>d.converged && d.relativeResidual<=r.project.analysis.tolerance
        && (name==='check_convergence'||d.reactionBalance<=1e-6))
        && (name!=='validate_results'||advancedResultsMatch(r.project,r));
      return {passed,diagnostics};
    });
}
for (const [name,field,location,unit] of [
  ['get_displacement','displacements','node relative to bare-bank reference, except absolute reference itself','m'],
  ['get_stress','totalStress','element average','kPa'],
  ['get_effective_stress','effectiveStress','element average','kPa'],
  ['get_strain','strain','element average','1'],
  ['get_pore_pressure','nodalPorePressure','node, prescribed hydrostatic','kPa'],
]) {
  tool(name,'Read zero-based '+location+' in '+unit+'.',indexed,
    {phase:key,index:num,location:str,unit:str,value:z.union([num,z.array(num)])},({id,phase,index})=>{
      const value=byId(states(resultOf(id)),phase)[field][index];
      if (value===undefined) fail('NOT_FOUND','Index outside mesh');
      return {phase,index,location,unit,value};
    });
}
tool('get_reaction_force','Total support reaction vector XYZ in kN.',{phase:key},{forceKN:z.array(num)},({id,phase})=>({
  forceKN:byId(states(resultOf(id)),phase).solver.supportReaction,
}));
tool('export_mesh','Paginate node coordinates or zero-based element connectivity and material IDs.',
  {table:z.enum(['nodes','elements']),offset:z.int().nonnegative(),limit:z.int().min(1).max(500)},
  {total:num,rows:z.array(obj)},({id,table,offset,limit})=>{
    const m=meshOf(id);
    return {total:m[table].length,rows:m[table].slice(offset,offset+limit).map((values,i)=>({
      index:offset+i,values,...(table==='elements'?{materialId:m.elementMaterialIds[offset+i]}:{}),
    }))};
  });
tool('export_results','Export phase summaries, diagnostics and modelling assumptions.',
  {},{phases:z.array(obj),assumptions:z.array(str),mesh:obj},({id})=>{
    const r=resultOf(id);
    return {phases:states(r).map(({id,summary,solver,warnings})=>({id,summary,solver,warnings})),
      assumptions:r.assumptions,mesh:describeMesh(r.mesh)};
  });
tool('export_calculation_report','Generate traceable HTML from verified solver output.',{},{html:str},({id})=>{
  const result=resultOf(id);
  return {html:buildAdvancedReport({project:result.project,result})};
});

tool('get_cross_section','Exact aligned nodal slice within 1e-8 m. No interpolation.',
  {phase:key,axis:z.enum(['x','y','z']),coordinate_m:num,offset:z.int().nonnegative(),limit:z.int().min(1).max(500)},
  {total:num,rows:z.array(obj)},({id,phase,axis,coordinate_m,offset,limit})=>{
    const r=resultOf(id),s=byId(states(r),phase);
    const a='xyz'.indexOf(axis);
    const rows=[];
    let total=0;
    r.mesh.nodes.forEach((xyz_m,index)=>{
      if(Math.abs(xyz_m[a]-coordinate_m)>1e-8)return;
      if(total++>=offset && rows.length<limit)
        rows.push({index,xyz_m,displacement_m:s.displacements[index],pressure_kPa:s.nodalPorePressure[index]});
    });
    if(!total)fail('NOT_FOUND','No nodes on this coordinate plane');
    return {total,rows};
  });
const workflows=registerWorkflow({tool,root,digest,fail,busy:()=>!!active||generalBusy(),audit});
for (const entry of [...engineeringTools, ...v7Tools]) {
  const existing=tools.get(entry.spec.name);
  if(!existing)tools.set(entry.spec.name,entry);
  else {
    if(entry.spec.name!=='set_permeability') throw Error('Duplicate tool '+entry.spec.name);
    // Keep the legacy inventory operation and its exact input contract. General
    // applications can instead supply a full model for a fresh hydraulic solve.
    existing.general=entry;
    existing.spec.description='With id: '+existing.spec.description+' With model: '+entry.spec.description;
    for(const key of ['inputSchema','outputSchema']){
      const old=existing.spec[key],si=entry.spec[key];
      existing.spec[key]={type:'object',oneOf:[old,si]};
      if(key==='inputSchema')existing.spec[key].properties={...old.properties,...si.properties};
      else existing.spec[key].properties={data:{type:['object','null']}};
    }
  }
}

const server=new Server({name:'geoflow',version:'7.0.0-rc.1'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,()=>({tools:Array.from(tools.values(),t=>t.spec)}));
server.setRequestHandler(CallToolRequestSchema,async({params},{signal})=>{
  const {name,arguments:args={}}=params;
  const entrypoint=tools.get(name);
  const t=entrypoint?.general&&Object.hasOwn(args,'model')?entrypoint.general:entrypoint;
  if(t?.invoke){
    const result=await t.invoke(args,signal,!!active||workflows.busy());
    const event=result.structuredContent;
    audit({tool:name,engine:event.engine,parametersHash:event.parametersHash,projectHash:event.modelSha256,error:event.error?.code});
    return result;
  }
  const id=key.safeParse(args.id).data;
  let data=null, error=null;
  try {
    if (!t) fail('UNSUPPORTED_CAPABILITY',name);
    data=t.run(t.validate.parse(args));
  } catch (e) {
    error={code:e.code??'INVALID_INPUT',message:e.message.slice(0,1024)};
  }
  const entry=projects.get(id);
  const workflowId=z.uuidv4().safeParse(data?.workflowId??args.workflowId).data;
  const response={
    ok:!error,tool:name,units,model,timestamp:time(),engine:ADVANCED_ENGINE_VERSION,
    projectHash:entry?.hash??null,jobId:entry?.jobId??null,calculatedAt:entry?.result?.calculatedAt??null,
    ...(t?.workflow?{units:workflowUnits,model:workflowModel,engine:workflowEngine,
      jobId:workflowId??null,projectHash:workflows.hash(workflowId)??null,calculatedAt:data?.calculatedAt??null}:{}),
    data,error,
  };
  if (t) t.output.parse(response);
  audit({id,tool:name,engine:response.engine,parametersHash:digest(JSON.stringify(args)),projectHash:response.projectHash,jobId:response.jobId,error:error?.code});
  return {isError:!!error,structuredContent:response,content:[{type:'text',text:JSON.stringify(response)}]};
});
function closeSession() {
  workflows.close();
  for (const s of projects.values()) s.stop?.('cancelled');
}
server.onclose=closeSession;
process.stdin.once('end',closeSession);
await server.connect(new StdioServerTransport());
