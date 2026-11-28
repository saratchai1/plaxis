import { createMaterialLibrary, MATERIAL_FIELDS, getMaterialFieldProvenance } from './material-library.mjs';

export const ADVANCED_VERSION = '0.4.0';
export const ADVANCED_SCHEMA = 'riverbank-geotechnical/1';
export const ADVANCED_RESULT_SCHEMA = 'riverbank-geotechnical-result/1';
export const ADVANCED_ENGINE_VERSION = '0.4.0';
export const ADVANCED_SOURCES = Object.freeze({
  calculation: { title: 'S6006.pdf', page: 16, url: 'https://drive.google.com/file/d/1rPYcaPaZLdxwgJ9XuI808WJnzTBlBTnh/view', sha256: '5fe3eaf702d24d090fc51a502d19378b2c60584dde1e0e13669590340a1462f3' },
  drawing: { title: '_S6006.pdf · SD-02', page: 36, url: 'https://drive.google.com/file/d/1_4xSWK7Z0dGNkIuleaWB-cOOiFb7Hngc/view', sha256: 'e2a2c992ffd965c9d15ac5cd553191202c5b2fc855b14f6ab33577e9271b3c8e' },
});

const NUMERIC_GROUPS = {
  geometry: {
    toeElevation: [-1000, 10000], crestElevation: [-1000, 10000], slopeHV: [0.5, 8],
    riverBench: [2, 100], crestWidth: [2, 100], foundationDepth: [2, 100], segmentLength: [2, 200],
    rockThickness: [0, 3], sandThickness: [0, 5], toeEmbedment: [0, 10],
  },
  loads: { surcharge: [0, 500], surchargeWidth: [0.1, 100], surchargeOffset: [0, 100], surchargeLength: [0.1, 200], rockUnitWeight: [10, 35] },
  water: { gammaW: [9, 11], referenceRiver: [-1100, 10100], referenceGround: [-1100, 10100] },
};
const MATERIAL_NUMBERS = ['E', 'nu', 'gammaDry', 'gammaSat', 'c', 'phi', 'su', 'kx', 'ky', 'kz', 'K0', 'psi'];
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,59}$/;
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
const numberIn = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const textIn = (v, max) => typeof v === 'string' && !!v.trim() && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v);

/** Ready-to-run values are explicit trial assumptions, not a borehole model. */
export function createAdvancedProject() {
  return {
    schemaVersion: ADVANCED_SCHEMA,
    name: 'S6006 · บ้านแดนเมือง · Layered study',
    geometry: { toeElevation: 88, crestElevation: 101, slopeHV: 2.5, riverBench: 12, crestWidth: 14, foundationDepth: 10, segmentLength: 20, rockThickness: 0.5, sandThickness: 1, toeEmbedment: 2 },
    loads: { surcharge: 9.80665, surchargeWidth: 6, surchargeOffset: 2, surchargeLength: 8, rockUnitWeight: 22 },
    water: { gammaW: 9.81, referenceRiver: 97.3, referenceGround: 97.3 },
    initial: { rockFactor: 0, surchargeFactor: 0 },
    materials: createMaterialLibrary(),
    layers: [
      { id: 'fill', name: 'ดินถม · ชั้นทดลอง', materialId: 'sand-fill', bottomElevation: 99 },
      { id: 'upper-clay', name: 'ดินเหนียวปานกลาง · ชั้นทดลอง', materialId: 'cl-medium', bottomElevation: 94 },
      { id: 'lower-clay', name: 'ดินเหนียวแข็งมาก · ชั้นทดลอง', materialId: 'cl-very-stiff', bottomElevation: 86 },
      { id: 'foundation', name: 'ดินเหนียวแข็ง · ชั้นทดลอง', materialId: 'cl-hard', bottomElevation: 78 },
    ],
    phases: [
      { id: 'initial', label: 'Initial · ตลิ่งเดิม', parentId: null, riverLevel: 97.3, groundwaterLevel: 97.3, surchargeFactor: 0, rockFactor: 0, enabled: true },
      { id: 'revetment', label: 'Protection · เพิ่มหินเรียง', parentId: 'initial', riverLevel: 97.3, groundwaterLevel: 97.3, surchargeFactor: 0, rockFactor: 1, enabled: true },
      { id: 'service', label: 'Service · เพิ่มโหลดใช้งาน', parentId: 'revetment', riverLevel: 97.3, groundwaterLevel: 97.3, surchargeFactor: 1, rockFactor: 1, enabled: true },
      { id: 'high', label: 'High water · น้ำสูง', parentId: 'service', riverLevel: 99.1, groundwaterLevel: 99.1, surchargeFactor: 1, rockFactor: 1, enabled: true },
      { id: 'low', label: 'Low water · น้ำต่ำ', parentId: 'service', riverLevel: 87.4, groundwaterLevel: 87.4, surchargeFactor: 1, rockFactor: 1, enabled: true },
      { id: 'drawdown', label: 'Drawdown · ลดน้ำภายนอก', parentId: 'high', riverLevel: 87.4, groundwaterLevel: 99.1, surchargeFactor: 1, rockFactor: 1, enabled: true },
    ],
    analysis: { elementType: 'tet10', mesh: 'standard', tolerance: 1e-8, maxIterations: 6000 },
    basis: { layering: 'illustrative-horizontal', calibration: 'unverified', notes: 'รูปตัดจากแบบ S6006; ระดับรอยต่อชั้นดิน +99/+94/+86/+78 เป็นสมมติฐานสำหรับทดลอง ยังไม่ได้จับคู่หลุมเจาะกับสถานีจริง E/ν และพารามิเตอร์ที่ไม่มีในเอกสารเป็นค่าทดลอง แยกจากตารางต้นฉบับในทุกวัสดุ' },
  };
}

