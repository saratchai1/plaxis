import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { createAdvancedProject } from '../web/soil3d/advanced-project.mjs';

const serverPath=fileURLToPath(new URL('./server.mjs', import.meta.url));
async function connect(t,home) {
  const client=new Client({name:'regression',version:'1'});
  await client.connect(new StdioClientTransport({
    command:process.execPath,args:[serverPath],env:{GEOFLOW_MCP_HOME:home},
  }));
  t.after(()=>client.close());
  const seen=new Set();
  async function call(name,args={},expectedError) {
    seen.add(name);
    const {structuredContent:r,isError,content}=await client.callTool({name,arguments:{id:'River',...args}});
    assert.ok(r,JSON.stringify(content).slice(0,500));
    assert.equal(isError,!!expectedError,JSON.stringify(r.error));
    assert.equal(r.error?.code,expectedError);
    assert.equal(r.engine,'0.4.0');
    return r.data;
  }
  return {client,seen,call};
}
async function waitForEnd(call) {
  for (let i=0;i<300;i++) {
    const s=await call('get_analysis_status');
    if (s.status!=='running') return s;
    await sleep(100);
  }
  assert.fail('worker timeout');
}

test('stdio round trip through every advertised tool, real Tet4 and persistent inputs',async t=>{
  const home=mkdtempSync(join(tmpdir(),'geoflow-'));
  const {client,seen,call}=await connect(t,home);
  const {tools}=await client.listTools();
  for(const spec of tools) {
    assert.ok((spec.inputSchema.properties.id||spec.inputSchema.properties.workflowId||spec.inputSchema.properties.instruction||spec.outputSchema.properties.solverVersion) && spec.outputSchema.properties.data);
    const result=await client.callTool({name:spec.name,arguments:{invalidUnits:'ft'}});
    assert.equal(result.isError,true,spec.name);
    assert.equal(result.structuredContent?.error?.code,'INVALID_INPUT',spec.name);
  }
  await call('create_project',{id:'../../outside'},'INVALID_INPUT');
  await call('create_project');
  await call('create_project',{},'CONFLICT');
  const {project:p}=await call('export_project');
  await call('create_geometry',{geometry:p.geometry});
  await call('create_soil_layer',{layer:{id:'added',name:'Test',materialId:'cl-hard',bottomElevation:100}});
  assert.ok((await call('list_material_models')).models.includes('linear-elastic'));
  const {sourceValues,provenance,...material}=p.materials[0];
  material.id='added';
  await call('validate_material_parameters',{material});
  await call('create_material',{material});
  await call('update_material',{material:{...material,E:45000}});
  await call('assign_material',{layerId:'added',materialId:'added'});
  await call('set_permeability',{materialId:'added',permeability:{kx:1e-6,ky:1e-6,kz:1e-6}});
  await call('create_phase',{phase:{...p.phases.at(-1),id:'extra'}});
  await call('set_water_level',{phase:'extra',levels:{riverLevel:90,groundwaterLevel:93}});
  await call('apply_surface_load',{loads:{...p.loads,surcharge:'12 MPa'}},'INVALID_INPUT');
  await call('apply_surface_load',{loads:{...p.loads,surcharge:12}});
  await call('generate_mesh',{mesh:'coarse',elementType:'tet4'});
  const coarse=await call('inspect_mesh');
  assert.ok((await call('refine_mesh')).nodes>coarse.nodes);
  await call('generate_mesh',{mesh:'coarse',elementType:'tet4'});
  assert.ok((await call('validate_mesh_quality')).quality.positiveOrientation);
  assert.equal((await call('export_mesh',{table:'elements',offset:0,limit:2})).rows.length,2);
  await call('get_project_info');
  await call('save_project');
  await call('validate_project');
  await call('run_analysis');
  await call('run_analysis',{},'BUSY');
  await call('cancel_analysis');
  assert.equal((await call('get_analysis_status')).status,'cancelled');
  await call('export_results',{},'NO_VERIFIED_RESULT');
  await call('run_analysis');
  const s=await waitForEnd(call);
  assert.equal(s.status,'complete',s.failure);
  for(const name of ['check_convergence','check_equilibrium','validate_results']) assert.ok((await call(name)).passed);
  const query={phase:'extra',index:1};
  const slice=await call('get_cross_section',{phase:'extra',axis:'y',coordinate_m:78,offset:0,limit:5});
  assert.ok(slice.total>=5);
  assert.ok(slice.rows.every(r=>r.xyz_m[1]===78 && Number.isFinite(r.pressure_kPa)));
  for(const name of ['get_displacement','get_stress','get_strain','get_effective_stress','get_pore_pressure']) {
    const {value}=await call(name,query);
    assert.ok([value].flat().every(Number.isFinite));
  }
  assert.equal((await call('get_reaction_force',{phase:'extra'})).forceKN.length,3);
  assert.match((await call('export_calculation_report')).html,/<!doctype html>/i);
  assert.ok((await call('export_results')).phases.at(-1).summary.maxDisplacementMm>0);
  await call('apply_surface_load',{loads:p.loads});
  await call('export_results',{},'NO_VERIFIED_RESULT');
  const reopened=await connect(t,home);
  assert.equal((await reopened.call('open_project')).name,p.name);
  assert.equal((await reopened.call('export_project')).project.loads.surcharge,12);
  assert.deepEqual(tools.filter(t=>t.inputSchema.properties.id).map(t=>t.name).filter(n=>!seen.has(n)&&!reopened.seen.has(n)),[]);
  const events=readFileSync(join(home,'audit.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.ok(events.some(e=>e.status==='complete'&&e.projectHash&&e.jobId));
  assert.ok(events.some(e=>e.error==='INVALID_INPUT'));
});
test('reject unknown dimensions, unsupported material substitutions, and unconverged results',async t=>{
  const {call}=await connect(t,mkdtempSync(join(tmpdir(),'geoflow-')));
  const project=createAdvancedProject();
  await call('create_project',{project:{...project,units:'ft'}},'INVALID_INPUT');
  await call('create_project',{project:{...project,materials:[{...project.materials[0],constitutiveModel:'CamClay'}]}},'INVALID_INPUT');
  project.analysis={...project.analysis,mesh:'coarse',maxIterations:1};
  project.phases=project.phases.slice(0,1);
  await call('create_project',{project});
  await call('run_analysis');
  const s=await waitForEnd(call);
  assert.equal(s.status,'failed');
  assert.ok(s.failure);
  await call('export_results',{},'NO_VERIFIED_RESULT');
});
test('workflow intake, cancellation, Biot history, separate refinements, integrity and persistence',async t=>{
  const home=mkdtempSync(join(tmpdir(),'geoflow-'));
  const {client}=await connect(t,home);
  const seen=new Set();
  async function invoke(name,args,code,c=client) {
    const result=await c.callTool({name,arguments:args});
    const r=result.structuredContent;
    assert.ok(r,result.content[0].text.slice(0,200));
    assert.equal(r.error?.code,code);
    assert.equal(r.engine,'GeoFlow 5.0.0-rc.1');
    assert.equal(result.isError,!!code);
    if (!code) seen.add(name);
    if (args.workflowId && !code) assert.equal(r.jobId,args.workflowId);
    return r.data;
  }
  const instruction='วิเคราะห์การทรุดตัว H=5 m E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d';
  const incomplete=await invoke('create_workflow_job',{instruction:'consolidation'});
  assert.equal(incomplete.status,'NEEDS_INPUT');
  await invoke('get_workflow_status',{id:'River'},'INVALID_INPUT');
  await invoke('run_workflow_job',{workflowId:incomplete.workflowId},'NEEDS_INPUT');
  const {workflowId}=await invoke('create_workflow_job',{instruction});
  const key={workflowId};
  await invoke('get_time_history',key,'NO_VERIFIED_RESULT');
  assert.equal((await invoke('run_workflow_job',key)).status,'RUNNING');
  let job;
  for(let i=0;i<400;i++){
    job=await invoke('get_workflow_status',key);
    if(job.status!=='RUNNING')break;
    await sleep(100);
  }
  assert.equal(job.status,'REVIEW_REQUIRED',JSON.stringify(job.lastEvent));
  assert.equal(job.designApproved,false);
  const history=await invoke('get_time_history',key);
  assert.equal(history.samples.length,11);
  assert.equal(history.samples.at(-1).day,30);
  assert.ok((await invoke('check_mass_balance',key)).passed);
  const m=await invoke('check_mesh_sensitivity',key);
  const d=await invoke('check_time_step_sensitivity',key);
  assert.equal(m.initial.maxStep_days,m.refined.maxStep_days);
  assert.equal(d.initial.layers,d.refined.layers);
  assert.ok(m.initial.layers<m.refined.layers && d.initial.maxStep_days>d.refined.maxStep_days);
  assert.equal(d.refined.finalSettlement_mm,history.samples.at(-1).settlement_mm);
  const other=await connect(t,home);
  assert.deepEqual(await invoke('get_time_history',key,undefined,other.client),history);
  writeFileSync(join(home,'workflows',workflowId,'calculation.json'),'{}');
  await invoke('get_time_history',key,'INTEGRITY');
  const cancel=await invoke('create_workflow_job',{instruction});
  const target={workflowId:cancel.workflowId};
  await invoke('run_workflow_job',target);
  assert.equal((await invoke('cancel_workflow_job',target)).status,'CANCELLED');
  const {tools}=await client.listTools();
  assert.deepEqual(tools.filter(t=>(t.inputSchema.properties.instruction||t.inputSchema.properties.workflowId)&&!seen.has(t.name)).map(t=>t.name),[]);
});
