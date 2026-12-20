import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {baseModel,problem,sizes,checkResponse} from '../web/site-model.mjs';
import {template} from '../web/site-monitor.mjs';
import {runSite} from './site-api.mjs';

test('layered example matches the public SI file and sizes the refined grid',()=>{
  assert.deepEqual(baseModel,JSON.parse(readFileSync(new URL('../examples/v7-site.json',import.meta.url))));
  assert.equal(problem(baseModel),null);
  assert.deepEqual(sizes(baseModel),{nodes:33,elements:20,refinedNodes:63,steps:20});
  const solid={...baseModel,mode:'3d',nz:2,depth:4};
  assert.equal(problem(solid),null);
  assert.equal(sizes(solid).nodes,99);
  assert.equal(problem({...solid,nx:40,nz:12}),'overflow');
});

test('site form rejects out-of-contract geometry, units, unphysical or excessive input',()=>{
  for(const change of [{width:NaN},{units:'MPa'},{nx:1.5},{stages:[]},{mode:'3d'},
    {layers:[{...baseModel.layers[0],alpha:0}]},{layers:[{...baseModel.layers[0],cells:81}]},
    {stages:[{...baseModel.stages[0],steps:501}]},{depth:5},{analysis:'site_study'}]){
    assert.ok(problem({...baseModel,...change}));
  }
  assert.equal(checkResponse(baseModel,{model:baseModel,result:{converged:true}}),false);
});

test('template records positions and elapsed time, leaving field values unpopulated',()=>{
  const meta={site:'DEMO',datum:'LOCAL-01',epoch:'2030-01-01T00:00:00Z',settlementID:'SP',pressureID:'P'};
  const result={observations:[[1,4],[1,0]],history:[{time:1.25},{time:2}]};
  const csv=template(result,meta).trim().split('\r\n');
  assert.equal(csv.length,5);
  assert.equal(csv[1],'DEMO,LOCAL-01,SP,1,4,0,settlement,2030-01-01T00:00:01.250Z,mm,,,validation,');
  assert.match(csv[4],/P,1,0,0,excess_pressure,.*02.000Z,kPa,,,validation,$/);
  for(const change of [{site:'=1+2'},{datum:'a,b'},{settlementID:'P'},{epoch:'unknown'}])
    assert.throws(()=>template(result,{...meta,...change}));
  assert.throws(()=>template({...result,history:[{time:1/3},{time:1}]},meta));
});

test('site API rejects user paths and excessive monitoring input before spawning a solver',async()=>{
  const data={site:'DEMO',datum:'LOCAL',epoch:'2030-01-01T00:00:00Z',settlementID:'SP',
    pressureID:'P',model:baseModel};
  for(const observations of [{path:'file.csv'},'ก'.repeat(100000),'\ud800'])
    await assert.rejects(runSite({...data,observations},true),/Invalid observation/);
  await assert.rejects(runSite({model:{...baseModel,file:'thing'}},false),/Invalid site/);
});