export function validateAdvancedProject(p) {
  const errors = [];
  if (!object(p)) return ['ข้อมูลโครงการต้องเป็น object'];
  if (p.schemaVersion !== ADVANCED_SCHEMA) errors.push(`รูปแบบข้อมูลต้องเป็น ${ADVANCED_SCHEMA}`);
  if (!textIn(p.name, 160)) errors.push('ชื่อโครงการต้องมี 1–160 ตัวอักษร');
  for (const [group, fields] of Object.entries(NUMERIC_GROUPS)) for (const [key, [min, max]] of Object.entries(fields)) {
    if (!numberIn(p[group]?.[key], min, max)) errors.push(`${group}.${key} ต้องเป็นตัวเลข ${min}–${max}`);
  }
  const g = p.geometry, l = p.loads, w = p.water;
  const geometryValid = object(g) && Object.entries(NUMERIC_GROUPS.geometry).every(([key, [lo, hi]]) => numberIn(g[key], lo, hi));
  const loadsValid = object(l) && Object.entries(NUMERIC_GROUPS.loads).every(([key, [lo, hi]]) => numberIn(l[key], lo, hi));
  const waterValid = object(w) && Object.entries(NUMERIC_GROUPS.water).every(([key, [lo, hi]]) => numberIn(w[key], lo, hi));
  const base = geometryValid ? g.toeElevation - g.foundationDepth : NaN;
  const waterMin = geometryValid ? base - 30 : NaN, waterMax = geometryValid ? g.crestElevation + 30 : NaN;
  if (geometryValid) {
    if (!numberIn(g.crestElevation - g.toeElevation, 1, 50)) errors.push('ความสูงลาดต้องอยู่ในช่วง 1–50 m');
    if (g.toeEmbedment > g.foundationDepth) errors.push('ตีนหินต้องไม่ลึกเกินฐานแบบจำลอง');
    if (loadsValid && l.surchargeOffset + l.surchargeWidth > g.crestWidth + 1e-10) errors.push('พื้นที่โหลดต้องอยู่ภายในหลังสันทั้งหมด');
    if (loadsValid && l.surchargeLength > g.segmentLength + 1e-10) errors.push('พื้นที่โหลดตามแนวต้องไม่ยาวเกินช่วงจำลอง');
    if (waterValid) for (const key of ['referenceRiver', 'referenceGround']) {
      if (!numberIn(w[key], waterMin, waterMax)) errors.push(`${key} อยู่นอกโดเมนระดับที่รองรับ`);
    }
  }
  if (loadsValid && waterValid && l.rockUnitWeight <= w.gammaW) errors.push('น้ำหนักจำเพาะหินต้องมากกว่าน้ำ');
  if (!object(p.initial) || p.initial.rockFactor !== 0 || p.initial.surchargeFactor !== 0) errors.push('สภาวะอ้างอิงต้องเป็นตลิ่งเดิม ไม่มีหินและโหลดเพิ่ม (initial factors = 0)');
  const materials = new Map();
  if (!Array.isArray(p.materials) || p.materials.length < 1 || p.materials.length > 16) errors.push('ต้องมีวัสดุ 1–16 ชุด');
  else for (const [i, m] of p.materials.entries()) {
    const prefix = `วัสดุ ${i + 1}`;
    if (!object(m)) { errors.push(`${prefix} ไม่ถูกต้อง`); continue; }
    if (typeof m.id !== 'string' || !ID.test(m.id) || materials.has(m.id)) errors.push(`${prefix}: id ไม่ถูกต้องหรือซ้ำ`);
    materials.set(m.id, m);
    if (!textIn(m.name, 120)) errors.push(`${prefix}: ชื่อต้องมี 1–120 ตัวอักษร`);
    if (typeof m.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(m.color)) errors.push(`${prefix}: สีต้องเป็น #RRGGBB`);
    if (!['effective', 'undrained'].includes(m.strengthBasis)) errors.push(`${prefix}: ต้องระบุฐานกำลัง effective หรือ undrained`);
    for (const key of MATERIAL_NUMBERS) {
      const field = MATERIAL_FIELDS.find(x => x.key === key);
      if (!field || !numberIn(m[key], field.min, field.max)) errors.push(`${prefix}: ${key} ต้องเป็นตัวเลข ${field?.min ?? ''}–${field?.max ?? ''}`);
    }
    if (typeof m.gammaSat === 'number' && typeof m.gammaDry === 'number' && (m.gammaSat < m.gammaDry || (waterValid && m.gammaSat <= w.gammaW))) errors.push(`${prefix}: ต้องมี γsat ≥ γdry และ γsat > γw`);
    if (m.strengthBasis === 'undrained' && !numberIn(m.su, Number.MIN_VALUE, 1000)) errors.push(`${prefix}: su ต้องมากกว่า 0 เมื่อใช้ดัชนีกำลังแบบ undrained`);
  }
  if (!Array.isArray(p.layers) || p.layers.length < 1 || p.layers.length > 8) errors.push('ต้องมีชั้นดิน 1–8 ชั้น');
  else {
    let top = geometryValid ? g.crestElevation : NaN;
    const ids = new Set();
    for (const [i, layer] of p.layers.entries()) {
      if (!object(layer)) { errors.push(`ชั้นดิน ${i + 1} ไม่ถูกต้อง`); continue; }
      if (typeof layer.id !== 'string' || !ID.test(layer.id) || ids.has(layer.id)) errors.push(`ชั้นดิน ${i + 1}: id ไม่ถูกต้องหรือซ้ำ`);
      ids.add(layer.id);
      if (!textIn(layer.name, 120)) errors.push(`ชั้นดิน ${i + 1}: ชื่อไม่ถูกต้อง`);
      if (!materials.has(layer.materialId)) errors.push(`ชั้นดิน ${i + 1}: ไม่พบวัสดุ ${String(layer.materialId)}`);
      if (!numberIn(layer.bottomElevation, base, top - 0.25)) errors.push(`ชั้นดิน ${i + 1}: รอยต่อต้องเรียงจากบนลงล่าง หนาอย่างน้อย 0.25 m และไม่ต่ำกว่าฐาน`);
      top = typeof layer.bottomElevation === 'number' ? layer.bottomElevation : NaN;
    }
    if (!Number.isFinite(top) || !Number.isFinite(base) || Math.abs(top - base) > 1e-8) errors.push('ชั้นล่างสุดต้องสิ้นสุดตรงฐานแบบจำลอง (toeElevation − foundationDepth)');
  }
  if (!['tet4', 'tet10'].includes(p.analysis?.elementType)) errors.push('elementType ต้องเป็น tet4 หรือ tet10');
  if (!['coarse', 'standard', 'fine'].includes(p.analysis?.mesh)) errors.push('mesh ต้องเป็น coarse, standard หรือ fine');
  if (!numberIn(p.analysis?.tolerance, 1e-10, 1e-5)) errors.push('tolerance ต้องเป็นตัวเลข 1e-10–1e-5');
  if (!Number.isInteger(p.analysis?.maxIterations) || !numberIn(p.analysis.maxIterations, 1, 10000)) errors.push('maxIterations ต้องเป็นจำนวนเต็ม 1–10000');
  if (!object(p.basis) || !['illustrative-horizontal', 'user-specified-horizontal'].includes(p.basis.layering) || p.basis.calibration !== 'unverified') errors.push('ต้องระบุที่มารอยต่อชั้นดินและ calibration: unverified');
  if (typeof p.basis?.notes !== 'string' || p.basis.notes.length > 8000) errors.push('หมายเหตุแบบจำลองต้องเป็นข้อความไม่เกิน 8000 ตัวอักษร');
  if (!Array.isArray(p.phases) || p.phases.length < 1 || p.phases.length > 12) errors.push('ต้องมีกรณีวิเคราะห์ 1–12 กรณี');
  else {
    const phases = new Map();
    let enabledCount = 0;
    for (const [i, phase] of p.phases.entries()) {
      const prefix = `กรณี ${i + 1}`;
      if (!object(phase)) { errors.push(`${prefix} ไม่ถูกต้อง`); continue; }
      if (typeof phase.id !== 'string' || !ID.test(phase.id) || phase.id === 'reference' || phases.has(phase.id)) errors.push(`${prefix}: id ไม่ถูกต้องหรือซ้ำ`);
      if (!textIn(phase.label, 120)) errors.push(`${prefix}: ชื่อไม่ถูกต้อง`);
      if (typeof phase.enabled !== 'boolean') errors.push(`${prefix}: enabled ต้องเป็น boolean`);
      if (phase.enabled) enabledCount++;
      if (phase.parentId !== null && phase.parentId !== 'reference' && !phases.has(phase.parentId)) errors.push(`${prefix}: parent ต้องเป็นกรณีก่อนหน้า หรือสภาวะอ้างอิง`);
      if (phase.enabled && phases.has(phase.parentId) && !phases.get(phase.parentId).enabled) errors.push(`${prefix}: กรณีอ้างอิง ${phase.parentId} ถูกปิด ต้องเปิดหรือเปลี่ยน parent`);
      for (const key of ['riverLevel', 'groundwaterLevel']) if (!numberIn(phase[key], waterMin, waterMax)) errors.push(`${prefix}: ${key} ไม่ใช่ระดับที่รองรับ`);
      if (!numberIn(phase.surchargeFactor, 0, 10)) errors.push(`${prefix}: ตัวคูณโหลดต้องอยู่ในช่วง 0–10`);
      if (!numberIn(phase.rockFactor, 0, 2)) errors.push(`${prefix}: ตัวคูณน้ำหนักหินต้องอยู่ในช่วง 0–2`);
      phases.set(phase.id, phase);
    }
    if (!enabledCount) errors.push('ต้องเปิดอย่างน้อยหนึ่งกรณีเพื่อวิเคราะห์');
  }
  return errors;
}

