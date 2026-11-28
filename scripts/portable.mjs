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
