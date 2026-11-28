/**
 * S6006 material register and editable trial parameters.
 * Source numbers and their interpretation are deliberately separate. In
 * particular the source table's c is never silently promoted to effective c'.
 * Coordinates: X cross-section, Y elevation, Z along bank. Conductivity: m/s.
 */

export const MATERIAL_SOURCE = Object.freeze({
  id: 'calculations',
  title: 'S6006.pdf · ตาราง Soil properties หน้า 16',
  url: 'https://drive.google.com/file/d/1rPYcaPaZLdxwgJ9XuI808WJnzTBlBTnh/view',
  page: 16,
  sha256: '5fe3eaf702d24d090fc51a502d19378b2c60584dde1e0e13669590340a1462f3',
  imageUrl: './evidence/calc-p16.jpg',
});

/** UI metadata. `role` is not a claim that every stored field drives the solver. */
export const MATERIAL_FIELDS = Object.freeze([
  { key: 'E', label: 'Young’s modulus E′', unit: 'kPa', min: 100, max: 1e8, step: 100, role: 'stiffness', description: 'ความแข็งยืดหยุ่นของโครงดิน ใช้ประกอบ stiffness ของ element จริง; ค่าเริ่มต้นเป็นค่าทดลอง' },
  { key: 'nu', label: 'Poisson’s ratio ν′', unit: '–', min: 0.05, max: 0.45, step: 0.01, role: 'stiffness', description: 'ใช้กับ E′ ในสมการยืดหยุ่น ไม่ใช่การเลือก Undrained A/B/C; จำกัดไม่เกิน 0.45 สำหรับตัวแก้สมการรุ่นนี้' },
  { key: 'gammaDry', label: 'γunsat / น้ำหนักเหนือระดับน้ำ', unit: 'kN/m³', min: 10, max: 30, step: 0.1, role: 'weight', description: 'น้ำหนักรวมเหนือระดับน้ำ; ชื่อ JSON gammaDry คงไว้ตามสัญญาข้อมูลเดิม ไม่ใช่ผลทดสอบ dry density' },
  { key: 'gammaSat', label: 'γsat / น้ำหนักอิ่มน้ำ', unit: 'kN/m³', min: 10, max: 35, step: 0.1, role: 'weight', description: 'น้ำหนักรวมใต้ระดับน้ำ ไม่ใช่ submerged unit weight; ตารางเดิมไม่ได้แยก γunsat กับ γsat' },
  { key: 'c', label: 'Effective cohesion c′', unit: 'kPa', min: 0, max: 1000, step: 0.1, role: 'effective-strength', description: 'ใช้เฉพาะการตรวจอัตราการใช้กำลังแบบ effective หลังแก้สมการ elastic; ไม่ใช้สร้าง plastic strain หรือ global FS' },
  { key: 'phi', label: 'Effective friction φ′', unit: '°', min: 0, max: 45, step: 0.5, role: 'effective-strength', description: 'ใช้ร่วมกับ c′ เฉพาะวัสดุ strengthBasis=effective; ช่องขีดในต้นฉบับยังเป็น null' },
  { key: 'su', label: 'Undrained strength su', unit: 'kPa', min: 0, max: 1000, step: 1, role: 'undrained-strength', description: 'ใช้ตัวชี้ τmax/su แยกจาก effective utilization หลังแก้ elastic; ไม่ได้จำลอง undrained response หรือ plastic failure' },
  { key: 'kx', label: 'Conductivity kx', unit: 'm/s', min: 1e-14, max: 1, step: 'any', role: 'inventory', description: 'เก็บค่าแนว X ขวางตลิ่ง ยังไม่ใช้แก้สมการไหลซึม' },
  { key: 'ky', label: 'Conductivity ky · vertical', unit: 'm/s', min: 1e-14, max: 1, step: 'any', role: 'inventory', description: 'แกน Y เป็นแนวดิ่งในโปรแกรมนี้ ยังไม่ใช้แก้สมการไหลซึม' },
  { key: 'kz', label: 'Conductivity kz', unit: 'm/s', min: 1e-14, max: 1, step: 'any', role: 'inventory', description: 'เก็บค่าแนว Z ตามยาวตลิ่ง ยังไม่ใช้แก้สมการไหลซึม' },
  { key: 'K0', label: 'At-rest coefficient K₀', unit: '–', min: 0, max: 3, step: 0.01, role: 'inventory', description: 'ข้อมูลเตรียมโมเดล ยังไม่แทนที่ initial equilibrium แบบ gravity loading ของตัวคำนวณ' },
  { key: 'psi', label: 'Dilatancy ψ', unit: '°', min: 0, max: 30, step: 0.5, role: 'inventory', description: 'เก็บค่ามุมการขยายตัว รุ่นนี้ยังไม่มี plastic flow rule จึงไม่ส่งผลต่อการคำนวณ' },
].map(field => Object.freeze(field)));