/** Provenance on import is rebuilt from our evidence; imported claims are untrusted. */
export function normalizeAdvancedProject(input) {
  const parsed = typeof input === 'string' ? JSON.parse(input) : input;
  const p = parsed?.format === 'riverbank-geotechnical-project' ? parsed.project : parsed;
  const errors = validateAdvancedProject(p);
  if (errors.length) throw new Error(errors.join('\n'));
  const defaults = createMaterialLibrary();
  const out = { schemaVersion: ADVANCED_SCHEMA, name: p.name };
  for (const [group, fields] of Object.entries(NUMERIC_GROUPS)) out[group] = Object.fromEntries(Object.keys(fields).map(key => [key, p[group][key]]));
  out.initial = { rockFactor: 0, surchargeFactor: 0 };
  out.materials = p.materials.map(m => {
    const original = defaults.find(v => v.id === m.id);
    const result = { ...(original || {}), id: m.id, name: m.name, color: m.color, strengthBasis: m.strengthBasis };
    for (const key of MATERIAL_NUMBERS) result[key] = m[key];
    result.constitutiveModel = 'linear-elastic';
    result.provenance = {};
    for (const key of [...MATERIAL_NUMBERS, 'strengthBasis']) {
      result.provenance[key] = original
        ? getMaterialFieldProvenance({ ...original, ...result, provenance: original.provenance }, key)
        : { kind: 'user', note: 'ผู้ใช้กำหนด ยังไม่มีหลักฐานที่โปรแกรมตรวจทาน', source: null, page: null };
    }
    // Immutable original table, including nulls, never supplied by a project import.
    result.sourceValues = original ? structuredClone(original.sourceValues) : null;
    return result;
  });
  out.layers = p.layers.map(({ id, name, materialId, bottomElevation }) => ({ id, name, materialId, bottomElevation }));
  out.phases = p.phases.map(({ id, label, parentId, riverLevel, groundwaterLevel, surchargeFactor, rockFactor, enabled }) => ({ id, label, parentId, riverLevel, groundwaterLevel, surchargeFactor, rockFactor, enabled }));
  out.analysis = { elementType: p.analysis.elementType, mesh: p.analysis.mesh, tolerance: p.analysis.tolerance, maxIterations: p.analysis.maxIterations };
  out.basis = { layering: p.basis.layering, calibration: 'unverified', notes: p.basis.notes };
  return out;
}

