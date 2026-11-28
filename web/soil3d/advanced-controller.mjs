import { normalizeAdvancedProject, advancedProjectHash, advancedWarnings, advancedResultsMatch, ADVANCED_RESULT_SCHEMA, ADVANCED_ENGINE_VERSION, ADVANCED_SOURCES } from './advanced-project.mjs';

export function createAdvancedController({ onProgress = () => {} } = {}) {
  let active = null, generation = 0;
  const abort = () => new DOMException('ยกเลิกการคำนวณแล้ว', 'AbortError');
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const asError = value => value instanceof Error || value instanceof DOMException ? value : new Error(typeof value === 'string' && value ? value : 'ตัวคำนวณเกิดข้อผิดพลาด');
  function release(worker, url) {
    // Cleanup must not prevent settlement, even when a worker has already died.
    try { worker?.terminate(); } catch {}
    if (url) try { URL.revokeObjectURL(url); } catch {}
  }
  function finish(job, error = null, result = null) {
    if (job.settled) return;
    job.settled = true;
    if (active === job) active = null;
    release(job.worker, job.url);
    if (result !== null) job.resolve(result); else job.reject(asError(error));
  }
  function cancel() {
    generation++;
    if (!active) return;
    finish(active, abort());
  }
  async function run(input) {
    cancel();
    const token = generation, project = normalizeAdvancedProject(input), hash = await advancedProjectHash(project);
    if (generation !== token) throw abort();
    return new Promise((resolve, reject) => {
      let worker, url;
      try {
        if (typeof globalThis.__GEOTECH_WORKER__ === 'string') {
          url = URL.createObjectURL(new Blob([globalThis.__GEOTECH_WORKER__], { type: 'text/javascript' }));
          worker = new Worker(url);
        } else worker = new Worker(new URL('./advanced-worker.mjs', import.meta.url), { type: 'module' });
      } catch (error) { release(worker, url); reject(asError(error)); return; }
      const job = { worker, url, resolve, reject, token, settled: false }; active = job;
      const current = () => active === job && generation === token && !job.settled;
      try {
        worker.onmessage = event => {
          if (!current()) return;
          try {
            const data = event?.data;
            if (!record(data) || typeof data.type !== 'string') throw new Error('รูปแบบข้อความจากตัวคำนวณไม่ถูกต้อง');
            if (data.type === 'progress') {
              const progress = data.progress;
              if (!record(progress) || typeof progress.message !== 'string' || !Number.isFinite(progress.percent) || progress.percent < 0 || progress.percent > 100) throw new Error('ข้อมูลความก้าวหน้าจากตัวคำนวณไม่ถูกต้อง');
              onProgress(progress);
              return;
            }
            if (data.type === 'error') throw new Error(typeof data.message === 'string' && data.message ? data.message : 'คำนวณไม่สำเร็จ');
            if (data.type !== 'result' || !record(data.result)) throw new Error('รูปแบบผลลัพธ์จากตัวคำนวณไม่ถูกต้อง');
            const payload = data.result;
            // Never disguise a stale or incompatible worker by stamping the
            // requested engine version over the version actually used.
            if (payload.engineVersion !== ADVANCED_ENGINE_VERSION) throw new Error(`รุ่นตัวคำนวณไม่ตรงกัน ต้องเป็น ${ADVANCED_ENGINE_VERSION}`);
            if (payload.assumptions !== undefined && (!Array.isArray(payload.assumptions) || !payload.assumptions.every(item => typeof item === 'string'))) throw new Error('สมมติฐานในผลลัพธ์มีรูปแบบไม่ถูกต้อง');
            const result = { ...payload, schemaVersion: ADVANCED_RESULT_SCHEMA, engineVersion: payload.engineVersion, project, projectHash: hash, createdAt: new Date().toISOString(), sources: ADVANCED_SOURCES,
              assumptions: [...new Set([...advancedWarnings(project), ...(payload.assumptions || [])])] };
            if (!advancedResultsMatch(project, result)) throw new Error('ผลไม่ครบหรือสมการยังไม่ลู่เข้าตามเกณฑ์ กรุณาตรวจ mesh/ค่าดิน/จำนวน iteration');
            finish(job, null, result);
          } catch (error) { finish(job, error); }
        };
        worker.onerror = event => { if (current()) finish(job, new Error(typeof event?.message === 'string' && event.message ? event.message : 'เริ่มตัวคำนวณไม่สำเร็จ')); };
        worker.onmessageerror = () => { if (current()) finish(job, new Error('อ่านผลจากตัวคำนวณไม่สำเร็จ')); };
        worker.postMessage({ project });
      } catch (error) { finish(job, error); }
    });
  }
  return { run, cancel };
}
