// Only publish the curated, non-confidential summaries. Never copy raw runs or grading files.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
const out = new URL('../web/workbench-data/', import.meta.url);
await mkdir(out, {recursive:true});
const data = { dailyViewer: await access(new URL('day30.html',out)).then(()=>true,()=>false) };
for (const name of ['v7-development','teamg-drawdown','teamg-drawdown-plastic','teamg-drawdown-tight-BCDEF','teamg-drawdown-x2-ACE','teamg-catalog','benchmark-summary','benchmark-baseline','v6-track-b','v6-isolation','benchmark-readiness','numerical-tier-a','numerical-tier-b','numerical-tier-c']) {
  try {
    data[name] = JSON.parse(await readFile(new URL('../reports/' + name + '.json', import.meta.url), 'utf8'));
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
await writeFile(new URL('summary.json', out), JSON.stringify(data));
// The dedicated viewer uses only the published trial summaries.
if (await access(new URL('../reports/s6006-history.json',import.meta.url)).then(()=>true,()=>false)) {
  const {renderComparison}=await import('../investigation/view.mjs');
  const {fileURLToPath}=await import('node:url');
  await renderComparison(fileURLToPath(new URL('comparison.html',out)));
}