export function advancedProjectKey(p) { return JSON.stringify(normalizeAdvancedProject(p)); }

/** SHA-256 for file-origin operation and synchronous stale-result checks. */
export function sha256Text(text) {
  const input = new TextEncoder().encode(text), size = Math.ceil((input.length + 9) / 64) * 64;
  const data = new Uint8Array(size); data.set(input); data[input.length] = 0x80;
  const view = new DataView(data.buffer), bitLength = input.length * 8;
  view.setUint32(size - 8, Math.floor(bitLength / 4294967296)); view.setUint32(size - 4, bitLength >>> 0);
  const constants = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const state = new Int32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), words = new Int32Array(64);
  const rotate = (x, n) => (x >>> n) | (x << (32 - n));
  for (let block = 0; block < size; block += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getInt32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15], y = words[i - 2];
      words[i] = (words[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) + words[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10))) | 0;
    }
    let [a,b,c,d,e,f,g,h] = state;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotate(e,6)^rotate(e,11)^rotate(e,25)) + ((e&f)^(~e&g)) + constants[i] + words[i]) | 0;
      const t2 = ((rotate(a,2)^rotate(a,13)^rotate(a,22)) + ((a&b)^(a&c)^(b&c))) | 0;
      h=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;
    }
    const update=[a,b,c,d,e,f,g,h]; for(let i=0;i<8;i++)state[i]=(state[i]+update[i])|0;
  }
  return [...state].map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
}

