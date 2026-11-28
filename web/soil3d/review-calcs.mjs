/**
 * S6006 calculation review. This is an auditable arithmetic/diagnostic register,
 * not a reimplementation of the original Slope/W analysis or a design approval.
 * All outputs use SI; source tonne-force conversions use standard g_n exactly.
 */
export const STANDARD_GRAVITY = 9.80665;
export const UNIT_REFERENCE = 'https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b9';
export const REVIEW_DEFAULTS = Object.freeze({
  crestElevation: 101, toeElevation: 88, slopeHV: 2.5, rockThickness: 0.5,
  segmentLength: 20, riverLevel: 97.3, groundwaterLevel: 97.3, gammaW: 9.81,
  surchargeTonne: 1, loadWidth: 6, loadLength: 8,
});

export const REVIEW_FIELDS = Object.freeze([
  { key: 'crestElevation', label: 'ระดับสันทั่วไป', unit: 'm', min: -100, max: 1000, step: 0.1, group: 'รูปตัด', sourceIds: ['drawing-section'], basis: 'ระดับสมมติจาก SD-02; ไม่ใช่ทุกสถานี' },
  { key: 'toeElevation', label: 'ระดับสันตีนหิน', unit: 'm', min: -100, max: 1000, step: 0.1, group: 'รูปตัด', sourceIds: ['drawing-section'], basis: 'สันตีนหิน ไม่ใช่ฐานล่าง FEM' },
  { key: 'slopeHV', label: 'ความลาด H : 1V', unit: 'H/V', min: 0.25, max: 10, step: 0.1, group: 'รูปตัด', sourceIds: ['drawing-section'], basis: 'อัตราส่วนแนวราบต่อแนวดิ่ง' },
  { key: 'rockThickness', label: 'ความหนาหินตั้งฉากลาด', unit: 'm', min: 0, max: 3, step: 0.05, group: 'รูปตัด', sourceIds: ['drawing-section'], basis: 'เฉพาะแผ่นหินบนลาด' },
  { key: 'segmentLength', label: 'ช่วงตามแนวตลิ่งที่ทดลอง', unit: 'm', min: 1, max: 200, step: 1, group: 'รูปตัด', sourceIds: [], basis: 'สมมติช่วงตัวแทน ไม่ใช่ความยาวทั้งโครงการ' },
  { key: 'riverLevel', label: 'ระดับน้ำแม่น้ำ', unit: 'm', min: -100, max: 1000, step: 0.1, group: 'น้ำ', sourceIds: ['drawing-water'], basis: 'ค่าเริ่มต้นจากแบบ; ระดับสมมติเดียวกับรูปตัด' },
  { key: 'groundwaterLevel', label: 'ระดับ head ในดินที่สมมติ', unit: 'm', min: -100, max: 1000, step: 0.1, group: 'น้ำ', sourceIds: ['drawing-water'], basis: 'สมมติ hydrostatic head ไม่ใช่ผลวัด piezometer' },
  { key: 'gammaW', label: 'น้ำหนักจำเพาะน้ำ', unit: 'kN/m³', min: 9, max: 11, step: 0.01, group: 'น้ำ', sourceIds: [], basis: 'ค่าที่กำหนดในการทดลอง; แยกจาก g_n สำหรับแปลงหน่วย' },
  { key: 'surchargeTonne', label: 'Surcharge', unit: 'tf/m²', min: 0, max: 10, step: 0.1, group: 'โหลด', sourceIds: ['calc-loads'], basis: 'หน้า 1 พิมพ์ 1.0 ตัน/ม²; ตีความเป็น tonne-force ในการแปลงนี้' },
  { key: 'loadWidth', label: 'ความกว้างพื้นที่โหลดสมมติ', unit: 'm', min: 0.1, max: 100, step: 0.5, group: 'โหลด', sourceIds: [], basis: 'ขอบเขตพื้นที่โหลดที่ทดลอง ไม่ได้ถอดจากรายการคำนวณ' },
  { key: 'loadLength', label: 'ความยาวพื้นที่โหลดสมมติ', unit: 'm', min: 0.1, max: 200, step: 0.5, group: 'โหลด', sourceIds: [], basis: 'ขอบเขตพื้นที่โหลดที่ทดลอง ไม่ได้ถอดจากรายการคำนวณ' },
].map(field => Object.freeze(field)));

const FS_CASES = Object.freeze([
  { id: 'existing', title: 'ตลิ่งเดิม', reported: 3.378, criterion: 1.3, sourceId: 'calc-fs-existing' },
  { id: 'revetment', title: 'ลาดเรียงหินพร้อมทางเท้า', reported: 2.588, criterion: 1.5, sourceId: 'calc-fs-revetment' },
  { id: 'drawdown', title: 'Rapid drawdown', reported: 2.164, criterion: 1.3, sourceId: 'calc-fs-drawdown' },
]);

