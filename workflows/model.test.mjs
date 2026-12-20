import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIntent} from '../web/intent.mjs';
import {columnModel,dispatch} from '../web/model.mjs';
const example='consolidation H=5000 mm E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d';
test('SI conversion, omissions and dimensional checks',()=>{
  const p=parseIntent(example);
  assert.deepEqual(p.parameters,{thickness_m:5,E_Pa:1e7,nu:.3,k_m_s:1e-8,surcharge_Pa:50000,duration_s:2592000});
  assert.equal(parseIntent(example.replace('10 MPa','10 m')).errors.length,1);
  assert.ok(parseIntent('settlement of clay').missing.includes('k_m_s'));
  assert.equal(parseIntent(example+' q=30 kPa').errors.length,1);
  assert.equal(parseIntent('วิเคราะห์เสถียรภาพตลิ่งกรณีลดระดับน้ำ 11.7 เมตร ภายใน 30 วัน').parameters.drop_m,11.7);
});
test('solver interface rejects unsupported profiles, units and boundary changes',()=>{
  const model=columnModel(parseIntent(example).parameters);
  assert.throws(()=>dispatch(model,new Map()),/UNSUPPORTED/);
  for(const changed of [{units:'ft'},{boundaries:{}},{profile:'other'}])
    assert.throws(()=>dispatch({...model,...changed},new Map()),/mismatch/);
  assert.equal(dispatch(model,new Map([[model.profile,m=>m.geometry.size_m[1]]])),5);
});
test('contradictory assumptions or unparsed numerical input block execution',()=>{
  for(const extra of ['q=not-a-pressure','alpha=0.2','two layers 5 m','unsaturated clay','double drainage'])
    assert.ok(parseIntent(example+' '+extra).errors.length>0,extra);
});