export async function advancedProjectHash(p) { return sha256Text(advancedProjectKey(p)); }

export function updateMaterialField(p, id, key, value) {
  const copy = structuredClone(p), material = copy.materials.find(m => m.id === id);
  if (!material || ![...MATERIAL_NUMBERS, 'strengthBasis', 'name', 'color'].includes(key)) throw new Error('ไม่พบวัสดุหรือพารามิเตอร์');
  material[key] = value;
  return copy;
}

export function advancedWarnings(p) {
  const used = new Set(p.layers.map(l => l.materialId));
  const warnings = [
    'FEM 3D หลายชั้นแบบยืดหยุ่นเชิงเส้น การคำนวณแรงกับการกระจัดใช้ E, ν, γ ของแต่ละชั้นจริง; ยังไม่มี plasticity, Hardening Soil หรือ global FS',
    'ระดับรอยต่อชั้นดินเป็นข้อมูลผู้ใช้/ค่าทดลอง ยังไม่ได้สร้างผิวชั้นดินจากหลุมเจาะ S6006 หรือสอบเทียบกับสนาม',
    'แต่ละ phase เป็นสมดุลยืดหยุ่นแยกกัน Parent ใช้หาผลต่างเท่านั้น ไม่มีการถ่ายทอด plastic strain หรือ construction history',
    'สภาวะอ้างอิงเป็นตลิ่งไม่มีหิน/โหลดเพิ่ม ที่ reference water; ความเค้นเริ่มต้นได้จาก self-weight elasticity ไม่ใช่ K0 procedure',
    'แรงดันน้ำภายใน = γw × max(head − elevation, 0) เป็น prescribed head; permeability kx/ky/kz ยังไม่ใช้แก้การไหลซึม',
    'K0 และ ψ ถูกเก็บไว้เพื่อเตรียมแบบจำลอง ยังไม่ถูกใช้ในตัวแก้สมการรุ่นนี้ การแก้ค่าเหล่านี้จึงไม่เปลี่ยนผลทางกลศาสตร์',
    'c′/φ′ ใช้ตรวจเกณฑ์กำลังเฉพาะ element สำหรับวัสดุ effective เท่านั้น ส่วน τmax/su เป็นดัชนีทดลองแยกต่างหาก ไม่เปลี่ยน elasticity ให้เป็น undrained analysis',
    'หินเรียงคิดเป็นน้ำหนักผิวบนลาด ไม่มี rock/plate/interface stiffness หรือเหล็กเสริม; แถบทรายกรองและตีนหินตามรูปตัดยังไม่เป็นองค์ประกอบแยก',
    'ฐานล่างตรึง XYZ; ด้านข้างเป็น roller ต้องตรวจ mesh/domain sensitivity ก่อนตีความผล',
    'ระดับน้ำในรูปตัดหน้า 16 กับแบบ ST-01/SD-02 ยังต้องให้ผู้ออกแบบยืนยัน โปรแกรมนี้เริ่มจากระดับในแบบ +99.10/+97.30/+87.40',
    'FS 3.378/2.588/2.164 เป็นค่าที่เอกสาร Slope/W เดิมรายงาน ยังไม่ได้คำนวณซ้ำด้วยเครื่องมือนี้',
  ];
  if (p.materials.some(m => used.has(m.id) && m.strengthBasis === 'undrained')) warnings.unshift('ชั้นดินเหนียวใช้ stiffness ยืดหยุ่นทดลอง ค่า su ที่นำมาจากคอลัมน์ c เดิมเป็นสมมติฐานตีความ ต้องให้วิศวกรยืนยัน ไม่ใช่ c′ ที่ได้รับรอง');
  return warnings;
}