const finite = value => typeof value === 'number' && Number.isFinite(value);
const n = (value, digits = 6) => finite(value) ? Number(value.toFixed(digits)).toString() : '—';

/** Exact integration of hydrostatic pressure on a finite planar slope, per m of bank.
 * y runs upward from the toe. The exposed slope rises toward land (H:V = m:1).
 * The returned vertical component is downward-positive. Dry resultants are zero;
 * their centre of pressure is undefined (null), never a fabricated toe position.
 */
export function hydrostaticFace({ toeElevation, crestElevation, slopeHV, waterLevel, gammaW }) {
  if (![toeElevation, crestElevation, slopeHV, waterLevel, gammaW].every(finite)
    || crestElevation <= toeElevation || slopeHV <= 0 || gammaW <= 0) {
    throw new TypeError('Hydrostatic face needs finite elevations, positive height, slope and γw.');
  }
  const height = crestElevation - toeElevation;
  const headAtToe = Math.max(0, waterLevel - toeElevation);
  const wetHeight = Math.min(headAtToe, height);
  const integral = headAtToe * wetHeight - wetHeight ** 2 / 2;
  const firstMoment = headAtToe * wetHeight ** 2 / 2 - wetHeight ** 3 / 3;
  const horizontal = gammaW * integral;
  const verticalDown = slopeHV * horizontal;
  return {
    headAtToe, wetHeight, pressureAtToe: gammaW * headAtToe,
    horizontal, verticalDown, normal: Math.hypot(horizontal, verticalDown),
    centreAboveToe: integral > 0 ? firstMoment / integral : null,
    momentHorizontalAboutToe: gammaW * firstMoment,
  };
}

/** Strict numeric input check. A supplied null, blank string, NaN or unknown key
 * is never silently converted to zero or replaced by a source/default value. */
export function validateReviewInputs(overrides = {}) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return [{ key: '*', message: 'ข้อมูลทดลองต้องเป็น object ของตัวเลข' }];
  }
  const errors = [];
  const fields = new Map(REVIEW_FIELDS.map(field => [field.key, field]));
  for (const [key, value] of Object.entries(overrides)) {
    const field = fields.get(key);
    if (!field) errors.push({ key, message: `ไม่รองรับตัวแปร ${key}` });
    else if (!finite(value) || value < field.min || value > field.max) errors.push({ key, message: `${field.label} ต้องเป็นตัวเลข ${field.min}–${field.max} ${field.unit}` });
  }
  const p = { ...REVIEW_DEFAULTS, ...overrides };
  if (finite(p.crestElevation) && finite(p.toeElevation) && (p.crestElevation <= p.toeElevation || p.crestElevation - p.toeElevation > 100)) {
    errors.push({ key: 'crestElevation', message: 'สันต้องสูงกว่าตีน และความสูงลาดต้องไม่เกิน 100 m' });
    errors.push({ key: 'toeElevation', message: 'สันต้องสูงกว่าตีน และความสูงลาดต้องไม่เกิน 100 m' });
  }
  if (finite(p.loadLength) && finite(p.segmentLength) && p.loadLength > p.segmentLength) errors.push({ key: 'loadLength', message: 'ความยาวโหลดต้องไม่เกินช่วงตามแนวตลิ่งที่ทดลอง' });
  return errors;
}

/** Dependency-aware arithmetic register. Source-only items remain available even
 * when a scenario field is invalid. No returned item is a design PASS/FAIL. */
