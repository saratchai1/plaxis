import { cp, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.join(root, 'dist');
for (const required of ['web/index.html', 'web/app.mjs', 'web/domain.mjs', 'web/styles.css', 'runner/geoflow_runner.py']) {
  await access(path.join(root, required));
}
await rm(target, { recursive: true, force: true });
await mkdir(path.join(target, 'runner'), { recursive: true });
await cp(path.join(root, 'web'), target, { recursive: true });
await cp(path.join(root, 'runner/geoflow_runner.py'), path.join(target, 'runner/geoflow_runner.py'));
console.log('Built GeoFlow static workspace and standalone runner in dist/.');