const finiteOutput = value => typeof value === 'number' && Number.isFinite(value);
const nullableOutput = value => value === null || (finiteOutput(value) && value >= 0);
const outputVector = (value, size) => Array.isArray(value) && value.length === size && value.every(finiteOutput);
const outputArray = (value, size, valid = finiteOutput) => Array.isArray(value) && value.length === size && value.every(valid);
const sameOutput = (a, b) => a === b || (finiteOutput(a) && finiteOutput(b) && Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(a), Math.abs(b)));

/** Validate complete numerical fields and their display caches, not just a header. */
function completeOutput(item, mesh) {
  const nodeCount = mesh.nodes.length, elementCount = mesh.elements.length, quadratic = mesh.elementType === 'tet10';
  for (const key of ['displacements', 'phaseDisplacements']) if (!outputArray(item[key], nodeCount, v => outputVector(v, 3))) return false;
  for (const key of ['magnitude', 'phaseMagnitude', 'nodalPorePressure']) if (!outputArray(item[key], nodeCount, v => finiteOutput(v) && v >= 0)) return false;
  for (const key of ['effectiveStress', 'totalStress', 'strain', 'phaseEffectiveStress', 'phaseStrain']) if (!outputArray(item[key], elementCount, v => outputVector(v, 6))) return false;
  if (!outputArray(item.principalStress, elementCount, v => outputVector(v, 3))) return false;
  for (const key of ['porePressure', 'meanEffectiveCompression', 'deviatorStress', 'minimumPrincipalCompression']) if (!outputArray(item[key], elementCount)) return false;
  for (const key of ['utilization', 'undrainedShearRatio', 'strengthUtilization']) if (!outputArray(item[key], elementCount, nullableOutput)) return false;
  if (!outputArray(item.strengthCriterion, elementCount, v => ['effective-mohr-coulomb', 'undrained-shear-diagnostic'].includes(v))) return false;
  if (quadratic) {
    for (const key of ['integrationPointStress', 'integrationPointStrain']) if (!outputArray(item[key], elementCount, points => outputArray(points, 4, v => outputVector(v, 6)))) return false;
    if (!outputArray(item.integrationPointCoordinates, elementCount, points => outputArray(points, 4, v => outputVector(v, 3)))) return false;
    if (!outputArray(item.integrationPointPorePressure, elementCount, points => outputArray(points, 4, v => finiteOutput(v) && v >= 0))) return false;
  }
  for (let n = 0; n < nodeCount; n++) {
    if (!sameOutput(item.magnitude[n], Math.hypot(...item.displacements[n])) || !sameOutput(item.phaseMagnitude[n], Math.hypot(...item.phaseDisplacements[n]))) return false;
  }
  for (let e = 0; e < elementCount; e++) {
    const effective = item.strengthCriterion[e] === 'effective-mohr-coulomb';
    if ((effective ? item.undrainedShearRatio[e] : item.utilization[e]) !== null) return false;
    if (item.strengthUtilization[e] !== (effective ? item.utilization[e] : item.undrainedShearRatio[e])) return false;
    if (item.porePressure[e] < 0 || item.deviatorStress[e] < 0) return false;
    for (let a = 0; a < 6; a++) if (!sameOutput(item.totalStress[e][a], item.effectiveStress[e][a] - (a < 3 ? item.porePressure[e] : 0))) return false;
  }
  const fields = {
    displacementMm: item.magnitude.map(v => v * 1000), phaseDisplacementMm: item.phaseMagnitude.map(v => v * 1000),
    uxMm: item.displacements.map(v => v[0] * 1000), uyMm: item.displacements.map(v => v[1] * 1000), uzMm: item.displacements.map(v => v[2] * 1000),
    porePressure: item.porePressure, meanEffectiveCompression: item.meanEffectiveCompression, deviatorStress: item.deviatorStress,
    effectiveSigmaYY: item.effectiveStress.map(v => v[1]), totalSigmaYY: item.totalStress.map(v => v[1]),
    utilization: item.utilization, undrainedShearRatio: item.undrainedShearRatio, strengthUtilization: item.strengthUtilization,
    epsilonYY: item.strain.map(v => v[1]), gammaXY: item.strain.map(v => v[3]),
  };
  for (const [key, values] of Object.entries(fields)) {
    let min = Infinity, max = -Infinity, valid = 0;
    for (const value of values) if (value !== null) { min = Math.min(min, value); max = Math.max(max, value); valid++; }
    const actual = item.scalarRanges?.[key];
    if (!actual || actual.valid !== valid || !sameOutput(actual.min, valid ? min : null) || !sameOutput(actual.max, valid ? max : null)) return false;
  }
  const summary = item.summary;
  if (!object(summary)) return false;
  const summaryFields = { maxDisplacementMm: 'displacementMm', maxPhaseDisplacementMm: 'phaseDisplacementMm', maxUtilization: 'utilization', maxUndrainedShearRatio: 'undrainedShearRatio', maxStrengthUtilization: 'strengthUtilization', maxPorePressure: 'porePressure', maxDeviatorStress: 'deviatorStress' };
  for (const [key, field] of Object.entries(summaryFields)) if (!sameOutput(summary[key], item.scalarRanges[field].max)) return false;
  if (!sameOutput(summary.minimumPrincipalCompression, item.minimumPrincipalCompression.reduce((a, b) => Math.min(a, b), Infinity))) return false;
  for (const key of ['yieldedElements', 'undrainedExceededElements', 'tensionElements', 'excludedElements']) if (!Number.isInteger(summary[key]) || !numberIn(summary[key], 0, elementCount)) return false;
  if (!Number.isInteger(summary.tensionIntegrationPoints) || !numberIn(summary.tensionIntegrationPoints, summary.tensionElements, summary.tensionElements * (quadratic ? 4 : 1))) return false;
  if (summary.yieldedElements !== item.utilization.filter(v => v !== null && v > 1).length || summary.undrainedExceededElements !== item.undrainedShearRatio.filter(v => v !== null && v > 1).length) return false;
  if (summary.excludedElements !== item.strengthUtilization.filter(v => v === null).length || summary.tensionElements > summary.excludedElements) return false;
  if (!numberIn(summary.maxStrainMagnitude, 0, Number.MAX_VALUE)) return false;
  return Array.isArray(item.warnings) && item.warnings.every(v => typeof v === 'string');
}

