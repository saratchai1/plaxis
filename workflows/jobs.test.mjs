import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {jobStore,intake} from './jobs.mjs';
const root=mkdtempSync(tmpdir()+'/geo-job-'),s=jobStore(root);
const sample='consolidation H=5 m E=10 MPa nu=0.3 k=1e-8 m/s q=50 kPa duration=30 d';
test('unavailable, ambiguous, and incomplete requests produce no model',async()=>{
  assert.equal((await intake(s,'codex',{prompt:'Analyze consolidation settlement of clay'})).status,'NEEDS_INPUT');
  assert.equal((await intake(s,'mcp',{arguments:{instruction:'วิเคราะห์เสถียรภาพตลิ่งกรณีลดระดับน้ำ 11.7 เมตร ภายใน 30 วัน'}})).status,'UNSUPPORTED_CAPABILITY');
  assert.throws(()=>s.state('../'));
  assert.throws(()=>s.create(sample,{maxAttempts:4}));
});
test('deadline, bounded retry, in-flight cancellation and persistence',async()=>{
  const j=s.create(sample,{timeoutMs:1});
  assert.equal((await s.resume(j.id)).status,'FAILED');
  assert.equal((await jobStore(root).resume(j.id)).attempts,2);
  assert.equal((await s.resume(j.id)).status,'EXHAUSTED');
  const k=s.create(sample),r=s.resume(k.id);
  s.cancel(k.id);
  assert.equal((await r).status,'CANCELLED');
});
test('bilingual model runs three FEM meshes and preserves mandatory review',async()=>{
  const j=await intake(s,'local',sample.replace('consolidation','วิเคราะห์การทรุดตัว'));
  assert.equal(j.status,'REVIEW_REQUIRED',JSON.stringify(j.history));
  const data=JSON.parse(readFileSync(root+'/'+j.id+'/calculation.json'));
  assert.ok(data.refined.solution.mesh.nodes.length>data.coarse.solution.mesh.nodes.length);
  assert.ok(data.verification.maxError_mm<.15);
  assert.equal((await s.resume(j.id)).designApproved,false);
});
