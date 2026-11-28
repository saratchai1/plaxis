import { cp, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildPortable } from './portable.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.join(root, 'dist');
for (const required of ['web/index.html', 'web/app.mjs', 'web/domain.mjs', 'web/styles.css', 'web/soil3d/index.html', 'web/soil3d/fem.mjs', 'web/soil3d/app.mjs', 'runner/geoflow_runner.py']) {
  await access(path.join(root, required));
}
await rm(target, { recursive: true, force: true });
await mkdir(path.join(target, 'runner'), { recursive: true });
await cp(path.join(root, 'web'), target, { recursive: true });
await cp(path.join(root, 'runner/geoflow_runner.py'), path.join(target, 'runner/geoflow_runner.py'));
const portable = await buildPortable(path.join(target, 'Riverbank3D-S6006.html'));
console.log(`Built Riverbank 3D, optional PLAXIS workbench and portable HTML (${portable.bytes} bytes) in dist/.`);