/** Reject stale, incomplete or unconverged cases before displaying/exporting results. */
export function advancedResultsMatch(project, result) {
  try {
    const p = normalizeAdvancedProject(project);
    if (!result || result.schemaVersion !== ADVANCED_RESULT_SCHEMA || result.engineVersion !== ADVANCED_ENGINE_VERSION || !/^[0-9a-f]{64}$/.test(result.projectHash || '')) return false;
    const key = advancedProjectKey(p);
    if (advancedProjectKey(result.project) !== key || result.projectHash !== sha256Text(key)) return false;
    if (result.mesh?.elementType !== p.analysis.elementType || !Array.isArray(result.mesh.nodes) || !Array.isArray(result.mesh.elements) || !result.mesh.nodes.length || !result.mesh.elements.length) return false;
    const mesh = result.mesh, validIndex = n => Number.isInteger(n) && n >= 0 && n < mesh.nodes.length;
    if (!mesh.nodes.every(v => outputVector(v, 3))) return false;
    if (!mesh.elements.every(e => outputArray(e, p.analysis.elementType === 'tet10' ? 10 : 4, validIndex) && new Set(e).size === e.length)) return false;
    const layers = new Map(p.layers.map(layer => [layer.id, layer.materialId]));
    if (!outputArray(mesh.elementLayerIds, mesh.elements.length, id => layers.has(id)) || !outputArray(mesh.elementMaterialIds, mesh.elements.length, (id) => typeof id === 'string')) return false;
    if (!mesh.elementMaterialIds.every((id, e) => id === layers.get(mesh.elementLayerIds[e]))) return false;
    if (!Array.isArray(mesh.surface) || !mesh.surface.length || !mesh.surface.every(face => outputArray(face.nodes, 3, validIndex) && Number.isInteger(face.element) && face.element >= 0 && face.element < mesh.elements.length && (p.analysis.elementType !== 'tet10' || outputArray(face.quadraticNodes, 6, validIndex)))) return false;
    const validSolver = s => s?.converged === true && numberIn(s.relativeResidual, 0, p.analysis.tolerance);
    if (!validSolver(result.reference?.solver) || result.reference.riverLevel !== p.water.referenceRiver || result.reference.groundwaterLevel !== p.water.referenceGround) return false;
    if (result.reference.id !== 'reference' || result.reference.parentId !== null || result.reference.rockFactor !== p.initial.rockFactor || result.reference.surchargeFactor !== p.initial.surchargeFactor || !completeOutput(result.reference, mesh)) return false;
    const enabled = p.phases.filter(s => s.enabled);
    if (!Array.isArray(result.cases) || enabled.length !== result.cases.length) return false;
    const seen = new Set();
    for (const [i, phase] of enabled.entries()) {
      const item = result.cases[i];
      if (!item || seen.has(item.id) || item.id !== phase.id || item.riverLevel !== phase.riverLevel || item.groundwaterLevel !== phase.groundwaterLevel || !validSolver(item.solver)) return false;
      if (item.surchargeFactor !== phase.surchargeFactor || item.rockFactor !== phase.rockFactor || item.parentId !== phase.parentId) return false;
      if (!completeOutput(item, mesh)) return false;
      seen.add(item.id);
    }
    return true;
  } catch { return false; }
}
