import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdvancedController } from '../../web/soil3d/advanced-controller.mjs';
import { createAdvancedProject, normalizeAdvancedProject, advancedResultsMatch, ADVANCED_ENGINE_VERSION } from '../../web/soil3d/advanced-project.mjs';
import { solveAdvancedProject } from '../../web/soil3d/advanced-fem.mjs';

const project = createAdvancedProject();
project.analysis.elementType = 'tet4'; project.analysis.mesh = 'coarse';
const solved = solveAdvancedProject(normalizeAdvancedProject(project));

function environment(t, { portable = false, constructionError = null, postError = null } = {}) {
  const descriptors = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const inline = Object.getOwnPropertyDescriptor(globalThis, '__GEOTECH_WORKER__');
  const createURL = URL.createObjectURL, revokeURL = URL.revokeObjectURL;
  const workers = [], created = [], revoked = [];
  class FakeWorker {
    constructor(url, options) {
      if (constructionError) throw constructionError;
      this.url = url; this.options = options; this.terminated = 0; this.posted = [];
      workers.push(this);
    }
    postMessage(data) { if (postError) throw postError; this.posted.push(structuredClone(data)); }
    terminate() { this.terminated++; }
    emit(data) { this.onmessage?.({ data }); }
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: FakeWorker });
  if (portable) Object.defineProperty(globalThis, '__GEOTECH_WORKER__', { configurable: true, writable: true, value: 'self.onmessage = () => {};' });
  else delete globalThis.__GEOTECH_WORKER__;
  URL.createObjectURL = blob => { const url = `blob:test-worker-${created.length + 1}`; created.push({ url, blob }); return url; };
  URL.revokeObjectURL = url => { revoked.push(url); };
  t.after(() => {
    if (descriptors) Object.defineProperty(globalThis, 'Worker', descriptors); else delete globalThis.Worker;
    if (inline) Object.defineProperty(globalThis, '__GEOTECH_WORKER__', inline); else delete globalThis.__GEOTECH_WORKER__;
    URL.createObjectURL = createURL; URL.revokeObjectURL = revokeURL;
  });
  return { workers, created, revoked };
}

async function start(controller, input = project) {
  const promise = controller.run(input);
  // Attach immediately so an intentionally rejected run never becomes an
  // unhandled rejection while the test is driving synthetic worker messages.
  const observed = promise.then(value => ({ value }), error => ({ error }));
  await Promise.resolve(); await Promise.resolve();
  return { promise, observed };
}

test('valid worker result preserves engine version, isolated input snapshot and cleanup', async t => {
  const env = environment(t), progress = [];
  const controller = createAdvancedController({ onProgress: value => progress.push(value) });
  const input = structuredClone(project), job = await start(controller, input), worker = env.workers[0];
  input.materials[0].E += 100;
  assert.equal(worker.options.type, 'module');
  assert.equal(worker.posted[0].project.materials[0].E, project.materials[0].E);
  worker.emit({ type: 'progress', progress: { message: 'Solving', percent: 50 } });
  worker.emit({ type: 'result', result: solved });
  const result = await job.promise;
  assert.equal(progress.length, 1);
  assert.equal(result.engineVersion, solved.engineVersion);
  assert.equal(result.engineVersion, ADVANCED_ENGINE_VERSION);
  assert.equal(advancedResultsMatch(project, result), true);
  assert.equal(worker.terminated, 1);
  controller.cancel(); worker.emit({ type: 'error', message: 'late' });
  assert.equal(worker.terminated, 1, 'settled workers are cleaned exactly once');
});

test('malformed worker messages reject instead of hanging and release portable Blob URLs', async t => {
  const env = environment(t, { portable: true }), controller = createAdvancedController();
  const invalid = [null, 'text', [], {}, { type: 'unknown' }, { type: 'result' }, { type: 'result', result: null }, { type: 'result', result: [] }, { type: 'progress', progress: null }, { type: 'progress', progress: { message: 'x', percent: NaN } }, { type: 'result', result: { engineVersion: ADVANCED_ENGINE_VERSION, assumptions: 'bad' } }];
  for (const message of invalid) {
    const job = await start(controller), worker = env.workers.at(-1);
    assert.doesNotThrow(() => worker.emit(message));
    await assert.rejects(job.promise, /ไม่ถูกต้อง|สมมติฐาน/);
    assert.equal(worker.terminated, 1);
  }
  assert.equal(env.created.length, invalid.length);
  assert.deepEqual(env.revoked, env.created.map(item => item.url));
  assert.ok(env.created.every(item => item.blob instanceof Blob));
});

