import { createDefaultProject, normalizeProject, projectKey, ENGINE_VERSION, RESULT_SCHEMA } from './project.mjs';
import { REVIEW_DEFAULTS, REVIEW_FIELDS, calculateReview } from './review-calcs.mjs';

export const REVIEW_VERSION = '0.3.0';
export const STANDARD_GRAVITY = 9.80665;

/** This explicit adapter is shared by the UI, answers and report freshness gate. */
export function createReviewProject(inputs = REVIEW_DEFAULTS, { mesh = 'standard' } = {}) {
  for (const field of REVIEW_FIELDS) {
    if (typeof inputs?.[field.key] !== 'number' || !Number.isFinite(inputs[field.key])) {
      throw new Error(`ข้อมูล ${field.label} ไม่ครบหรือไม่ใช่ตัวเลข`);
    }
  }
  const review = calculateReview(inputs);
  if (review.errors?.length) throw new Error(review.errors.map(error => error.message || String(error)).join('\n'));
  const p = createDefaultProject();
  p.name = 'S6006 · การศึกษาประกอบการตรวจรายการคำนวณ';
  for (const key of ['crestElevation', 'toeElevation', 'slopeHV', 'rockThickness', 'segmentLength']) {
    p.geometry[key] = inputs[key];
  }
  // Keep the original numerical-domain assumption fixed. An oversize load is
  // rejected by normalizeProject rather than silently changing the domain.
  p.loads.surcharge = inputs.surchargeTonne * STANDARD_GRAVITY;
  p.loads.surchargeWidth = inputs.loadWidth;
  p.loads.surchargeLength = inputs.loadLength;
  p.water.gammaW = inputs.gammaW;
  p.analysis.mesh = mesh;
  p.basis.notes = 'ความเข้มแรงกดเริ่มจาก 1 tf/m² ตามรายการคำนวณหน้า 1 แปลงด้วย gₙ=9.80665 m/s²; แปลงโหลดขนาดจำกัด ระยะร่นและขอบเขต 3D เป็นสมมติฐานเพิ่ม ไม่ใช่การรัน Slope/W เดิมซ้ำ ค่าดิน E, ν, c′, φ′ และน้ำหนักจำเพาะเป็นค่าทดลองของดินเนื้อเดียว ระดับน้ำในดินเป็น prescribed head';
  p.scenarios = [
    { id: 'current', label: 'ค่าที่กำลังตรวจ', riverLevel: inputs.riverLevel, groundwaterLevel: inputs.groundwaterLevel },
    { id: 'high', label: 'น้ำสูง · สมมติน้ำในดินเท่ากัน', riverLevel: 99.1, groundwaterLevel: 99.1 },
    { id: 'low', label: 'น้ำต่ำ · สมมติน้ำในดินเท่ากัน', riverLevel: 87.4, groundwaterLevel: 87.4 },
    { id: 'drawdown', label: 'ลดน้ำภายนอก · คงน้ำในดินสูง', riverLevel: 87.4, groundwaterLevel: 99.1 },
  ];
  return normalizeProject(p);
}

/** Reject stale, partial and nonconvergent output at every presentation boundary. */
export function resultsMatchReview(review, result) {
  if (!review?.inputs || review.errors?.length || !result?.project || !Array.isArray(result.cases)) return false;
  try {
    const expected = createReviewProject(review.inputs, { mesh: result.project.analysis?.mesh });
    if (projectKey(expected) !== projectKey(result.project)) return false;
    if (result.engineVersion !== ENGINE_VERSION || result.schemaVersion !== RESULT_SCHEMA || !/^[a-f0-9]{64}$/.test(result.projectHash || '')) return false;
    const converged = solver => solver?.converged === true && Number.isFinite(solver.relativeResidual) &&
      solver.relativeResidual >= 0 && solver.relativeResidual <= expected.analysis.tolerance;
    if (!converged(result.reference?.solver)) return false;
    if (result.cases.length !== expected.scenarios.length) return false;
    return expected.scenarios.every((scenario, index) => {
      const c = result.cases[index];
      return c?.id === scenario.id && c.riverLevel === scenario.riverLevel &&
        c.groundwaterLevel === scenario.groundwaterLevel && converged(c.solver) &&
        Number.isFinite(c.summary?.maxDisplacementMm) && c.summary.maxDisplacementMm >= 0;
    });
  } catch { return false; }
}
