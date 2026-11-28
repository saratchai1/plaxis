import { solveAdvancedProject } from './advanced-fem.mjs';
import { normalizeAdvancedProject } from './advanced-project.mjs';

self.onmessage = async ({ data }) => {
  try {
    const project = normalizeAdvancedProject(data.project);
    const result = await solveAdvancedProject(project, { onProgress: progress => self.postMessage({ type: 'progress', progress }) });
    self.postMessage({ type: 'result', result });
  } catch (error) { self.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'คำนวณไม่สำเร็จ' }); }
};