const SOURCE_ROWS = [
  { id: 'cl-medium', name: 'CL · Medium', color: '#c7a56a', gamma: 20, sourceC: 30, sourcePhi: null, E: 12000, nu: 0.33, gammaDry: 18, k: 1e-9, K0: 0.65 },
  { id: 'cl-very-stiff', name: 'CL · Very stiff', color: '#af8055', gamma: 21, sourceC: 90, sourcePhi: null, E: 40000, nu: 0.30, gammaDry: 19, k: 3e-10, K0: 0.70 },
  { id: 'cl-hard', name: 'CL · Hard', color: '#765848', gamma: 22, sourceC: 500, sourcePhi: null, E: 150000, nu: 0.28, gammaDry: 20, k: 1e-10, K0: 0.80 },
  { id: 'sand-fill', name: 'Sand · Filled', color: '#decf97', gamma: 20, sourceC: null, sourcePhi: 32, E: 30000, nu: 0.28, gammaDry: 18, k: 5e-5 },
  { id: 'riprap', name: 'Rip-rap', color: '#758b8e', gamma: 22, sourceC: null, sourcePhi: 36, E: 80000, nu: 0.25, gammaDry: 20, k: 1e-2 },
];

const assumed = (note, extra = {}) => ({ kind: 'assumed', source: null, page: null, note, ...extra });
const fromTable = (note, sourceValue) => assumed(note, { source: MATERIAL_SOURCE.url, page: MATERIAL_SOURCE.page, sourceValue });
const copy = value => JSON.parse(JSON.stringify(value));

