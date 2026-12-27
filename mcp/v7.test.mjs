import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const example = name => readFileSync(new URL('../examples/v7-' + name, import.meta.url), 'utf8');
const sha = text => createHash('sha256').update(text).digest('hex');
const site = JSON.parse(example('site.json'));
const observations = example('monitoring-observations.csv');
const predictions = example('monitoring-predictions.csv');
const spec = JSON.parse(example('monitoring-model.json'));

async function session(t) {
  const home = mkdtempSync(join(tmpdir(), 'geoflow-v7-'));
  const client = new Client({name:'site-verification', version:'7'});
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./server.mjs', import.meta.url))],
    env: {
      GEOFLOW_MCP_HOME: home,
      ...(process.env.GEOFLOW_PYTHON ? {GEOFLOW_PYTHON: process.env.GEOFLOW_PYTHON} : {}),
    },
  }));
  const {tools} = await client.listTools();
  for (const name of ['run_site_study', 'compare_monitoring']) {
    const tool = tools.find(entry => entry.name === name);
    assert.ok(tool);
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.ok(tool.outputSchema.properties.data.anyOf.some(part => part.properties));
  }
  return async (name, args, expectedError) => {
    const response = await client.callTool({name, arguments:args});
    const r = response.structuredContent;
    assert.ok(r, response.content[0].text.slice(0, 400));
    assert.equal(response.isError, !!expectedError, JSON.stringify(r.error));
    assert.equal(r.ok, !expectedError);
    assert.equal(r.error?.code, expectedError);
    if (expectedError) assert.equal(r.data, null);
    assert.equal(r.parametersHash, sha(JSON.stringify(args)));
    assert.match(r.solverVersion, /GeoFlow/);
    assert.ok(Number.isFinite(Date.parse(r.timestamp)));
    assert.match(r.units, /SI/);
    const audit = readFileSync(join(home, 'audit.jsonl'), 'utf8');
    assert.ok(!audit.includes('SP-01'), 'instrument data must not enter the audit log');
    const event = JSON.parse(audit.trim().split('\n').at(-1));
    assert.equal(event.tool, name);
    assert.equal(event.engine, r.engine);
    assert.equal(event.parametersHash, r.parametersHash);
    assert.equal(event.projectHash, r.modelSha256);
    assert.equal(event.error, expectedError);
    return r;
  };
}

test('site study via stdio solves staged Q4 and H8, exposes sensitivity and rejects invalid decks', async t => {
  const call = await session(t);
  const tool = 'run_site_study';
  const base = await call(tool, {model:site});
  assert.deepEqual(base.data.model, site);
  assert.equal(base.modelSha256, sha(JSON.stringify(base.data.model)));
  const {result} = base.data;
  assert.equal(result.converged, true);
  assert.equal(result.history.length, site.stages.reduce((s, p) => s + p.steps, 0));
  assert.equal(result.mesh.type, 'Q4');
  assert.equal(result.designApproved, false);
  assert.equal(result.study.matchedSteps, result.history.length);
  assert.equal(result.study.time.steps, 2 * result.history.length);
  assert.equal(result.study.mesh.mesh.elements, 2 * result.mesh.elements);
  assert.notEqual(result.study.requestSha256, result.sha256);
  const last = result.history.at(-1);
  assert.equal(last.stage, site.stages.length);
  assert.equal(last.time, site.stages.reduce((s, p) => s + p.duration, 0));
  assert.ok(last.settlement > 0);
  assert.ok(result.history.every(h => h.relativeResidual < 1e-7 && Math.abs(h.waterBalanceError) < 1e-8));
  for (const axis of ['mesh','time']) {
    assert.ok(result.study[axis].settlement > 0);
    assert.ok(Number.isFinite(result.study[axis].pressure));
    assert.notEqual(result.study[axis].deckSha256, result.deckSha256);
    assert.equal(result.study[axis].differences.pressure.finalDelta, result.study[axis].pressure - last.pressure);
  }
  const spatial = await call(tool, {model:{...site, mode:'3d', depth:3.5, nz:2}});
  const result3d = spatial.data.result;
  assert.equal(result3d.mesh.type, 'H8');
  assert.notEqual(result.sha256, result3d.sha256);
  // For laterally confined soil the exact solution is independent of width
  // and depth. Test the full time history including the load transition.
  for (const [i, step] of result3d.history.entries()) {
    assert.ok(Math.abs(step.settlement - result.history[i].settlement) < 1e-10);
    assert.ok(Math.abs(step.pressure - result.history[i].pressure) < 1e-5);
  }
  const stages = site.stages.map(s => ({...s, surcharge:2 * s.surcharge}));
  const twice = await call(tool, {model:{...site, stages}});
  assert.notEqual(base.modelSha256, twice.modelSha256);
  const doubled = twice.data.result.history.at(-1);
  assert.ok(Math.abs(doubled.settlement - 2 * last.settlement) < 1e-10);
  assert.ok(Math.abs(doubled.pressure - 2 * last.pressure) < 1e-5);
  await call(tool, {model:{...site, units:'kPa'}}, 'INVALID_INPUT');
  await call(tool, {model:{...site, depth:3}}, 'INVALID_INPUT');
  await call(tool, {model:{...site, mode:'3d'}}, 'INVALID_INPUT');
  await call(tool, {model:{...site, layers:[{...site.layers[0],nu:0.5}]}}, 'SOLVER_REJECTED');
});

