import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createDefaultProject } from '../web/soil3d/project.mjs';
import { solveProject } from '../web/soil3d/fem.mjs';
import { createReviewProject } from '../web/soil3d/review-bridge.mjs';
import { EVIDENCE } from '../web/soil3d/review-evidence.mjs';
import { createAdvancedProject } from '../web/soil3d/advanced-project.mjs';
import { solveAdvancedProject } from '../web/soil3d/advanced-fem.mjs';
import { trialFlowConfig } from '../web/soil3d/seepage-fem.mjs';
import { runDrawdown } from '../web/soil3d/drawdown-coupling.mjs';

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

const reviewHtml = await readFile(new URL('../dist/S6006-Design-Review.html', import.meta.url), 'utf8');
const reviewScript = reviewHtml.match(/<script type="module">\n([\s\S]*?)\n<\/script>/)?.[1];
assert.ok(reviewScript, 'Missing portable review application module.');
assert.ok(!/<(?:script|link|img)\b[^>]*(?:src|href)="\.\//.test(reviewHtml), 'Review contains a local asset dependency.');
const reviewDir = await mkdtemp(path.join(tmpdir(), 's6006-review-build-'));
try {
  const file = path.join(reviewDir, 'review.mjs');
  await writeFile(file, reviewScript);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
} finally { await rm(reviewDir, { recursive: true, force: true }); }
const prefixEnd = reviewScript.search(/^const __modules = Object\.create\(null\);/m);
assert.ok(prefixEnd > 0);
const globals = {};
vm.runInNewContext(reviewScript.slice(0, prefixEnd), globals, { timeout: 5000 });
assert.equal(globals.__RIVERBANK_WORKBENCH_HTML__, html, 'Nested full 3D program differs from its own portable artifact.');
const expectedImages = [...new Set(EVIDENCE.map(e => e.imageUrl).filter(Boolean))];
assert.deepEqual(Object.keys(globals.__REVIEW_EVIDENCE_IMAGES__).sort(), expectedImages.sort());
for (const file of expectedImages) {
  const raw = await readFile(new URL('../web/soil3d/' + file, import.meta.url));
  const inlined = Buffer.from(globals.__REVIEW_EVIDENCE_IMAGES__[file].split(',')[1], 'base64');
  assert.ok(raw.equals(inlined), `Evidence image changed during bundling: ${file}`);
}
const reviewMessages = [];
const reviewSelf = { postMessage: message => reviewMessages.push(message) };
vm.runInNewContext(globals.__RIVERBANK_WORKER__, { self: reviewSelf }, { timeout: 5000 });
const reviewProject = createReviewProject();
await reviewSelf.onmessage({ data: { project: reviewProject } });
const reviewLast = reviewMessages.at(-1);
assert.equal(reviewLast.type, 'result', reviewLast.message);
assert.equal(JSON.stringify(reviewLast.result), JSON.stringify(solveProject(reviewProject)), 'Review bundled worker differs from source solver.');
assert.deepEqual(Array.from(reviewLast.result.cases, c => c.id), ['current', 'high', 'low', 'drawdown']);
console.log(`Review portable verification passed: app syntax, ${expectedImages.length} evidence images byte-identical, full 3D tool retained, and all four review-case results exactly match source.`);

const advancedHtml = await readFile(new URL('../dist/S6006-Geotechnical-Studio.html', import.meta.url), 'utf8');
const advancedScript = advancedHtml.match(/<script type="module">\n([\s\S]*?)\n<\/script>/)?.[1];
assert.ok(advancedScript, 'Missing quadratic geotechnical application.');
assert.ok(!/<(?:script|link|img)\b[^>]*(?:src|href)="\.\//.test(advancedHtml), 'Geotechnical portable contains a local asset dependency.');
const advancedDir = await mkdtemp(path.join(tmpdir(), 's6006-geotech-build-'));
try {
  const file = path.join(advancedDir, 'advanced.mjs');
  await writeFile(file, advancedScript);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
} finally { await rm(advancedDir, { recursive: true, force: true }); }
const advancedPrefixEnd = advancedScript.search(/^const __modules = Object\.create\(null\);/m), advancedGlobals = {};
assert.ok(advancedPrefixEnd > 0);
vm.runInNewContext(advancedScript.slice(0, advancedPrefixEnd), advancedGlobals, { timeout: 5000 });
assert.equal(advancedGlobals.__GEOTECH_REVIEW_HTML__, reviewHtml, 'Embedded evidence review differs from the portable review file.');
assert.ok(!/^\s*import\s/m.test(advancedGlobals.__GEOTECH_WORKER__), 'Quadratic worker imports a remote/local module.');
const advancedMessages = [], advancedSelf = { postMessage: message => advancedMessages.push(message) };
vm.runInNewContext(advancedGlobals.__GEOTECH_WORKER__, { self: advancedSelf, structuredClone, TextEncoder }, { timeout: 5000 });
const advancedProject = createAdvancedProject();
await advancedSelf.onmessage({ data: { project: advancedProject } });
const advancedLast = advancedMessages.at(-1);
assert.equal(advancedLast.type, 'result', advancedLast.message);
assert.equal(JSON.stringify(advancedLast.result), JSON.stringify(solveAdvancedProject(advancedProject)), 'Portable quadratic result differs from the source solver.');
assert.equal(advancedLast.result.mesh.elementType, 'tet10');
assert.ok(advancedLast.result.mesh.elements.every(t => t.length === 10));
assert.equal(advancedLast.result.cases.length, 6);
assert.ok(advancedLast.result.cases.every(c => c.solver.converged && c.integrationPointStress.every(points => points.length === 4)));
console.log('Geotechnical portable verification passed: syntax, review preservation, real Tet10 connectivity/Gauss output, all six bundled cases exactly match source.');

const drawdownHtml = await readFile(new URL('../dist/S6006-Rapid-Drawdown.html', import.meta.url), 'utf8');
const drawdownScript = drawdownHtml.match(/<script type="module">\n([\s\S]*?)\n<\/script>/)?.[1];
assert.ok(drawdownScript, 'Missing standalone drawdown application.');
new vm.Script(drawdownScript);
assert.ok(!/<(?:script|link)\b[^>]*(?:src|href)="\.\//.test(drawdownHtml), 'Drawdown contains a local asset dependency.');
const drawdownPrefixEnd = drawdownScript.search(/^const __modules = Object\.create\(null\);/m);
assert.ok(drawdownPrefixEnd>0);
const drawdownGlobals={};
vm.runInNewContext(drawdownScript.slice(0,drawdownPrefixEnd),drawdownGlobals,{timeout:5000});
const drawdownMessages=[],drawdownSelf={postMessage:m=>drawdownMessages.push(m)};
vm.runInNewContext(drawdownGlobals.__DRAWDOWN_WORKER__,{self:drawdownSelf,structuredClone,TextEncoder},{timeout:5000});
const drawdownConfig={...trialFlowConfig(),finalRiver:96.9,mechanicsMode:'plastic'};
drawdownConfig.mechanical.useTangent=true;drawdownConfig.mechanical.tol=2e-5;
drawdownSelf.onmessage({data:drawdownConfig});
const drawdownLast=drawdownMessages.at(-1),dd=drawdownLast.value;
assert.equal(drawdownLast.type,'result',drawdownLast.message);
assert.equal(dd.flow.status,'complete');
assert.equal(dd.mechanical.status,'complete');
assert.equal(dd.mechanical.hydraulicTransferHash,dd.flow.transferHash);
assert.ok(dd.mechanical.steps.some(s=>s.loadLog.some(v=>v.tangentSteps>0)), 'Bundled worker did not exercise the tangent');
assert.equal(JSON.stringify(dd),JSON.stringify(runDrawdown(drawdownConfig)),'Portable drawdown differs from the source solver.');
console.log('Drawdown portable verification passed: bundled nonlinear run matches source and retains the exact hydraulic transfer fingerprint.');