test('missing or mismatched worker engine versions cannot be stamped as the current engine', async t => {
  const env = environment(t), controller = createAdvancedController();
  for (const version of [undefined, null, '0.2.0', 'future-engine']) {
    const job = await start(controller), worker = env.workers.at(-1);
    worker.emit({ type: 'result', result: { ...solved, engineVersion: version } });
    await assert.rejects(job.promise, /รุ่นตัวคำนวณไม่ตรงกัน/);
    assert.equal(worker.terminated, 1);
  }
});

test('unconverged or incomplete worker output settles as a rejected run', async t => {
  const env = environment(t), controller = createAdvancedController();
  for (const corrupt of [() => ({ ...solved, cases: [] }), () => { const copy = structuredClone(solved); copy.cases[0].solver.converged = false; return copy; }]) {
    const job = await start(controller), worker = env.workers.at(-1);
    worker.emit({ type: 'result', result: corrupt() });
    await assert.rejects(job.promise, /ผลไม่ครบ|ลู่เข้า/);
    assert.equal(worker.terminated, 1);
  }
});

test('cancelled and superseded workers cannot deliver stale progress or results', async t => {
  const env = environment(t, { portable: true }), progress = [];
  const controller = createAdvancedController({ onProgress: p => progress.push(p) });
  const old = await start(controller), first = env.workers[0];
  const current = await start(controller), second = env.workers[1];
  await assert.rejects(old.promise, error => error.name === 'AbortError');
  first.emit({ type: 'progress', progress: { message: 'stale', percent: 40 } });
  first.emit({ type: 'result', result: solved });
  assert.equal(progress.length, 0);
  second.emit({ type: 'result', result: solved });
  assert.equal(advancedResultsMatch(project, await current.promise), true);
  const cancelled = await start(controller), third = env.workers[2];
  controller.cancel(); controller.cancel();
  await assert.rejects(cancelled.promise, error => error.name === 'AbortError');
  third.emit({ type: 'result', result: solved });
  assert.ok(env.workers.every(worker => worker.terminated === 1));
  assert.deepEqual(env.revoked, env.created.map(item => item.url));
});

test('cancel during fingerprinting prevents worker creation', async t => {
  const env = environment(t), controller = createAdvancedController();
  const promise = controller.run(project), observed = promise.catch(error => error);
  controller.cancel();
  const error = await observed;
  assert.equal(error.name, 'AbortError');
  assert.equal(env.workers.length, 0);
});

test('worker creation and postMessage failures reject and revoke allocated URLs', async t => {
  await t.test('construction', async t => {
    const env = environment(t, { portable: true, constructionError: new Error('constructor failure') });
    const job = await start(createAdvancedController());
    await assert.rejects(job.promise, /constructor failure/);
    assert.equal(env.workers.length, 0); assert.deepEqual(env.revoked, ['blob:test-worker-1']);
  });
  await t.test('postMessage', async t => {
    const env = environment(t, { portable: true, postError: new Error('postMessage failure') });
    const job = await start(createAdvancedController());
    await assert.rejects(job.promise, /postMessage failure/);
    assert.equal(env.workers[0].terminated, 1); assert.deepEqual(env.revoked, ['blob:test-worker-1']);
  });
});

test('worker errors, message decoding failures and progress callback exceptions cleanly reject', async t => {
  const env = environment(t, { portable: true });
  for (const kind of ['error', 'messageerror', 'progress-callback']) {
    const controller = createAdvancedController({ onProgress() { if (kind === 'progress-callback') throw new Error('callback failure'); } });
    const job = await start(controller), worker = env.workers.at(-1);
    if (kind === 'error') worker.onerror({ message: 'worker runtime failure' });
    else if (kind === 'messageerror') worker.onmessageerror();
    else worker.emit({ type: 'progress', progress: { message: 'Working', percent: 25 } });
    await assert.rejects(job.promise, /failure|อ่านผล/);
    assert.equal(worker.terminated, 1);
  }
  assert.deepEqual(env.revoked, env.created.map(item => item.url));
});