function sourcePreset(row) {
  const clay = row.sourceC !== null;
  const material = {
    id: row.id, name: row.name, color: row.color, constitutiveModel: 'linear-elastic',
    E: row.E, nu: row.nu, gammaDry: row.gammaDry, gammaSat: row.gamma,
    c: 0, phi: clay ? 0 : row.sourcePhi,
    strengthBasis: clay ? 'undrained' : 'effective',
    su: clay ? row.sourceC : 0,
    kx: clay ? row.k * 2 : row.id === 'sand-fill' ? row.k * 2 : row.k,
    ky: row.k,
    kz: clay ? row.k * 2 : row.id === 'sand-fill' ? row.k * 2 : row.k,
    K0: clay ? row.K0 : 1 - Math.sin(row.sourcePhi * Math.PI / 180),
    psi: 0,
    sourceValues: {
      gamma: row.gamma, c: row.sourceC, phi: row.sourcePhi,
      gammaUnit: 'kN/m³', cUnit: 'kPa', phiUnit: '°',
      stressBasis: 'unspecified', gammaState: 'unspecified',
      documentId: MATERIAL_SOURCE.id, page: MATERIAL_SOURCE.page,
      url: MATERIAL_SOURCE.url, sha256: MATERIAL_SOURCE.sha256,
    },
    provenance: {},
  };
  material.provenance.E = assumed(`E′=${row.E} kPa เป็นค่าทดลองเพื่อรัน FEM ไม่ใช่ค่าจากผลทดสอบ และไม่ได้คำนวณจาก c หรือ SPT`);
  material.provenance.nu = assumed(`ν′=${row.nu} เป็นค่าทดลองของโครงดิน ไม่มี ν′ ในตารางหน้า 16`);
  material.provenance.gammaDry = assumed(`γunsat=${row.gammaDry} kN/m³ เป็นค่าทดลอง; ตารางหน้า 16 ให้ γ ค่าเดียวโดยไม่แยกสภาวะน้ำ`);
  material.provenance.gammaSat = fromTable(`นำตัวเลข γ=${row.gamma} จากหน้า 16 มาใช้เป็น γsat เพื่อทดลอง; การกำหนดว่าเป็น saturated เป็นสมมติฐานเพิ่มเติม`, row.gamma);
  material.provenance.strengthBasis = fromTable(clay
    ? 'จัดเก็บเป็นกลุ่มกำลังแบบ undrained เพื่อหลีกเลี่ยงการตีความ c เป็น c′; ยังต้องให้ผู้ออกแบบยืนยัน และตัวคำนวณยังเป็น effective elastic พร้อม prescribed pore pressure'
    : 'ทดลองใช้มุมเสียดทานในฐาน effective; ตารางหน้า 16 ไม่ได้ระบุ drainage/stress basis ครบถ้วน', clay ? row.sourceC : row.sourcePhi);
  material.provenance.c = clay
    ? assumed('ช่อง c′ ไม่ใช้งานในชุด strengthBasis=undrained; ค่า 0 เป็น placeholder ภายในโปรแกรม ไม่ใช่ผลทดสอบหรือการแปลง c ต้นฉบับเป็น c′')
    : fromTable('สมมติ c′=0 สำหรับทดลองวัสดุเม็ด; ขีดในตารางต้นฉบับยังคงเป็น null ไม่ได้ตีความว่าต้นฉบับระบุศูนย์', null);
  material.provenance.phi = clay
    ? fromTable('ช่อง φ′ ไม่ใช้งานในชุด strengthBasis=undrained; placeholder 0 ไม่ได้เปลี่ยนขีดในต้นฉบับเป็นผลทดสอบ φ=0', null)
    : fromTable(`ตัวเลข φ=${row.sourcePhi}° จากหน้า 16; การใช้เป็น effective φ′ เป็นสมมติฐานจนกว่าจะยืนยันฐานการวิเคราะห์`, row.sourcePhi);
  material.provenance.su = clay
    ? fromTable(`ทดลองจับคู่ c=${row.sourceC} kPa ของหน้า 16 ไว้ในช่อง su เพื่อคัดกรอง τmax/su หลังวิเคราะห์ elastic; ไม่ใช่หลักฐานว่าตารางเดิมระบุ su และไม่ได้ใช้สร้าง undrained constitutive response`, row.sourceC)
    : assumed('su ไม่ใช้งานในชุด effective; ค่า 0 เป็น placeholder สำหรับทะเบียน ไม่ใช่ผลทดสอบ');
  for (const key of ['kx', 'ky', 'kz']) material.provenance[key] = assumed('ค่าการซึมผ่านสมมติ หน่วย m/s; ใช้เตรียมทะเบียนเท่านั้น ยังไม่มีสมการไหลซึม/การยุบตัวตามเวลา');
  material.provenance.K0 = clay
    ? assumed('K₀ ทดลอง ไม่ได้อนุมานจาก c หรือ OCR; เก็บไว้ในทะเบียน ยังไม่ใช้สร้าง initial stress')
    : { kind: 'derived', source: 'https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0107800', page: null,
      formula: 'K0 = 1 - sin(phi * pi / 180)', note: 'คำนวณตาม Jaky จาก φ′ ที่ยังเป็นสมมติฐานการตีความ ใช้แสดงในทะเบียนเท่านั้น ไม่ใช่ initial stress ของลาดที่แก้สมการจริง' };
  material.provenance.psi = assumed('ψ=0° เป็นค่าทดลอง ไม่มี plastic flow rule ในรุ่นนี้ จึงยังไม่ใช้คำนวณ');
  return material;
}

