import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createDefaultProject } from '../web/soil3d/project.mjs';
import { solveProject } from '../web/soil3d/fem.mjs';

// Build verification, not a substitute for browser/file-origin testing.
const html = await readFile(new URL('../dist/Riverbank3D-S6006.html', import.meta.url), 'utf8');
assert.ok(!/<script[^>]+src=|<link[^>]+rel=["']stylesheet/.test(html), 'Portable file contains an external script/style dependency.');
const script = html.match(/<script type="module">\n([\s\S]*?)\n<\/script>/)?.[1];
assert.ok(script, 'Missing portable application module.');
const prefix = script.match(/^globalThis\.__RIVERBANK_WORKER__ = (".*");\n/);
assert.ok(prefix, 'Missing inlined worker.');
// Undo the HTML end-tag escape before parsing the JSON string literal.
const worker = JSON.parse(prefix[1].replace(/<\\\/script/gi, '</script'));
assert.ok(!/^\s*import\s/m.test(worker), 'Portable worker has an external module import.');
const dir = await mkdtemp(path.join(tmpdir(), 'riverbank-build-'));
try {
  const file = path.join(dir, 'application.mjs');
  await writeFile(file, script);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
} finally { await rm(dir, { recursive: true, force: true }); }

const messages = [];
const self = { postMessage: message => messages.push(message) };
const context = vm.createContext({ self });
vm.runInContext(worker, context, { timeout: 5000 });
const project = createDefaultProject();
await self.onmessage({ data: { project } });
const last = messages.at(-1);
assert.equal(last.type, 'result', last.message);
const expected = solveProject(project);
assert.equal(JSON.stringify(last.result), JSON.stringify(expected), 'Bundled worker differs from source solver.');
assert.equal(last.result.cases.length, 4);
assert.ok(messages.some(m => m.type === 'progress' && m.progress.percent === 100));
console.log('Portable verification passed: app syntax, no external script/style imports, and all four bundled-worker results exactly match source.');
