import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { calculateReview } from '../web/soil3d/review-calcs.mjs';
import { EVIDENCE } from '../web/soil3d/review-evidence.mjs';
import { createReviewProject } from '../web/soil3d/review-bridge.mjs';
import { reviewReport, reviewJSON } from '../web/soil3d/review-report.mjs';
import { solveProject } from '../web/soil3d/fem.mjs';
import { projectHash, RESULT_SCHEMA } from '../web/soil3d/project.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.join(root, 'dist');
await mkdir(target, { recursive: true });
await readFile(path.join(target, 'S6006-Design-Review.html')); // Build is required first.
const images = {};
for (const file of [...new Set(EVIDENCE.map(e => e.imageUrl))]) {
  images[file] = 'data:image/jpeg;base64,' + (await readFile(path.join(root, 'web/soil3d', file))).toString('base64');
}
globalThis.__REVIEW_EVIDENCE_IMAGES__ = images;
const review = calculateReview();
const project = createReviewProject(review.inputs);
const result = { ...solveProject(project), project, projectHash: await projectHash(project), schemaVersion: RESULT_SCHEMA, createdAt: new Date().toISOString() };
const payload = { review, results: result, question: 'ทำไมระดับน้ำในรายการคำนวณหน้า 16 ไม่ตรงกับแบบ?' };
await writeFile(path.join(target, 'S6006-Example-Review.html'), reviewReport(payload));
await writeFile(path.join(target, 'S6006-Example-Results.json'), reviewJSON(payload));
const files = [
  ['dist/S6006-Design-Review.html', 'S6006-Design-Review.html'],
  ['dist/S6006-Example-Review.html', 'S6006-Example-Review.html'],
  ['dist/S6006-Example-Results.json', 'S6006-Example-Results.json'],
  ['docs/review/presentation-guide.md', 'presentation-guide.md'],
  ['docs/review/source-register.md', 'source-register.md'],
  ['docs/review/calculation-methods.md', 'calculation-methods.md'],
  ['docs/review/verification.md', 'verification.md'],
  ['docs/soil3d/MODEL.md', 'FEM-MODEL.md'],
];
const python = `import json,sys,zipfile,pathlib\nroot=pathlib.Path(sys.argv[1])\nfiles=json.loads(sys.argv[2])\narchive=root/'dist/S6006-Presentation-Kit.zip'\nwith zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:\n for source,target in files: z.write(root/source,target)\nwith zipfile.ZipFile(archive) as z:\n assert z.testzip() is None\nprint(str(archive))`;
const archive = spawnSync('python', ['-c', python, root, JSON.stringify(files)], { encoding: 'utf8' });
if (archive.status !== 0) throw new Error(archive.stderr || 'Could not package presentation kit.');
console.log(`Packaged default illustrative review, full results and meeting guide: ${archive.stdout.trim()}`);
