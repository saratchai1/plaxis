import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProblem} from './planner.mjs';

test('controlled Thai and English workflows generate equal SI problems',()=>{
  const a=parseProblem('Analyze elastic W=6m H=3m E=10MPa nu=0.31 q=100 kPa');
  const b=parseProblem('วิเคราะห์ยืดหยุ่น กว้าง=6 เมตร หนา=3000 mm E=10000 kPa nu=.31 q=.1 MPa');
  assert.equal(a.status,'READY');
  assert.deepEqual(a.model,b.model);
  assert.equal(b.model.loads[0].traction[1],-100000);
  const flow=parseProblem('น้ำซึม กว้าง 4 เมตร หนา 2 เมตร k=0.864 m/d ซ้าย=0 เมตร ขวา=5 เมตร');
  assert.equal(flow.model.materials[0].k,.864/86400);
  assert.equal(flow.model.constraints[1].value,49050);
});
test('unsupported, missing, duplicate and contradictory input never runs',()=>{
  const input='elastic W=6m H=3m E=10MPa nu=.3 q=100kPa';
  for(const text of ['unknown','elastic','elastic Q=12','seepage left=1ft',
    input+' extra',input+' k=5m/d',input+' E=9Pa',input.replace('3m','3ft'),input.replace('.3','.5')]){
    assert.equal(parseProblem(text).model,null,text);
  }
  assert.ok(parseProblem('consolidation').missing.includes('k'));
});
test('layer alignment is corrected without altering depths or load sequence',()=>{
  const material={k:1e-8,E:15e6,nu:.3,storage:1e-8,alpha:1};
  const layers=[{baseDepth_m:1,material},{baseDepth_m:3,material:{...material,E:7e6}}];
  const stages=[{duration_s:3600,surcharge_Pa:3e4},{duration_s:7200,surcharge_Pa:1e4}];
  const text='consolidation H=3m W=6m';
  const plan=parseProblem(text,{layers,stages});
  assert.deepEqual(plan.model.geometry.cells,[8,9]);
  assert.match(plan.assumptions[0],/Raised y rows/);
  assert.deepEqual(plan.model.geometry.layerIds,[1,1,1,1,1,1,0,0,0]);
  assert.equal(plan.model.stages[1].loads[0].traction[1],-1e4);
  assert.equal(parseProblem(text+' q=1kPa',{layers,stages}).model,null);
  assert.equal(parseProblem(text,{layers:[layers[0]],stages}).model,null);
  assert.equal(parseProblem(text,{layers:[{baseDepth_m:3,material:{E:12}}],stages}).model,null);
});
test('space-separated labels preserve dimensionless properties without swallowing the next field',()=>{
  const plan=parseProblem('วิเคราะห์อัดตัวคายน้ำ กว้าง 4 เมตร หนา 10 เมตร E 10 MPa nu .3 q 50 kPa k 1e-8 m/s alpha .9 storage 2e-8 1/Pa ภายใน 30 วัน');
  assert.equal(plan.status,'READY',JSON.stringify(plan.errors));
  assert.equal(plan.model.materials[0].alpha,.9);
  assert.equal(plan.model.loads[0].traction[1],-50000);
  assert.equal(plan.model.stages[0].duration,2592000);
  assert.equal(parseProblem('elastic W=6m H=3m E=10MPa nu=.3 Pa q=100 kPa').model,null);
});
test('invalid heads cannot silently round to zero or serialize to null pressure',()=>{
  for(const head of ['1e-500','1e308','-1e308']){
    assert.equal(parseProblem('seepage W=6m H=3m k=1e-8m/s left='+head+'m right=0m').model,null);
  }
  assert.equal(parseProblem('elastic W=6m H=3m q=100kPa',{layers:[null]}).model,null);
});