export function calculateReview(overrides = {}) {
  const errors = validateReviewInputs(overrides);
  const inputs = { ...REVIEW_DEFAULTS, ...(overrides && typeof overrides === 'object' && !Array.isArray(overrides) ? overrides : {}) };
  const invalid = new Set(errors.map(error => error.key));
  const items = [];
  const add = spec => {
    const item = { precision: 4, sourceValue: null, difference: null, assumptions: [], sourceIds: [], dependencies: [], basis: 'independent-diagnostic', status: 'independent', ...spec };
    const affected = invalid.has('*') || item.dependencies.some(key => invalid.has(key));
    if (affected) {
      item.status = 'blocked'; item.value = null;
      item.substitution = 'งดคำนวณ: ค่าตัวแปรที่เกี่ยวข้องไม่ถูกต้อง';
      item.explanation = errors.filter(error => invalid.has('*') || item.dependencies.includes(error.key)).map(error => error.message).join(' · ');
    } else if (item.status !== 'blocked' && !finite(item.value)) {
      item.status = 'blocked'; item.value = null;
      item.explanation = 'ผลคำนวณไม่เป็นจำนวนจำกัด จึงไม่แสดงเป็นผลยืนยัน';
    }
    if (item.status !== 'blocked' && ['source-derived', 'source-unit-conversion'].includes(item.basis)) {
      const changed = item.dependencies.filter(key => inputs[key] !== REVIEW_DEFAULTS[key]);
      if (changed.length) {
        item.basis = 'modified-source-scenario';
        const details = changed.map(key => {
          const field = REVIEW_FIELDS.find(entry => entry.key === key);
          return `${field.label}: ${n(REVIEW_DEFAULTS[key])} → ${n(inputs[key])} ${field.unit}`;
        });
        item.assumptions = [...item.assumptions, `แก้ไขจากค่าเริ่มต้น (${details.join('; ')}); ผลนี้ใช้ค่าทดลองที่แก้แล้ว ไม่ใช่ค่าที่ถอดตรงจากต้นฉบับ`];
      }
    }
    items.push(item);
  };
  // Use a numeric working copy after recording the original input. Invalid JS
  // primitives (including bigint/symbol) must block, not throw during arithmetic.
  const p = Object.fromEntries(REVIEW_FIELDS.map(({ key }) => [key, finite(inputs[key]) ? inputs[key] : NaN]));
  const geomDeps = ['crestElevation', 'toeElevation', 'slopeHV'];
  const height = finite(p.crestElevation) && finite(p.toeElevation) ? p.crestElevation - p.toeElevation : NaN;
  const run = height * p.slopeHV;
  const length = Math.hypot(height, run);
  const angle = Math.atan2(1, p.slopeHV) * 180 / Math.PI;
  const geometryAssumptions = ['รูปตัดลาดตรงตาม SD-02 ใช้ระดับสมมติเดียวกัน', 'สถานีจริงอาจมีระดับสัน/ดินเดิมต่างจากรูปตัดทั่วไป'];
  add({ id: 'geometry-height', title: 'ความสูงลาดทั่วไป', group: 'รูปตัดและปริมาณ', formula: 'H = zcrest − ztoe', substitution: `${n(p.crestElevation)} − ${n(p.toeElevation)}`, value: height, unit: 'm', dependencies: geomDeps.slice(0, 2), sourceIds: ['drawing-section'], basis: 'source-derived', assumptions: geometryAssumptions, explanation: 'ผลต่างระดับสันและสันตีนหิน ไม่ใช่ความลึกฐาน FEM' });
  add({ id: 'geometry-run', title: 'ระยะลาดในแนวราบ', group: 'รูปตัดและปริมาณ', formula: 'R = H × m; m = H/V', substitution: `${n(height)} × ${n(p.slopeHV)}`, value: run, unit: 'm', dependencies: geomDeps, sourceIds: ['drawing-section'], basis: 'source-derived', assumptions: geometryAssumptions, explanation: 'ใช้ตรวจสเกลรูปตัดก่อนสร้างโมเดล' });
  add({ id: 'geometry-length', title: 'ความยาวผิวลาด', group: 'รูปตัดและปริมาณ', formula: 'Ls = √(H² + R²)', substitution: `√(${n(height)}² + ${n(run)}²)`, value: length, unit: 'm', dependencies: geomDeps, sourceIds: ['drawing-section'], basis: 'source-derived', assumptions: geometryAssumptions, explanation: 'ค่าตั้งต้นให้พื้นที่ผิวลาดเท่ากันเชิงตัวเลขในหน่วย m² ต่อความยาวตลิ่ง 1 m' });
  add({ id: 'geometry-angle', title: 'มุมลาดกับแนวราบ', group: 'รูปตัดและปริมาณ', formula: 'α = atan(1/m)', substitution: `atan(1/${n(p.slopeHV)}) × 180/π`, value: angle, unit: '°', dependencies: ['slopeHV'], sourceIds: ['drawing-section'], basis: 'source-derived', assumptions: geometryAssumptions, explanation: 'ความลาด 2.5H:1V ให้มุมประมาณ 21.80° ไม่ใช่ 2.5°' });
  add({ id: 'rock-volume', title: 'ปริมาตรแผ่นหินบนลาดในช่วงทดลอง', group: 'รูปตัดและปริมาณ', formula: 'Vrock = Ls × tnormal × Lbank', substitution: `${n(length)} × ${n(p.rockThickness)} × ${n(p.segmentLength)}`, value: length * p.rockThickness * p.segmentLength, unit: 'm³', dependencies: [...geomDeps, 'rockThickness', 'segmentLength'], sourceIds: ['drawing-section'], assumptions: ['แผ่นหินหนาคงที่ตั้งฉากผิวลาด', 'ไม่รวมตีนหิน ทางเดิน ส่วนเปลี่ยนรูป ขอบปลาย และความต่างรายสถานี', 'ช่วงตามแนวตลิ่งเป็นค่าทดลอง ไม่ใช่ BOQ ทั้งโครงการ'], explanation: 'เป็นปริมาณของรูปทรงอุดมคติสำหรับตรวจขนาดโมเดล ไม่ใช่ปริมาณเบิกจ่าย' });
  add({ id: 'rock-weight', title: 'น้ำหนักรวมแผ่นหินต่อความยาวตลิ่ง', group: 'รูปตัดและปริมาณ', formula: 'Wrock = γrock × Ls × tnormal', substitution: `22 × ${n(length)} × ${n(p.rockThickness)}`, value: 22 * length * p.rockThickness, unit: 'kN/m', dependencies: [...geomDeps, 'rockThickness'], sourceIds: ['drawing-section', 'calc-soils'], assumptions: ['ใช้ γrock = 22 kN/m³ ตามตารางหน้า 16', 'เป็นน้ำหนักรวมก่อนหักแรงลอยตัว ไม่ใช่แรงสุทธิใต้น้ำ'], explanation: 'ใช้ตรวจแรงผิวของหินที่ถ่ายทอดลงลาดในโมเดล' });

  const hydroDeps = [...geomDeps, 'riverLevel', 'gammaW'];
  const hydroValid = !invalid.has('*') && !hydroDeps.some(key => invalid.has(key));
  const river = hydroValid ? hydrostaticFace({ ...p, waterLevel: p.riverLevel }) : null;
  const waterAssumptions = ['น้ำหยุดนิ่ง γw คงที่; ผลต่อความยาวตามแนวตลิ่ง 1 m', 'เฉพาะผิวลาดตรงระหว่างสันตีนหินกับสันเขื่อน ไม่รวมผิว toe/bench/ขอบโมเดล', 'ไม่มีแรงกระแสน้ำ คลื่น หรือ seepage/transient'];
  const a = river?.wetHeight, h0 = river?.headAtToe;
  add({ id: 'water-toe-pressure', title: 'แรงดันน้ำแม่น้ำที่ระดับสันตีนหิน', group: 'น้ำและแรงดัน', formula: 'ptoe = γw max(zriver − ztoe, 0)', substitution: `${n(p.gammaW)} × max(${n(p.riverLevel)} − ${n(p.toeElevation)}, 0)`, value: river?.pressureAtToe, unit: 'kPa', dependencies: hydroDeps, sourceIds: ['drawing-water', 'drawing-section'], assumptions: waterAssumptions, explanation: 'แรงดันจุดนี้เป็นศูนย์เมื่อแม่น้ำอยู่ต่ำกว่าสันตีนหิน' });
  add({ id: 'water-horizontal', title: 'องค์ประกอบแรงน้ำแนวราบบนลาด', group: 'น้ำและแรงดัน', formula: 'FH = γw(h₀a − a²/2); a = min(max(zriver−ztoe,0),H)', substitution: `${n(p.gammaW)} × (${n(h0)} × ${n(a)} − ${n(a)}²/2)`, value: river?.horizontal, unit: 'kN/m', dependencies: hydroDeps, sourceIds: ['drawing-water', 'drawing-section'], assumptions: waterAssumptions, explanation: 'อินทิเกรตแรงดันตามความสูงลาดจริง รองรับทั้งแห้ง จมบางส่วน และน้ำสูงกว่าสัน' });
  add({ id: 'water-vertical', title: 'องค์ประกอบแรงน้ำลงบนลาด', group: 'น้ำและแรงดัน', formula: 'FV,down = m × FH', substitution: `${n(p.slopeHV)} × ${n(river?.horizontal)}`, value: river?.verticalDown, unit: 'kN/m', dependencies: hydroDeps, sourceIds: ['drawing-water', 'drawing-section'], assumptions: waterAssumptions, explanation: 'สำหรับลาดที่สูงขึ้นทางฝั่งบก แรงน้ำกดลง มีทิศลงเป็นบวก' });
  add({ id: 'water-normal', title: 'แรงลัพธ์น้ำตั้งฉากผิวลาด', group: 'น้ำและแรงดัน', formula: 'FN = √(FH² + FV²)', substitution: `√(${n(river?.horizontal)}² + ${n(river?.verticalDown)}²)`, value: river?.normal, unit: 'kN/m', dependencies: hydroDeps, sourceIds: ['drawing-water', 'drawing-section'], assumptions: waterAssumptions, explanation: 'ค่าแรงลัพธ์รวมบนผิวลาดที่ระบุ ไม่ใช่แรงต้านเสถียรภาพทั้งหมด' });
  add({ id: 'water-centre', title: 'ระดับจุดกระทำแรงเหนือสันตีนหิน', group: 'น้ำและแรงดัน', formula: 'ycp = (h₀a²/2 − a³/3)/(h₀a − a²/2)', substitution: river?.horizontal > 0 ? `(${n(h0)} × ${n(a)}²/2 − ${n(a)}³/3)/(${n(h0)} × ${n(a)} − ${n(a)}²/2)` : 'ผิวลาดไม่สัมผัสน้ำ: ไม่มีแรงและไม่มีจุดกระทำ', value: river?.centreAboveToe, unit: 'm', status: river && river.horizontal === 0 ? 'blocked' : 'independent', dependencies: hydroDeps, sourceIds: ['drawing-water', 'drawing-section'], assumptions: waterAssumptions, explanation: river?.horizontal === 0 ? 'ไม่กำหนดจุดกระทำเมื่อแรงเป็นศูนย์' : 'เมื่อจมบางส่วน จุดกระทำสูงจากตีนเท่ากับความลึกน้ำที่ตีน/3' });
  const headDeps = [...hydroDeps, 'groundwaterLevel'];
  const ground = !invalid.has('*') && !headDeps.some(key => invalid.has(key)) ? hydrostaticFace({ ...p, waterLevel: p.groundwaterLevel }) : null;
  add({ id: 'water-net-pressure', title: 'ผลต่างแรงดัน head ในดินกับแม่น้ำที่ตีน', group: 'น้ำและแรงดัน', formula: 'Δptoe = γw[max(zground−ztoe,0) − max(zriver−ztoe,0)]', substitution: `${n(p.gammaW)} × [max(${n(p.groundwaterLevel)} − ${n(p.toeElevation)},0) − max(${n(p.riverLevel)} − ${n(p.toeElevation)},0)]`, value: ground && river ? ground.pressureAtToe - river.pressureAtToe : null, unit: 'kPa', dependencies: headDeps, sourceIds: ['drawing-water', 'drawing-section'], assumptions: ['สมมติ head ภายในเป็น hydrostatic โดยผู้ใช้กำหนด', 'ค่าบวกหมายถึง head ภายในให้แรงดันมากกว่าแม่น้ำที่ระดับเดียวกัน', 'ไม่มีเวลา ไม่มี permeability และไม่ใช่ค่าแรงดันส่วนเกินจากผลวิเคราะห์ consolidation'], explanation: 'ตัวชี้วัดผลต่าง head สำหรับอธิบาย drawdown; ไม่ใช่การทำนายแรงดันน้ำภายในจริง' });
  add({ id: 'water-net-horizontal', title: 'ผลต่างอินทิกรัล head บนระนาบตั้งอ้างอิง', group: 'น้ำและแรงดัน', formula: 'ΔFH = γw∫[max(zground−y,0) − max(zriver−y,0)]dy; y∈[ztoe,zcrest]', substitution: `${n(ground?.horizontal)} − ${n(river?.horizontal)}`, value: ground && river ? ground.horizontal - river.horizontal : null, unit: 'kN/m', dependencies: headDeps, sourceIds: ['drawing-water', 'drawing-section'], assumptions: ['เป็นการเปรียบเทียบสอง pressure diagrams บนระนาบตั้งอ้างอิงเดียวกัน', 'ไม่ใช่แรงสุทธิของมวลดิน ไม่ใช่แรงยึดรั้ง และไม่แทนการวิเคราะห์เสถียรภาพ', 'head ภายในเป็นสมมติฐาน ไม่ใช่ piezometer หรือ seepage solution'], explanation: 'ช่วยสาธิตว่าผลของน้ำเพิ่มแบบกำลังสองเมื่อความลึกน้ำเพิ่ม; ไม่ใช้ผลนี้คำนวณ FS ของตลิ่งโดยตรง' });

  const unitAssumptions = ['ตีความ “ตัน” ในรายการแรงเป็น metric tonne-force', 'ใช้ gₙ = 9.80665 m/s² ตามนิยามแปลงหน่วย ไม่ใช้ γw มาคูณแทน'];
  add({ id: 'load-surcharge', title: 'แปลง Surcharge เป็น SI', group: 'โหลดและหน่วย', formula: 'q[kPa] = q[tf/m²] × 9.80665', substitution: `${n(p.surchargeTonne)} × 9.80665`, value: p.surchargeTonne * STANDARD_GRAVITY, unit: 'kPa', precision: 5, dependencies: ['surchargeTonne'], sourceIds: ['calc-loads'], assumptions: unitAssumptions, basis: 'source-unit-conversion', explanation: 'ค่าเริ่มต้น 1.0 ตัน/ม² มาจากรายการคำนวณหน้า 1; การปัดเป็น 10 kPa ต้องแสดงให้เห็น' });
  add({ id: 'load-patch', title: 'แรงรวมบนพื้นที่โหลดที่ทดลอง', group: 'โหลดและหน่วย', formula: 'P = q × b × l', substitution: `${n(p.surchargeTonne * STANDARD_GRAVITY)} × ${n(p.loadWidth)} × ${n(p.loadLength)}`, value: p.surchargeTonne * STANDARD_GRAVITY * p.loadWidth * p.loadLength, unit: 'kN', dependencies: ['surchargeTonne', 'loadWidth', 'loadLength', 'segmentLength'], sourceIds: ['calc-loads'], assumptions: [...unitAssumptions, 'พื้นที่โหลดสี่เหลี่ยม 6×8 m เป็นค่าเริ่มต้นทดลอง ไม่ใช่ footprint ถนนจากแบบ'], explanation: 'ตรวจผลรวมแรงเข้า FEM; การกระจายแรงจริงและตำแหน่งถนนต้องยืนยันกับแบบ' });
  const unitRows = [
    { id: 'unit-concrete', title: 'คอนกรีตเสริมเหล็ก: แปลงน้ำหนักจำเพาะ', value: 2.4, unit: 'kN/m³', source: 'calc-loads' },
    { id: 'unit-rock', title: 'หินเรียง/หินทิ้ง: แปลงน้ำหนักจำเพาะ', value: 2.2, unit: 'kN/m³', source: 'calc-loads' },
    { id: 'unit-sand', title: 'ทรายถม: แปลงน้ำหนักจำเพาะ', value: 2.0, unit: 'kN/m³', source: 'calc-loads' },
    { id: 'unit-fill', title: 'ดินถม: แปลงน้ำหนักจำเพาะ', value: 1.8, unit: 'kN/m³', source: 'calc-loads' },
  ];
  for (const row of unitRows) add({ id: row.id, title: row.title, group: 'โหลดและหน่วย', formula: 'γ[kN/m³] = γ[tf/m³] × 9.80665', substitution: `${row.value} × 9.80665`, value: row.value * STANDARD_GRAVITY, unit: row.unit, precision: 5, sourceIds: [row.source], assumptions: unitAssumptions, basis: 'source-unit-conversion', explanation: 'การแปลงหน่วยของค่าหน้า 1; ไม่แทนที่ตารางดินหน้า 16 โดยอัตโนมัติ' });
  add({ id: 'unit-rock-difference', title: 'หิน: ความต่างระหว่างตารางหน้า 1 กับหน้า 16', group: 'ประเด็นกระทบยอด', formula: 'Δγ = 22 − (2.2 × 9.80665)', substitution: `22 − ${n(2.2 * STANDARD_GRAVITY)}`, value: 22 - 2.2 * STANDARD_GRAVITY, sourceComparison: { documentValue: 22, convertedValue: 2.2 * STANDARD_GRAVITY, difference: 22 - 2.2 * STANDARD_GRAVITY }, unit: 'kN/m³', precision: 5, status: 'discrepancy', sourceIds: ['calc-loads', 'calc-soils'], assumptions: unitAssumptions, basis: 'document-reconciliation', explanation: 'ต่างประมาณ 1.97% ของค่าที่แปลง; อาจเป็นการใช้ g≈10 หรือ convention ของเดิม จึงต้องถามผู้ออกแบบ ไม่สรุปว่าออกแบบผิด' });
  add({ id: 'concrete-strength', title: 'กำลังอัดคอนกรีตทั่วไปที่ระบุ', group: 'โหลดและหน่วย', formula: 'f′c[MPa] = f′c[kgf/cm²] × 0.0980665', substitution: '210 × 0.0980665', value: 210 * STANDARD_GRAVITY / 100, unit: 'MPa', sourceIds: ['calc-material-strengths'], assumptions: ['ใช้ค่าคอนกรีตโครงสร้างอื่น ๆ 210 KSC จากหน้า 3; เสาเข็มและคอนกรีตอัดแรงเป็นคนละรายการ'], basis: 'source-unit-conversion', explanation: 'แปลงหน่วยคุณสมบัติที่ระบุเท่านั้น ยังไม่มีรูปตัด/เหล็ก/แรงออกแบบที่ใช้ตัดสินกำลังรับแรง' });
  add({ id: 'steel-strength', title: 'กำลังครากเหล็ก SD-40 ที่ระบุ', group: 'โหลดและหน่วย', formula: 'fy[MPa] = fy[kgf/cm²] × 0.0980665', substitution: '4000 × 0.0980665', value: 4000 * STANDARD_GRAVITY / 100, unit: 'MPa', sourceIds: ['calc-material-strengths'], assumptions: ['เหล็กข้ออ้อย SD-40 ตามข้อความเดิมหน้า 3', 'เป็นการอ่านฐานการออกแบบเดิม ไม่ใช่การรับรอง compliance มาตรฐานฉบับปัจจุบัน'], basis: 'source-unit-conversion', explanation: '4000 KSC เท่ากับ 392.266 MPa ภายใต้นิยามหน่วย ไม่ใช่ 400 MPa แบบเท่ากันเป๊ะ' });
  add({ id: 'lab-bh8-strength', title: 'BH-8 ST-01: แปลง Qu/2 ที่รายงาน', group: 'ข้อมูลดิน', formula: 'su[kPa] = (Qu/2)[tf/m²] × 9.80665', substitution: '2.30 × 9.80665', value: 2.3 * STANDARD_GRAVITY, unit: 'kPa', precision: 5, sourceIds: ['calc-lab-bh8'], assumptions: ['ตัวอย่าง ST-01 ความลึก 0.00–0.50 m; BH-8 RIVER', 'หัวตารางระบุ UNDRAINED SHEAR STRENGTH / UNCONFINED SHEAR Qu/2', 'ไม่ตีความเป็น effective cohesion c′ และไม่ใช้แทนดินทั้งโครงการ'], basis: 'source-unit-conversion', explanation: 'แถวนี้ไม่ใส่วงเล็บ ต่างจากค่าบางแถวที่หมายเหตุระบุเป็นค่ากะประมาณ' });

  for (const s of FS_CASES) add({ id: `reported-fs-${s.id}`, title: `${s.title}: ส่วนต่าง FS ที่รายงานกับเกณฑ์`, group: 'ตรวจข้อความเดิม', formula: 'margin = FSreported − FScriterion', substitution: `${s.reported} − ${s.criterion}`, value: s.reported - s.criterion, unit: '—', precision: 3, status: 'reproduced', sourceIds: [s.sourceId, 'calc-criteria'], basis: 'document-arithmetic-only', reportedFS: s.reported, criterion: s.criterion, assumptions: ['นำ FS จากเอกสารมาเทียบเกณฑ์ที่เอกสารกำหนด', 'ตรวจซ้ำเฉพาะอสมการ/เลขคณิต ไม่ได้คำนวณ critical slip surface ใหม่'], explanation: `ต้นฉบับรายงาน FS ${s.reported} ≥ ${s.criterion}; ค่านี้ยังไม่ใช่ผลยืนยันจาก Riverbank 3D` });

  const datumRows = [
    { id: 'high', label: 'น้ำสูง', section: 128.16, drawing: 99.1 },
    { id: 'survey', label: 'น้ำสำรวจ', section: 124.01, drawing: 97.3 },
    { id: 'low', label: 'น้ำต่ำ', section: 122.01, drawing: 87.4 },
  ];
  for (const row of datumRows) add({ id: `datum-${row.id}`, title: `${row.label}: รูปตัดหน้า 16 เทียบแบบ ST-01/SD-02`, group: 'ประเด็นกระทบยอด', formula: 'Δz = zsection,p16 − zdrawing', substitution: `${row.section} − ${row.drawing}`, value: row.section - row.drawing, unit: 'm', precision: 2, status: 'discrepancy', sourceIds: ['calc-survey-section', 'drawing-water'], basis: 'document-reconciliation', assumptions: ['หน้า 16 รูปตัด 8 STA. 0+175.00', 'เปรียบเทียบตัวเลขที่พิมพ์ไว้ ยังไม่ถือว่า datum/เหตุการณ์สำรวจตรงกัน'], explanation: 'ผลต่างสามระดับไม่เท่ากัน จึงแปลงด้วย offset เดียวไม่ได้ ต้องยืนยันการจับคู่รูปตัดและชุดระดับกับผู้ออกแบบ' });

  const blocked = [
    { id: 'global-fs', title: 'คำนวณยืนยัน FS รวมของโครงการ', group: 'รายการรอข้อมูล', formula: 'global stability requires a defined model and a verified search/solution', unit: '—', sourceIds: ['calc-fs-existing', 'calc-fs-revetment', 'calc-fs-drawdown', 'calc-soils'], explanation: 'ต้องมี native model หรือข้อมูลครบพอสร้างซ้ำ: รูปตัด/ชั้นดินที่จับคู่แล้ว วิธี strength/drainage, pore-pressure และขั้นตอน drawdown, โหลด, วิธีวิเคราะห์และการค้นหาผิววิบัติ; 3D linear elastic ไม่ให้ global FS' },
    { id: 'riprap-current', title: 'ตรวจความหนาหินต่อแรงกระแสน้ำ', group: 'รายการรอข้อมูล', formula: 'Δm D = 0.035(φ/ψ)(KT Kh/Ks)(ucr²/2g)', unit: 'm', sourceIds: ['hydraulic-formulas', 'drawing-section'], explanation: 'หน้า 2 แสดงสมการ แต่ยังไม่มีชุดค่าที่ใช้ของ ucr, Δm, φ, ψ, KT, Kh, Ks และผลแทนค่า; จึงไม่ยืนยันว่า 0.50 m เพียงพอ' },
    { id: 'riprap-wave', title: 'ตรวจชั้นป้องกันต่อแรงคลื่น', group: 'รายการรอข้อมูล', formula: 'HS/(Δm D) = φ cos α / √ζZ', unit: 'm', sourceIds: ['hydraulic-formulas', 'drawing-section'], explanation: 'หน้า 3 แสดงสมการ แต่ไม่มีชุดคลื่น HS, ζZ และค่าตัวประกอบที่เลือกสำหรับการแทนค่าครบ ต้องยืนยันนิยามตัวแปรจากวิธีอ้างอิงก่อนคำนวณ' },
    { id: 'concrete-member', title: 'ตรวจคอนกรีตเสริมเหล็กรายชิ้นส่วน', group: 'รายการรอข้อมูล', formula: 'design action ≤ member design resistance', unit: '—', sourceIds: ['calc-material-strengths', 'calc-criteria'], explanation: '18 หน้าที่ตรวจมีฐานมาตรฐานและวัสดุ แต่ไม่มีรายการคำนวณ BF1 หรือแรงออกแบบรายชิ้นส่วน ต้องผูกหน้าตัด เหล็กเสริม Mu/Vu/Nu และ load combinations กับแบบก่อนตรวจ' },
    { id: 'effective-soil', title: 'ใช้ค่าดินเหนียวหน้า 16 เป็น c′ ใน FEM', group: 'รายการรอข้อมูล', formula: 'effective-stress parameters require drainage/test interpretation', unit: 'kPa', sourceIds: ['calc-soils', 'calc-lab-bh8'], explanation: 'ตารางมี c=30/90/500 kPa แต่ไม่ได้ระบุว่าเป็น c′; ห้ามย้ายลง effective-stress model โดยอัตโนมัติ และเครื่องหมาย “—” ไม่ใช่ศูนย์ที่ยืนยันแล้ว' },
  ];
  for (const item of blocked) add({ ...item, value: null, status: 'blocked', substitution: 'ยังไม่มีข้อมูลครบสำหรับแทนค่า', basis: 'not-reproduced' });

  const scenarioLevels = [87.4, 92, 97.3, 99.1, 101];
  const scenarios = !invalid.has('*') && ![...geomDeps, 'gammaW'].some(key => invalid.has(key)) ? scenarioLevels.map(level => ({
    riverLevel: level,
    basis: [87.4, 97.3, 99.1].includes(level) ? 'drawing-water' : 'illustrative',
    ...hydrostaticFace({ ...p, waterLevel: level }),
  })) : [];
  const summary = { total: items.length, reproduced: 0, independent: 0, blocked: 0, discrepancy: 0 };
  for (const item of items) summary[item.status] += 1;
  return {
    inputs, items, summary, scenarios, errors,
    warnings: [
      '“ตรวจเลขเดิม” หมายถึงคำนวณส่วนต่าง FS ที่รายงานกับเกณฑ์ซ้ำเท่านั้น ไม่ได้วิเคราะห์ Slope/W ซ้ำ',
      'ผลจากค่าที่แก้ในหน้านี้เป็น scenario สำหรับตรวจสูตร ไม่ได้แก้เอกสารต้นฉบับหรือผล FEM ที่รันไว้',
      'พบชุดระดับน้ำในรูปตัดหน้า 16 ต่างจากแบบ ST-01/SD-02 แบบไม่เป็น offset คงที่ ต้องกระทบยอดก่อนรวมเป็นโมเดลเดียว',
      'ตัวเลขหน่วยใช้ gₙ=9.80665; ค่าตารางที่ต่างจากการแปลงอาจเกิดจากการปัด/นิยาม ต้องยืนยันก่อนปรับฐานออกแบบ',
    ],
  };
}
