import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function renderComparison(out='runs/r17/comparison.html') {
  const template=await readFile(new URL('./comparison.html',import.meta.url),'utf8');
  const data=JSON.parse(await readFile(new URL('../reports/s6006-history.json',import.meta.url)));
  await mkdir(dirname(out),{recursive:true});
  await writeFile(out,template.replace('/*SOLVED_STATES*/',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
  return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(await renderComparison(process.argv[2]));
}