test('monitoring stdio distinguishes a live Biot solve from an imported series and scores validation only', async t => {
  const call = await session(t);
  const tool = 'compare_monitoring';
  const upload = await call(tool, {observations, predictions});
  const imported = upload.data.report;
  assert.equal(upload.modelSha256, null);
  assert.equal(imported.predictionSource, 'DECLARED_CSV');
  assert.equal(imported.observationsSha256, sha(observations));
  assert.equal(imported.predictionsSha256, sha(predictions));
  const live = await call(tool, {observations, predictions:spec});
  const {report} = live.data;
  assert.equal(live.modelSha256, sha(JSON.stringify(live.data.model)));
  assert.equal(report.predictionSource, 'GEOFLOW_FEM');
  assert.equal(report.modelSha256, report.solver.modelSha256);
  assert.ok(report.solver.maxResidual < 1e-7);
  assert.equal(report.classification, 'SYNTHETIC');
  assert.equal(report.designApproval, false);
  assert.equal(report.safeDrawdownRate, null);
  assert.equal(report.scoredSplit, 'validation');
  assert.equal(report.channels.length, 2);
  for (const channel of report.channels) {
    const other = imported.channels.find(c => c.instrument === channel.instrument);
    assert.equal(channel.calibrationSamples, 1);
    assert.equal(channel.samples, 3);
    assert.equal(channel.validation.length, 3);
    const differences = channel.validation.map(p => p.predicted - p.observed);
    const rms = Math.hypot(...differences) / Math.sqrt(3);
    assert.ok(Math.abs(rms - channel.rmse) < 1e-10 * rms);
    assert.ok(Math.abs(channel.rmse - other.rmse) < 1e-8 * rms);
  }
  const settlement = report.channels.find(c => c.quantity === 'settlement');
  const pressure = report.channels.find(c => c.quantity === 'excess_pressure');
  assert.equal(settlement.unit, 'm');
  assert.equal(settlement.validation[0].observed, 0.0033);
  assert.equal(pressure.unit, 'Pa');
  assert.equal(pressure.validation[0].observed, 12000);

  // Build the same specimen through the layered site form. Instrument locations
  // are derived from the geometry, not copied into a validation fixture.
  const model = {
    units:'SI', analysis:'site', mode:'plane_strain', width:4, nx:4,
    layers:[{...spec.model.materials[0], thickness:2, cells:12}],
    stages:[{...spec.model.stages[0], surcharge:50000}],
  };
  const mapped = await call(tool, {observations, predictions:{...spec,model}});
  assert.equal(mapped.data.report.predictionSource, 'GEOFLOW_FEM');
  for (const channel of mapped.data.report.channels) {
    const other = report.channels.find(c => c.instrument === channel.instrument);
    assert.ok(Math.abs(channel.rmse - other.rmse) < 1e-8 * other.rmse);
  }
  const reversed = {...spec, model, instruments:[...spec.instruments].reverse()};
  await call(tool, {observations, predictions:reversed}, 'SOLVER_REJECTED');
});

test('monitoring stdio rejects mismatched source, datum, time, convergence, units and oversized UTF-8', async t => {
  const call = await session(t);
  const tool = 'compare_monitoring';
  for (const bad of [
    observations.replaceAll('DEMO-01','S6006'),
    observations.replaceAll('SYNTHETIC-LOCAL-01','LOCAL-02'),
    observations.replace('2030-01-03T00:00:00','2030-01-03T00:00:01'),
    observations.replace(',mm,',',Pa,'),
  ]) await call(tool, {observations:bad, predictions}, 'SOLVER_REJECTED');
  await call(tool, {observations, predictions:predictions.replace(',true',',false')}, 'SOLVER_REJECTED');
  await call(tool, {observations, predictions:{...spec,epoch:'2030-01-01T00:01:00+07:00'}}, 'SOLVER_REJECTED');
  await call(tool, {observations, predictions:{...spec,model:{...spec.model,analysis:'elastic'}}}, 'INVALID_INPUT');
  await call(tool, {observations, predictions:{...spec, model:{...spec.model, units:'kPa'}}}, 'INVALID_INPUT');
  await call(tool, {observations:'ก'.repeat(90000), predictions}, 'INVALID_INPUT');
  await call(tool, {observations, predictions, path:'data.csv'}, 'INVALID_INPUT');
});
