import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { flowMesh } from '../web/soil3d/seepage-fem.mjs';
import { sha256Text } from '../web/soil3d/advanced-project.mjs';
import { scenarios } from '../teamg/drawdown.mjs';
import { audit } from './diagnostics.mjs';
import { schedule } from './plastic.mjs';
import { trial, variants } from './sensitivity.mjs';
import { plasticTrial } from './refine.mjs';

const report=async key=>JSON.parse(await readFile(new URL('../reports/s6006-'+key+'.json',import.meta.url)));

test('Refinement inserts toe and slope breaks while preserving the material volume by ID',()=>{
  const sizes=[];
  let reference;
  for(const level of [0,1,2]){
    const {mesh}=flowMesh(trial({level}).flow);
    sizes.push(mesh.elements.length);
    const vols={};
    for(const layer of mesh.layerStats)vols[layer.materialId]=(vols[layer.materialId]||0)+layer.volume;
    reference??=vols;
    assert.equal(Object.keys(vols).length,4);
    for(const [id,v] of Object.entries(vols))assert.ok(Math.abs(v-reference[id])<1e-7);
    if(level>0)assert.ok(mesh.nodes.some(([x,y])=>x===3.75&&y===89.5));
  }
  assert.deepEqual(sizes,[354,462,576]);
});

test('Multipliers and anisotropy preserve all mechanical parameters and trial units',()=>{
  const base=trial().flow;
  for(const k of [.01,.1,1,10,100]){
    const s=trial({k,ratio:10}).flow;
    assert.deepEqual(s.mechanical,base.mechanical);
    for(const [i,h] of s.hydraulics.entries()){
      assert.equal(h.kx,base.hydraulics[i].kx*k);
      assert.equal(h.ky,h.kx/10);
      assert.equal(h.Ss,base.hydraulics[i].Ss);
    }
  }
  assert.equal(plasticTrial('dt4').drawdownDt,1/16);
  assert.throws(()=>plasticTrial('unsupported'));
  assert.ok(Object.keys(variants).length>=13);
});

test('Every daily frame traces to a common schedule and bounded residuals',async()=>{
  const {cases,columns,designApproval}=await report('history');
  assert.equal(designApproval,false);
  assert.deepEqual(cases.map(c=>c.id),Object.keys(scenarios));
  for(const c of cases){
    const input=schedule(c.id);
    assert.equal(c.checks.inputHash,sha256Text(JSON.stringify(input)));
    assert.equal(c.frames.length,input.outputDays.length);
    assert.equal(c.days,scenarios[c.id]);
    for(const [i,f] of c.frames.entries()) {
      assert.equal(f[0],i);
      assert.equal(f.length,columns.length);
      assert.equal(f.at(-1).length,2*c.section.length);
      assert.ok(Math.abs(f[1]-(99.1-11.7*Math.min(1,i/c.days)))<1e-5);
      assert.ok(Math.abs(f[6]-(f[5]-9.81*(f[1]-86)))<.0001);
      assert.ok(f[2]>=Math.max(f[3],f[4]));
    }
    assert.ok(c.checks.maxClosure_m3<1e-6 && c.checks.forceResidual<1e-6 &&
      c.checks.reactionError<1e-6 && c.checks.fluidResidual<1e-7);
    const s=c.elasticSplit;
    assert.ok(Math.abs(s.total_mm-s.internalProjection_mm-s.externalProjection_mm)<1e-5);
    assert.ok(s.maxMismatch_m<1e-8);
  }
});

test('Audit rejects changed inputs, incomplete cases and absent accepted states',()=>{
  const inputs=schedule('A'),inputHash=sha256Text(JSON.stringify(inputs));
  const r={inputs,inputHash,status:'unresolved',steps:[],snapshots:[]};
  assert.throws(()=>audit(r,schedule('F')),/mismatch/);
  assert.throws(()=>audit(r,inputs),/incomplete/);
  assert.throws(()=>audit({...r,status:'complete',lastTime:8},inputs),/Missing accepted/);
});

test('Strength continuation retains rejected attempts and never certifies collapse',async()=>{
  const {rows}=await report('strength');
  assert.equal(rows.length,8);
  for(const r of rows){
    assert.equal(r.certifiedFS,null);
    assert.ok(r.lastConverged>=r.lastWithinScreen);
    assert.ok(r.attempts.every(a=>a.accepted||a.reason));
    assert.ok(r.source.audit.forceResidual<=1e-6);
  }
});

test('Controlled trials reproduce the same inputs and physical probe on all meshes',async()=>{
  const {rows}=await report('sensitivity');
  assert.equal(rows.length,28);
  const ids=new Set();
  for(const r of rows){
    const input=r.tag==='mc'?plasticTrial(r.id):trial(variants[r.id]);
    assert.equal(r.status,'complete');
    assert.equal(r.checks.inputHash,sha256Text(JSON.stringify(input)));
    ids.add(r.tag+'-'+r.id);
    assert.ok(Math.abs(r.endpoint.pressure_kPa-r.endpoint.excess_kPa-9.81*1.4)<1e-5);
    assert.ok(r.checks.maxClosure_m3<1e-6);
  }
  assert.equal(ids.size,rows.length);
});

test('Refill starts from the corresponding seven-day hold and reaches the initial river level',async()=>{
  const {cases}=await report('history'),{rows}=await report('recovery');
  assert.equal(rows.length,cases.length);
  for(const [i,r] of rows.entries()){
    assert.equal(r.source.inputHash,cases[i].checks.inputHash);
    assert.equal(r.source.time,cases[i].days+7);
    assert.equal(r.days.length,r.riseDays+r.highHold);
    for(const [j,d] of r.days.entries()){
      assert.equal(d.day,r.source.time+j+1);
      assert.ok(Math.abs(d.river-87.4-11.7*Math.min(1,(j+1)/r.riseDays))<1e-6);
      assert.ok(Number.isFinite(d.max_mm));
    }
    assert.ok(Math.abs(r.closure_m3)<1e-6);
  }
});
