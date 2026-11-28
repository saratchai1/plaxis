import { cp, mkdir, rm, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildPortable, buildPortableReview, buildPortableAdvanced, buildPortableNonlinear, buildPortableDrawdown } from './portable.mjs';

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
const review = await buildPortableReview(path.join(target, 'S6006-Design-Review.html'), portable.file);
const nonlinear = await buildPortableNonlinear(path.join(target, 'S6006-Nonlinear-Tet10.html'));
const drawdown = await buildPortableDrawdown(path.join(target, 'S6006-Rapid-Drawdown.html'));
const advanced = await buildPortableAdvanced(path.join(target, 'S6006-Geotechnical-Studio.html'), review.file);
console.log(`Built quadratic geotechnical studio (${advanced.bytes} bytes), review studio (${review.bytes} bytes, ${review.images} embedded evidence images), Riverbank 3D (${portable.bytes} bytes), and optional PLAXIS workbench in dist/.`);
