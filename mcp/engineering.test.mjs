import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {templates} from '../teamg/templates.mjs';
import {trialProject} from '../web/soil3d/stability-kernel.mjs';
import {execute} from './bridge.mjs';
import {parseProblem} from '../workflows/planner.mjs';

const model=JSON.parse(readFileSync(new URL('../general/column.json',import.meta.url)));
const flow=parseProblem('seepage W=4m H=2m k=1e-5m/s left=6m right=1m',{nx:4,ny:2}).model;
async function connect(t,file='server') {
  const client=new Client({name:'integration',version:'6'});
  const home=mkdtempSync(join(tmpdir(),'geoflow-si-'));
  await client.connect(new StdioClientTransport({
    command:process.execPath,args:[fileURLToPath(new URL('./'+file+'.mjs',import.meta.url))],
    env:{GEOFLOW_MCP_HOME:home,...(process.env.GEOFLOW_PYTHON?{GEOFLOW_PYTHON:process.env.GEOFLOW_PYTHON}:{})},
  }));
  t.after(()=>client.close());
  const {tools}=await client.listTools(),seen=new Set();
  const call=async(name,args,expected)=>{
    const response=await client.callTool({name,arguments:args});
    const r=response.structuredContent;
    assert.ok(r,name+' '+response.content[0].text.slice(0,400));
    assert.equal(response.isError,!!expected,name+' '+JSON.stringify(r.error));
    assert.equal(r.error?.code,expected,name);
    assert.match(r.parametersHash,/^[a-f0-9]{64}$/);
    if(!expected) {
      assert.ok(r.engine&&r.timestamp&&r.units);
      if(r.data.result)assert.equal(r.data.result.converged,true,name);
      seen.add(name);
    }
    return r.data;
  };
  return {call,tools,seen,home};
}
test('isolated MCP exposes one solver without project or workflow tools',async t=>{
  const {tools,call}=await connect(t,'isolated');
  assert.deepEqual(tools.map(t=>t.name),['solve_model']);
  const result=await call('solve_model',{model});
  assert.ok(Math.abs(result.states[0].observations[0].stress[1]+50000)<1e-6);
  await call('solve_model',{model:{...model,units:'kPa'}},'SOLVER_REJECTED');
  await call('solve_model',{model,id:'ignored'},'INVALID_INPUT');
});
test('stdio engineering tools produce solved calculations and reject invalid inputs',async t=>{
  const {tools,call,seen,home}=await connect(t);
  assert.equal(tools.length,80);
  const {states}=await call('solve_model',{model});
  assert.ok(Math.abs(states.at(-1).observations[0].u[1]+.003714285714285714)<1e-12);
  const basic={...model,observations:[]};
  const terrain=await call('create_surface',{model:basic,top_m:Array.from({length:9},(_,i)=>2+i/10)});
  assert.equal(terrain.result.mesh.nodes.at(-1)[1],2.8);
  const layer=await call('create_borehole',{model:{...model,materials:[...model.materials,{E:5e6,nu:.25}]},boreholeId:'BH1',
    layers:[{baseDepth_m:.5,material:1},{baseDepth_m:2,material:0}]});
  assert.equal(layer.result.mesh.materialIds.filter(v=>v===1).length,8);
  assert.ok(layer.result.states[0].observations[0].u[1]<states[0].observations[0].u[1]);
  const bulk=await call('create_volume',{model:{...basic,mode:'3d',constraints:[...model.constraints,{face:'front',axis:'z'}],
    loads:[{face:'top',traction:[0,-10000,0]}]},size_m:[2,3,2],cells:[2,2,2]});
  assert.equal(bulk.result.mesh.type,'H8');
  const emb=await call('create_embankment',{model:basic,baseLeft_m:0,crestLeft_m:1,crestRight_m:2,baseRight_m:4,height_m:1});
  assert.ok(Math.abs(emb.result.states[0].volume-10.5)<1e-8);
  const earth={...basic,loads:[{gravity:[0,-9.81]}],materials:[{E:2e7,nu:.3,rho:1800}]};
  const cut=await call('create_excavation',{model:earth,stage:0,left_m:1,right_m:2,depth_m:1});
  assert.equal(cut.details.removed.length,4);
  const tunnel=await call('create_tunnel',{model:earth,stage:0,centre_m:[2,1],radius_m:.5});
  assert.equal(tunnel.details.removed.length,4);
  const off=await call('deactivate_element',{model:earth,stage:0,elements:[11]});
  const on=await call('activate_element',{model:off.model,stage:0,elements:[11]});
  assert.ok(on.result.states[0].volume>off.result.states[0].volume);
  const softer=await call('change_material',{model,materialIndex:0,material:{E:1e7,nu:.3}});
  assert.ok(Math.abs(softer.result.states[0].observations[0].u[1]-2*states[0].observations[0].u[1])<1e-10);
  for(const [name,params] of [
    ['set_displacement_boundary',{face:'right',axis:'x',value_m:.001}],
    ['set_stress_boundary',{face:'top',traction_Pa:[0,-10000]}],
    ['apply_point_load',{node:40,force_N:[0,-500]}],
    ['apply_line_load',{face:'top',force_N_m:[0,-250]}],
    ['apply_gravity',{acceleration_m_s2:[0,-9.81]}],
  ]) {
    const {result}=await call(name,{model:{...model,materials:earth.materials},...params});
    assert.notEqual(result.states[0].observations[0].u[1],states[0].observations[0].u[1],name);
  }
  const timed={...flow,materials:[{k:1e-5,storage:1e-6}],stages:[{duration:50},{duration:50}]};
  const history=await call('set_water_level_history',{model:timed,face:'right',heads_m:[3,2]});
  assert.deepEqual(history.result.states.map(s=>s.pressure.at(-1)),[29430,19620]);
  const duration=await call('set_phase_duration',{model:timed,stage:0,duration_s:30,steps:3});
  assert.deepEqual(duration.result.states.map(s=>s.time),[10,20,30,80]);
  const q=await call('set_flow_boundary',{model:flow,face:'top',fluxIn_m_s:1e-6});
  assert.ok(q.result.states[0].flux.some(v=>Math.abs(v[1])>1e-8));
  const drain=parseProblem('consolidation W=5m H=2m E=10MPa nu=.3 q=40kPa k=1e-8m/s alpha=1 storage=1e-8 1/Pa duration=1d').model;
  const drained=await call('set_drainage_condition',{model:drain,face:'bottom'});
  assert.equal(drained.result.states.at(-1).pressure[0],0);
  const head=await call('set_phreatic_surface',{model:flow,face:'left',head_m:7});
  assert.equal(head.result.states[0].pressure[0],68670);
  const flux=await call('get_groundwater_flow',{model:flow,element:1});
  assert.ok(Math.abs(flux.samples[0].velocity_m_s[0]-1.25e-5)<1e-14);
  const perm=await call('set_permeability',{model:flow,materialIndex:0,conductivity_m_s:[2e-5,1e-5]});
  assert.ok(Math.abs(perm.result.states[0].flux[1][0]-2.5e-5)<1e-14);
  await call('set_permeability',{model,materialIndex:0,conductivity_m_s:1e-6},'INVALID_INPUT');
  const boundary=await call('check_boundary_sensitivity',{model:flow,constraints:[flow.constraints[0],{face:'right',axis:'p',value:0}]});
  assert.ok(Math.abs(boundary.changes[0].deltaPressure_Pa+4905)<1e-8);
  const section=trialProject();
  section.layers=section.layers.map(({name,...l})=>l);
  const safety=await call('get_factor_of_safety',{section,x1:0,x2:36,sag:2,slices:40});
  assert.ok(safety.fs>0&&safety.momentResidual<1e-8);
  const vtk=await call('export_visualization',{model});
  assert.match(vtk.vtk,/VECTORS displacement_m double/);
  for(const kind of ['plate','beam','anchor','pile','interface','geogrid']) {
    const bending=['beam','plate'].includes(kind), tension=['anchor','geogrid'].includes(kind);
    const input={units:'SI',analysis:'member',length:10,segments:10,E:30e9,A:.5,soil:1e7,tip:1e8,
      stages:[{force:tension?-1e4:1e4}],...(bending?{I:.01}:{})};
    const {result}=await call('create_'+kind,{model:input});
    assert.ok(Math.abs(result.history[0].imbalance)<1e-3);
    assert.equal(result.kind,kind);
  }
  const initial=await call('initialize_stress',{model:{units:'SI',analysis:'material_point',kind:'mohr_coulomb',E:1e7,nu:.3,phi:30,psi:0,cohesion:1e4},
    effectiveVertical_Pa:50000,ocr:1.2});
  assert.ok(initial.result.history[0].effective.includes(50000));
  const answer=await call('analyze_problem',{problem:'วิเคราะห์ยืดหยุ่น กว้าง 4 เมตร หนา 2 เมตร E=20 MPa nu=.3 q=50 kPa'});
  assert.equal(answer.status,'REVIEW_REQUIRED');
  assert.ok(Math.abs(answer.report.sensitivity.change)<1e-10);
  assert.equal((await call('analyze_problem',{problem:'seepage'})).status,'NEEDS_INPUT');
  const layerMaterial={k:1e-8,E:15e6,nu:.3,storage:1e-8,alpha:1};
  const staged=await call('analyze_problem',{problem:'อัดตัวคายน้ำ หนา 3 เมตร กว้าง 6 เมตร',steps:2,
    layers:[{baseDepth_m:1,material:layerMaterial},{baseDepth_m:3,material:{...layerMaterial,E:7e6}}],
    stages:[{duration_s:3600,surcharge_Pa:3e4},{duration_s:7200,surcharge_Pa:1e4}]});
  assert.equal(staged.report.fine.states.at(-1).time_s,10800);
  assert.equal(staged.report.fine.input.geometry.layerIds.length,18);
  const csv=templates.groundwater+'\nC,A,UTM,MSL,BH1,2026-01-01T00:00:00Z,10';
  assert.equal((await call('import_records',{kind:'groundwater',csv})).records[0].head_m,10);
  await call('import_records',{kind:'inclinometer',csv},'INVALID_INPUT');
  await call('activate_element',{model,stage:0,elements:[0]},'INVALID_INPUT');
  await call('create_anchor',{model},'INVALID_INPUT');
  await call('set_flow_boundary',{model:flow,face:'left',fluxIn_m_s:1e-6},'INVALID_INPUT');
  const example=name=>readFileSync(new URL('../examples/v7-'+name,import.meta.url),'utf8');
  await call('run_site_study',{model:JSON.parse(example('site.json'))});
  await call('compare_monitoring',{observations:example('monitoring-observations.csv'),predictions:example('monitoring-predictions.csv')});
  assert.deepEqual(tools.filter(t=>t.outputSchema.properties.solverVersion&&!seen.has(t.name)).map(t=>t.name),[]);
  const events=readFileSync(join(home,'audit.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(events.some(e=>e.tool==='solve_model'&&e.projectHash&&e.parametersHash));
});
test('Excel workbook import rejects formula cells and preserves units and UTC',async t=>{
  const {call}=await connect(t);
  const create=async (cell,link=false)=>execute(['-c',[
    'import sys,io,json,base64,openpyxl',
    'wb=openpyxl.Workbook(); s=wb.active; s.title="Log"',
    'for r in json.load(sys.stdin): s.append(r)',
    link?'s["A2"].hyperlink="https://example.invalid/unused"':'',
    'b=io.BytesIO(); wb.save(b);print(json.dumps(base64.b64encode(b.getvalue()).decode()))',
  ].join('\n')],[templates.settlement.split(','),['C','A','UTM','MSL','P1','2026-01-01T00:00:00Z',cell]]);
  const args={kind:'settlement',sheet:'Log'};
  const data=await call('import_records',{...args,xlsx:await create(1.5)});
  assert.equal(data.records[0].settlement_down_mm,1.5);
  await call('import_records',{...args,xlsx:await create('=1+1')},'SOLVER_REJECTED');
  await call('import_records',{...args,xlsx:await create(1.5,true)},'SOLVER_REJECTED');
});
test('TEAMG CSV imports preserve units, source labels and unverified classification',async t=>{
  const {call}=await connect(t);
  const rows={
    borelogs:'BH1,1,2,94,0,3,ดินเหนียว',
    spt:'BH1,3,12,300,60',
    cptu:'CPT1,5,1000,25,31',
    laboratory:'S1,2,Triaxial,su,15,kPa',
    soils:'Clay,15000,0.3,3,25,16,1e-8,1e-8,1e-8',
    inclinometer:'I1,2025-03-12T00:00:00Z,1,2,3',
    settlement:'S1,2025-03-12T00:00:00Z,12',
    piezometer:'P1,2025-03-12T00:00:00Z,85,20',
    groundwater:'G1,2025-03-12T00:00:00Z,91',
    construction:'Phase1,2025-03-12T00:00:00Z,2025-03-13T00:00:00Z,loading,25,kPa',
  };
  for(const [kind,row] of Object.entries(rows)){
    const csv='\uFEFF'+templates[kind]+'\r\nTrial,Synthetic,Local,MSL,'+row;
    const data=await call('import_records',{kind,csv});
    assert.equal(data.classification,'USER_SUPPLIED_UNVERIFIED');
    assert.equal(data.header,templates[kind]);
    assert.equal(data.records[0].source_id,'Synthetic');
    await call('import_records',{kind,csv:csv.replace('Local','')},'INVALID_INPUT');
  }
  await call('import_records',{kind:'settlement',csv:'',xlsx:'a',sheet:'Log'},'INVALID_INPUT');
});
