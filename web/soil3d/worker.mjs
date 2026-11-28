import { solveProject } from './fem.mjs';
import { normalizeProject } from './project.mjs';

self.onmessage = async ({ data }) => {
  try {
    const project = normalizeProject(data.project);
    const result = await solveProject(project, { onProgress: progress => self.postMessage({ type: 'progress', progress }) });
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : 'คำนวณไม่สำเร็จ' });
  }
};
