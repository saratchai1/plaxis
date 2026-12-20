import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cases, execute } from './catalog.mjs';
import { ring, drain } from './radial.mjs';
import { bankInputs, scenarios } from './drawdown.mjs';
import { sampler } from './compare.mjs';
import { templates,readRecords } from './templates.mjs';

test('80 unique synthetic cases cover 10 categories, each solver executes',()=>{
  assert.equal(new Set(cases.map(c=>c.id)).size,80);
  assert.equal(new Set(cases.map(c=>c.category)).size,10);
  assert.ok(cases.every(c=>c.classification==='SYNTHETIC'));
  for(const code of new Set(cases.map(c=>c.solver))) {
    const out=execute(cases.find(c=>c.solver===code));
    assert.ok(Object.values(out.summary).every(Number.isFinite));
  }
  assert.throws(()=>execute({solver:'unknown'}));
});

test('plane strain Lamé thick cylinder converges under inner traction',()=>{
  const input={inner:1,outer:2,internalPressure:100,externalPressure:0,E:30000,nu:.25};
  const exact=(1+.25)/30000*(100/3*(1-2*.25)+400/3);
  const error=elements=>Math.abs(ring({...input,elements}).innerDisplacement_m/exact-1);
  assert.ok(error(48)<.1*error(12));
  assert.ok(error(48)<1e-4);
  assert.throws(()=>ring({...input,elements:0}));
});

test('drain FE conserves pressure integral and approaches drain equilibrium',()=>{
  const p=cases.find(c=>c.solver==='drain').parameters;
  const early=drain(p),late=drain({...p,steps:4000,dt:1});
  assert.ok(early.meanDissipation>0 && early.meanDissipation<late.meanDissipation);
  assert.ok(Math.abs(late.meanDissipation-1)<1e-7);
  assert.ok(Math.abs(early.relativeBalance)<1e-9);
  // Time-integral identity. Sum BE solutions from step one through decay.
  // At the sealed outside radius the integrated normalized pressure solves
  // ch (r T')' = -r with T(inner)=0 and T'(outer)=0.
  const {inner:a,outer:b,ch}=p;
  const exact=b*b/(2*ch)*Math.log(b/a)-(b*b-a*a)/(4*ch);
  function error(elements) {
    let total=0;
    for(let n=1;n<=40;n++) {
      const r=drain({...p,elements,steps:n,dt:100});
      total+=100*(r.pressure_kPa.at(-1)-p.drainPressure)/(p.initialPressure-p.drainPressure);
    }
    return Math.abs(total/exact-1);
  }
  assert.ok(error(48)<.1*error(12));
  assert.ok(error(48)<.0005);
  assert.throws(()=>drain({...p,dt:-1}));
});

test('Tet4 sampler recovers affine pressure and rejects extrapolation',()=>{
  const at=sampler({pressureNodes:[[0,0,0],[1,0,0],[0,1,0],[0,0,1]],pressureElements:[[0,1,2,3]]},[0,1,2,3]);
  assert.equal(at([.25,.25,.25]),1.5);
  assert.equal(at([1,1,1]),null);
});

test('six S6006 coupled daily histories, elastic and plastic, including unresolved retries',async()=>{
  const load=async suffix=>JSON.parse(await readFile(new URL('../reports/teamg-drawdown'+suffix+'.json',import.meta.url))).scenarios;
  const base=await load(''),plastic=await load('-plastic'),retries=await load('-tight-BCDEF');
  for(const [id,days] of Object.entries(scenarios)){
    const cfg=bankInputs(id);
    assert.equal(cfg.outputDays.length,days+1);
    assert.ok(Math.abs(cfg.flow.initialRiver-cfg.flow.finalRiver-11.7)<1e-9);
    for(const rows of [base,[...retries,...plastic]]) {
      const r=rows.find(v=>v.id===id);
      assert.equal(r.status,'complete');
      assert.deepEqual(r.observations.map(s=>s.day),cfg.outputDays);
      assert.ok(r.maxAbsStepBalance_m3<1e-5);
      assert.ok(r.observations[0].maxGradient<1e-10);
      assert.ok(r.observations.at(-1).maxDisplacement_mm>0);
    }
  }
  for(const r of plastic.filter(v=>v.status!=='complete')) assert.deepEqual(r.observations,[]);
  assert.throws(()=>bankInputs('toString'));
});

test('template import checks headers, timestamps, finite data and formula-like identifiers',()=>{
  assert.equal(Object.keys(templates).length,10);
  const csv=templates.settlement+'\nTG1,src,EPSG:32647,MSL,S1,2026-01-01T00:00:00Z,3.1';
  assert.equal(readRecords('settlement',csv)[0].settlement_down_mm,3.1);
  for(const [a,b] of [['_mm','_m'],['2026-01','2026-13'],['3.1','NaN'],['S1','=1']])
    assert.throws(()=>readRecords('settlement',csv.replace(a,b)));
});
