import { normalizeProject, projectHash, projectWarnings, ENGINE_VERSION, RESULT_SCHEMA, SOURCE } from './project.mjs';

/** One worker per calculation. Termination cancels even synchronous numerical work. */
export function createAnalysisController({ onProgress = () => {} } = {}) {
  let active = null;
  let generation = 0;
  const cancelled = () => new DOMException('ยกเลิกการคำนวณแล้ว', 'AbortError');
  function cancel() {
    generation += 1;
    if (!active) return;
    const job = active;
    active = null;
    job.worker.terminate();
    if (job.url) URL.revokeObjectURL(job.url);
    job.reject(cancelled());
  }
  async function run(project) {
    cancel();
    const token = generation;
    const snapshot = normalizeProject(project);
    const hash = await projectHash(snapshot);
    if (generation !== token) throw cancelled();
    return new Promise((resolve, reject) => {
      let worker, url;
      try {
        if (typeof globalThis.__RIVERBANK_WORKER__ === 'string') {
          url = URL.createObjectURL(new Blob([globalThis.__RIVERBANK_WORKER__], { type: 'text/javascript' }));
          worker = new Worker(url);
        } else worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
      } catch (error) { if (url) URL.revokeObjectURL(url); reject(error); return; }
      const job = { worker, url, reject, token };
      active = job;
      const finish = () => { worker.terminate(); if (url) URL.revokeObjectURL(url); if (active === job) active = null; };
      worker.onmessage = ({ data }) => {
        if (active !== job || generation !== token) return;
        if (data.type === 'progress') { onProgress(data.progress); return; }
        finish();
        if (data.type === 'error') { reject(new Error(data.message || 'คำนวณไม่สำเร็จ')); return; }
        if (data.type !== 'result' || !Array.isArray(data.result?.cases)) { reject(new Error('รูปแบบผลลัพธ์ไม่ถูกต้อง')); return; }
        resolve({ ...data.result, schemaVersion: RESULT_SCHEMA, engineVersion: ENGINE_VERSION,
          project: snapshot, projectHash: hash, createdAt: new Date().toISOString(), sources: SOURCE,
          assumptions: [...new Set([...projectWarnings(snapshot), ...(data.result.assumptions || [])])],
        });
      };
      worker.onerror = event => { finish(); reject(new Error(event.message || 'ไม่สามารถเริ่มตัวคำนวณได้')); };
      worker.onmessageerror = () => { finish(); reject(new Error('ส่งข้อมูลจากตัวคำนวณไม่สำเร็จ')); };
      worker.postMessage({ project: snapshot });
    });
  }
  return { run, cancel };
}
