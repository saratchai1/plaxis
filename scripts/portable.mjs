import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'web/soil3d');

/** Small, deliberately bounded bundler for this dependency-free set of ES modules. */
export async function bundle(entry) {
  const output = ['const __modules = Object.create(null);'];
  const seen = new Set();
  const visiting = new Set();
  async function visit(file) {
    const id = path.relative(source, file).split(path.sep).join('/');
    if (seen.has(id)) return id;
    if (visiting.has(id)) throw new Error(`Circular module import: ${id}`);
    if (!file.startsWith(source + path.sep)) throw new Error('Portable imports must stay inside soil3d/.');
    visiting.add(id);
    let code = await readFile(file, 'utf8');
    const imports = [...code.matchAll(/^import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?\s*$/gm)];
    for (const match of imports) {
      if (!match[2].startsWith('./')) throw new Error(`Unsupported external import ${match[2]}`);
      const dependency = await visit(path.resolve(path.dirname(file), match[2]));
      const binding = match[1].trim();
      let replacement;
      if (binding.startsWith('{') && binding.endsWith('}')) replacement = `const ${binding.replace(/\b(\w+)\s+as\s+(\w+)\b/g, '$1: $2')} = __modules[${JSON.stringify(dependency)}];`;
      else if (/^\*\s+as\s+\w+$/.test(binding)) replacement = `const ${binding.replace(/^\*\s+as\s+/, '')} = __modules[${JSON.stringify(dependency)}];`;
      else throw new Error(`Unsupported import binding in ${id}: ${binding}`);
      code = code.replace(match[0], replacement + '\n');
    }
    const exported = [...code.matchAll(/^export\s+(?:async\s+)?(?:function|class|const|let)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
    code = code.replace(/^export\s+(?=(?:async\s+)?(?:function|class|const|let)\s)/gm, '');
    if (/^\s*(?:export|import)\s/m.test(code)) throw new Error(`Unhandled module syntax in ${id}`);
    output.push(`\n// ${id}\n__modules[${JSON.stringify(id)}] = (() => {\n${code}\nreturn { ${exported.join(', ')} };\n})();`);
    visiting.delete(id); seen.add(id);
    return id;
  }
  await visit(path.join(source, entry));
  return output.join('\n');
}

export async function buildPortable(target) {
  const [html, css, app, worker] = await Promise.all([
    readFile(path.join(source, 'index.html'), 'utf8'), readFile(path.join(source, 'styles.css'), 'utf8'),
    bundle('app.mjs'), bundle('worker.mjs'),
  ]);
  const script = `globalThis.__RIVERBANK_WORKER__ = ${JSON.stringify(worker)};\n${app}`.replace(/<\/script/gi, '<\\/script');
  let portable = html
    .replace(/<link\s+rel="stylesheet"\s+href="\.\/styles\.css"\s*\/?\s*>/, () => `<style>\n${css}\n</style>`)
    .replace(/<script\s+type="module"\s+src="\.\/app\.mjs"\s*>\s*<\/script>/, () => `<script type="module">\n${script}\n</script>`);
  if (portable === html || /(?:src|href)="\.\/[^#]/.test(portable)) throw new Error('Portable HTML still has an external local asset.');
  portable = portable.replace('<title>', '<title>Offline · ');
  await writeFile(target, portable);
  return { bytes: Buffer.byteLength(portable), file: target };
}

/** The review edition embeds all selected evidence pages and the full 3D tool. */
export async function buildPortableReview(target, workbenchTarget) {
  const [{ EVIDENCE }, html, css, app, worker, workbench] = await Promise.all([
    import('../web/soil3d/review-evidence.mjs'),
    readFile(path.join(source, 'review.html'), 'utf8'),
    readFile(path.join(source, 'review.css'), 'utf8'),
    bundle('review-app.mjs'), bundle('worker.mjs'), readFile(workbenchTarget, 'utf8'),
  ]);
  const images = {};
  for (const relative of [...new Set(EVIDENCE.map(e => e.imageUrl).filter(Boolean))]) {
    if (!/^\.\/evidence\/[a-z0-9-]+\.(jpg|png)$/.test(relative)) throw new Error(`Unsupported evidence image path: ${relative}`);
    const bytes = await readFile(path.join(source, relative));
    images[relative] = `data:image/${relative.endsWith('.png') ? 'png' : 'jpeg'};base64,${bytes.toString('base64')}`;
  }
  const script = [
    `globalThis.__RIVERBANK_WORKER__ = ${JSON.stringify(worker)};`,
    `globalThis.__REVIEW_EVIDENCE_IMAGES__ = ${JSON.stringify(images)};`,
    `globalThis.__RIVERBANK_WORKBENCH_HTML__ = ${JSON.stringify(workbench)};`,
    app,
  ].join('\n').replace(/<\/script/gi, '<\\/script');
  let portable = html
    .replace(/<link\s+rel="stylesheet"\s+href="\.\/review\.css"\s*\/?\s*>/, () => `<style>\n${css}\n</style>`)
    .replace(/<script\s+type="module"\s+src="\.\/review-app\.mjs"\s*>\s*<\/script>/, () => `<script type="module">\n${script}\n</script>`);
  if (portable === html || /<(?:script|link|img)\b[^>]*(?:src|href)="\.\//.test(portable)) throw new Error('Review HTML still references a local script, style or image.');
  portable = portable.replace('<title>', '<title>Offline · ');
  await writeFile(target, portable);
  return { bytes: Buffer.byteLength(portable), images: Object.keys(images).length, file: target };
}

/** Quadratic geotechnical edition with the prior evidence-review tool bundled. */
export async function buildPortableAdvanced(target, reviewTarget) {
  const [html, css, app, worker, review] = await Promise.all([
    readFile(path.join(source, 'advanced.html'), 'utf8'), readFile(path.join(source, 'advanced.css'), 'utf8'),
    bundle('advanced-app.mjs'), bundle('advanced-worker.mjs'), readFile(reviewTarget, 'utf8'),
  ]);
  const script = [
    `globalThis.__GEOTECH_WORKER__ = ${JSON.stringify(worker)};`,
    `globalThis.__GEOTECH_REVIEW_HTML__ = ${JSON.stringify(review)};`, app,
  ].join('\n').replace(/<\/script/gi, '<\\/script');
  let portable = html
    .replace(/<link\s+rel="stylesheet"\s+href="\.\/advanced\.css"\s*\/?\s*>/, () => `<style>\n${css}\n</style>`)
    .replace(/<script\s+type="module"\s+src="\.\/advanced-app\.mjs"\s*>\s*<\/script>/, () => `<script type="module">\n${script}\n</script>`);
  if (portable === html || /<(?:script|link|img)\b[^>]*(?:src|href)="\.\//.test(portable)) throw new Error('Advanced HTML still references a local script, style or image.');
  const lab = await readFile(path.join(source, 'stability-lab.html'), 'utf8');
  portable = portable.replace('href="./stability-lab.html"', 'download="S6006-Stability-Lab.html" href="data:text/html;base64,' + Buffer.from(lab).toString('base64') + '"');
  const nonlinear = await readFile(path.join(path.dirname(target), 'S6006-Nonlinear-Tet10.html'), 'utf8');
  portable = portable.replace('href="./nonlinear.html"', 'download="S6006-Nonlinear-Tet10.html" href="data:text/html;base64,' + Buffer.from(nonlinear).toString('base64') + '"');
  const drawdown = await readFile(path.join(path.dirname(target), 'S6006-Rapid-Drawdown.html'), 'utf8');
  portable = portable.replace('href="./drawdown.html"', 'download="S6006-Rapid-Drawdown.html" href="data:text/html;base64,' + Buffer.from(drawdown).toString('base64') + '"');
  portable = portable.replace('<title>', '<title>Offline · ');
  await writeFile(target, portable);
  return { bytes: Buffer.byteLength(portable), file: target };
}

export async function buildPortableNonlinear(target) {
  const [html,css,app,worker]=await Promise.all([
    readFile(path.join(source,'nonlinear.html'),'utf8'),readFile(path.join(source,'nonlinear.css'),'utf8'),
    bundle('nonlinear-app.mjs'),bundle('nonlinear-worker.mjs')
  ]);
  // The modular worker URL is never reached in the portable file.
  const body=app.replace("new URL('./nonlinear-worker.mjs',import.meta.url)", "new URL('about:blank')");
  const script=('globalThis.__NONLINEAR_WORKER__ = '+JSON.stringify(worker)+';\n'+body).replace(/<\/script/gi,'<\\/script');
  const out=html.replace(/<link rel="stylesheet" href="\.\/nonlinear\.css">/,()=>'<style>\n'+css+'\n</style>').replace(/<script type="module" src="\.\/nonlinear-app\.mjs"><\/script>/,()=>'<script type="module">\n'+script+'\n</script>');
  if(/<(?:script|link)\b[^>]*(?:src|href)="\.\//.test(out))throw Error('Unresolved local asset in nonlinear portable');
  await writeFile(target,out);return {bytes:Buffer.byteLength(out),file:target};
}

export async function buildPortableDrawdown(target) {
  const [html,css,app,worker]=await Promise.all([
    readFile(path.join(source,'drawdown.html'),'utf8'),readFile(path.join(source,'drawdown.css'),'utf8'),
    bundle('drawdown-app.mjs'),bundle('drawdown-worker.mjs')
  ]);
  const body=app.replace("new URL('./drawdown-worker.mjs',import.meta.url)","new URL('about:blank')");
  const script=('globalThis.__DRAWDOWN_WORKER__ = '+JSON.stringify(worker)+';\n'+body).replace(/<\/script/gi,'<\\/script');
  const out=html.replace(/<link rel="stylesheet" href="\.\/drawdown\.css">/,()=>'<style>\n'+css+'\n</style>').replace(/<script type="module" src="\.\/drawdown-app\.mjs"><\/script>/,()=>'<script type="module">\n'+script+'\n</script>');
  if(/<(?:script|link)\b[^>]*(?:src|href)="\.\//.test(out))throw Error('Unresolved local asset in drawdown portable');
  await writeFile(target,out);return {bytes:Buffer.byteLength(out),file:target};
}