function trialClay() {
  const trial = {
    id: 'clay-effective-trial', name: 'Clay · effective trial', color: '#9b8aaf', constitutiveModel: 'linear-elastic',
    E: 20000, nu: 0.30, gammaDry: 18, gammaSat: 20,
    c: 5, phi: 25, strengthBasis: 'effective', su: 0,
    kx: 2e-9, ky: 1e-9, kz: 2e-9, K0: 0.60, psi: 0,
    sourceValues: { gamma: null, c: null, phi: null, gammaUnit: 'kN/m³', cUnit: 'kPa', phiUnit: '°', stressBasis: 'no-project-source', gammaState: 'no-project-source', documentId: null, page: null, url: null, sha256: null },
    provenance: {},
  };
  for (const { key } of MATERIAL_FIELDS) trial.provenance[key] = assumed('ชุดดินสมมติแยกต่างหากสำหรับทดลองความไวของแบบจำลอง ไม่มีพารามิเตอร์ชุดนี้ในรายงาน S6006');
  trial.provenance.su = assumed('su ไม่ใช้งานสำหรับชุด effective; ค่า 0 เป็น placeholder');
  trial.provenance.strengthBasis = assumed('เลือก effective สำหรับการตรวจ Mohr–Coulomb เฉพาะ element หลังวิเคราะห์ elastic; ไม่ใช่กำลังดินโครงการที่สอบเทียบแล้ว');
  return trial;
}

const PRESETS = [...SOURCE_ROWS.map(sourcePreset), trialClay()];

/** Every call returns independent data, suitable for project JSON and editing. */
export function createMaterialLibrary() { return copy(PRESETS); }

export function materialFieldUsage(material, key) {
  if (['E', 'nu', 'gammaDry', 'gammaSat'].includes(key)) return 'equilibrium';
  if (['c', 'phi'].includes(key) && material?.strengthBasis === 'effective') return 'screening';
  if (key === 'su' && material?.strengthBasis === 'undrained') return 'screening';
  return 'stored';
}

/**
 * Provenance is checked against the canonical preset, not trusted from imported
 * text. Editing a source-linked preset never keeps an unchanged-source badge.
 */
export function getMaterialFieldProvenance(material, key) {
  const preset = PRESETS.find(item => item.id === material?.id);
  const dependenciesUnchanged = !preset ||
    ((key !== 'c' && key !== 'phi' || material.strengthBasis === preset.strengthBasis) &&
    (key !== 'K0' || preset.provenance.K0?.kind !== 'derived' || material.phi === preset.phi));
  if (preset && Object.is(material[key], preset[key]) && dependenciesUnchanged) {
    return copy(preset.provenance[key] || assumed('ข้อมูลประกอบชุดเริ่มต้น'));
  }
  return {
    kind: 'user', source: null, page: null,
    note: preset ? 'ผู้ใช้แก้ไขจากชุดเริ่มต้น ต้องบันทึกเอกสาร/เหตุผลก่อนใช้เป็นฐานออกแบบ' : 'วัสดุที่ผู้ใช้กำหนด โปรแกรมยังไม่ยืนยันแหล่งข้อมูล',
    ...(preset && key in preset ? { presetValue: copy(preset[key]) } : {}),
  };
}

/** Return a fresh edited material; callers still validate the complete project. */
export function markMaterialFieldEdited(material, key, value) {
  const allowed = new Set([...MATERIAL_FIELDS.map(field => field.key), 'strengthBasis', 'name', 'color']);
  if (!allowed.has(key)) throw new Error(`Unsupported material field: ${key}`);
  const edited = { ...copy(material), [key]: value };
  edited.provenance = { ...(edited.provenance || {}), [key]: getMaterialFieldProvenance(edited, key) };
  return edited;
}

export function materialEvidenceSummary(material) {
  const fields = MATERIAL_FIELDS.map(field => ({ ...field, value: material[field.key], usage: materialFieldUsage(material, field.key), provenance: getMaterialFieldProvenance(material, field.key) }));
  return { id: material.id, name: material.name, sourceValues: copy(PRESETS.find(item => item.id === material.id)?.sourceValues || {}), fields };
}
