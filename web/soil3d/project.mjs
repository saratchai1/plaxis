/** Project contract. SI engineering units: m, kN, kPa; angles in degrees. */
export const SCHEMA_VERSION = 'riverbank3d/1';
export const ENGINE_VERSION = '0.2.0';
export const RESULT_SCHEMA = 'riverbank3d-result/1';

export const SOURCE = Object.freeze({
  project: 'S6006 เขื่อนป้องกันตลิ่งริมแม่น้ำโขง บ้านแดนเมือง',
  location: 'ต.วัดหลวง อ.โพนพิสัย จ.หนองคาย',
  type: 'ลาดเรียงหินป้องกันตลิ่ง',
  datum: 'ระดับสมมติของแบบโครงการ — ไม่ใช่ระดับน้ำทะเลปานกลาง (รทก.)',
  drawing: { title: '_S6006.pdf · SD-02 / SD-05', url: 'https://drive.google.com/file/d/1_4xSWK7Z0dGNkIuleaWB-cOOiFb7Hngc/view', pages: '36, 39' },
  calculation: { title: 'S6006.pdf · รายการคำนวณเดิม', url: 'https://drive.google.com/file/d/1rPYcaPaZLdxwgJ9XuI808WJnzTBlBTnh/view', soilPage: 16 },
  audit: { title: 'S6006 source audit', url: 'https://github.com/saratchai1/riverbank-dam-types/tree/c74fc850c6e756ad806c14e32171e3520658bd35/projects/s6006' },
  geometry: { crestElevation: 101, toeElevation: 88, slopeHV: 2.5, rockThickness: 0.5, sandThickness: 1, toeEmbedment: 2 },
  water: { high: 99.1, survey: 97.3, low: 87.4 },
  quantityLength: 1000,
  drawingLength: 1195,
  materialEvidence: 'รายการคำนวณหน้า 16 มี γ/c/φ ของวัสดุหลายชนิด แต่ยังไม่ยืนยัน E, ν และการตีความ c เป็นค่า effective-stress; ไม่ได้นำค่าดินเหนียวมาแทน c′ โดยอัตโนมัติ',
  limits: 'แบบจำลองนี้ใช้ดินสมมติชนิดเดียว ชั้นกรองและตีนเขื่อนเป็นบริบททางรูปทรง ยังไม่ใช่องค์ประกอบดินหลายชั้นหรือโครงสร้างคอนกรีต',
});

export function createDefaultProject() {
  return {
    schemaVersion: SCHEMA_VERSION,
    name: 'S6006 · บ้านแดนเมือง',
    geometry: {
      toeElevation: 88, crestElevation: 101, slopeHV: 2.5,
      riverBench: 12, crestWidth: 14, foundationDepth: 10, segmentLength: 20,
      rockThickness: 0.5, sandThickness: 1, toeEmbedment: 2,
    },
    material: { E: 20000, nu: 0.3, gammaDry: 18, gammaSat: 20, c: 5, phi: 30 },
    loads: { surcharge: 10, surchargeWidth: 6, surchargeOffset: 2, surchargeLength: 8, rockUnitWeight: 22 },
    water: { gammaW: 9.81, referenceRiver: 97.3, referenceGround: 97.3 },
    analysis: { mesh: 'standard', tolerance: 1e-8, maxIterations: 4000 },
    basis: {
      soil: 'illustrative',
      soilReference: '',
      notes: 'รูปตัดอ้างอิง S6006; E, ν, c′, φ′ และน้ำหนักจำเพาะดินเป็นค่าทดลองของดินเนื้อเดียว ไม่ใช่ผลสำรวจดินของโครงการ โหลดเพิ่ม 10 kPa เป็นกรณีทดลองเช่นกัน',
    },
    scenarios: [
      { id: 'survey', label: 'น้ำสำรวจ + โหลดเพิ่ม', riverLevel: 97.3, groundwaterLevel: 97.3 },
      { id: 'high', label: 'น้ำสูง', riverLevel: 99.1, groundwaterLevel: 99.1 },
      { id: 'low', label: 'น้ำต่ำ', riverLevel: 87.4, groundwaterLevel: 87.4 },
      { id: 'drawdown', label: 'ลดน้ำภายนอกทันที', riverLevel: 87.4, groundwaterLevel: 99.1 },
    ],
  };
}

const numericFields = {
  geometry: {
    toeElevation: [-1000, 10000], crestElevation: [-1000, 10000], slopeHV: [0.5, 8],
    riverBench: [2, 100], crestWidth: [2, 100], foundationDepth: [2, 100], segmentLength: [2, 200],
    rockThickness: [0, 3], sandThickness: [0, 5], toeEmbedment: [0, 10],
  },
  material: { E: [100, 1e8], nu: [0.05, 0.45], gammaDry: [10, 30], gammaSat: [10, 35], c: [0, 1000], phi: [0, 45] },
  loads: { surcharge: [0, 500], surchargeWidth: [0.1, 100], surchargeOffset: [0, 100], surchargeLength: [0.1, 200], rockUnitWeight: [10, 35] },
  water: { gammaW: [9, 11], referenceRiver: [-1100, 10100], referenceGround: [-1100, 10100] },
};

export function validateProject(p) {
  const errors = [];
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['ข้อมูลโครงการต้องเป็น object'];
  if (p.schemaVersion !== SCHEMA_VERSION) errors.push(`รูปแบบข้อมูลต้องเป็น ${SCHEMA_VERSION}`);
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 160) errors.push('ชื่อโครงการต้องมี 1–160 ตัวอักษร');
  for (const [group, fields] of Object.entries(numericFields)) {
    for (const [key, [min, max]] of Object.entries(fields)) {
      const value = p[group]?.[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) errors.push(`${group}.${key} ต้องเป็นตัวเลขระหว่าง ${min} ถึง ${max}`);
    }
  }
  const g = p.geometry, m = p.material, l = p.loads, w = p.water;
  if (g && Number.isFinite(g.crestElevation) && Number.isFinite(g.toeElevation)) {
    const height = g.crestElevation - g.toeElevation;
    if (height < 1 || height > 50) errors.push('ความสูงลาดต้องอยู่ระหว่าง 1 ถึง 50 m');
    if (g.toeEmbedment > g.foundationDepth) errors.push('ความลึกตีนเขื่อนต้องไม่เกินความลึกฐานแบบจำลอง');
    if (l?.surchargeOffset + l?.surchargeWidth > g.crestWidth + 1e-10) errors.push('พื้นที่โหลดเพิ่มต้องอยู่ภายในพื้นที่หลังสันทั้งหมด');
    if (l?.surchargeLength > g.segmentLength + 1e-10) errors.push('ความยาวพื้นที่โหลดต้องไม่เกินความยาวช่วงจำลอง');
  }
  if (m && w) {
    if (m.gammaSat < m.gammaDry) errors.push('γsat ต้องไม่น้อยกว่า γdry');
    if (m.gammaSat <= w.gammaW) errors.push('γsat ต้องมากกว่า γw');
    if (l?.rockUnitWeight <= w.gammaW) errors.push('น้ำหนักจำเพาะหินต้องมากกว่า γw');
  }
  if (!['coarse', 'standard', 'fine'].includes(p.analysis?.mesh)) errors.push('mesh ต้องเป็น coarse, standard หรือ fine');
  if (typeof p.analysis?.tolerance !== 'number' || !Number.isFinite(p.analysis.tolerance) || p.analysis.tolerance < 1e-10 || p.analysis.tolerance > 1e-5) errors.push('solver tolerance ต้องอยู่ระหว่าง 1e-10 ถึง 1e-5');
  if (!Number.isInteger(p.analysis?.maxIterations) || p.analysis.maxIterations < 1 || p.analysis.maxIterations > 10000) errors.push('maxIterations ต้องเป็นจำนวนเต็ม 1–10000');
  if (!['illustrative', 'user-specified'].includes(p.basis?.soil)) errors.push('ต้องระบุที่มาค่าดิน illustrative หรือ user-specified');
  if (typeof p.basis?.soilReference !== 'string' || p.basis.soilReference.length > 4000) errors.push('soilReference ต้องเป็นข้อความไม่เกิน 4000 ตัวอักษร');
  if (typeof p.basis?.notes !== 'string' || p.basis.notes.length > 8000) errors.push('notes ต้องเป็นข้อความไม่เกิน 8000 ตัวอักษร');
  if (p.basis?.soil === 'user-specified' && !p.basis.soilReference?.trim()) errors.push('กรุณาระบุเอกสาร/ผู้กำหนดค่าดินเมื่อเลือกค่าดินที่ผู้ใช้กำหนด');
  if (!Array.isArray(p.scenarios) || p.scenarios.length < 1 || p.scenarios.length > 12) errors.push('ต้องมีกรณีวิเคราะห์ 1–12 กรณี');
  else {
    const ids = new Set();
    p.scenarios.forEach((s, i) => {
      if (!s || typeof s !== 'object') { errors.push(`กรณี ${i + 1} ไม่ถูกต้อง`); return; }
      if (typeof s.id !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(s.id) || ids.has(s.id)) errors.push(`รหัสกรณี ${i + 1} ไม่ถูกต้องหรือซ้ำ`);
      ids.add(s.id);
      if (typeof s.label !== 'string' || !s.label.trim() || s.label.length > 100) errors.push(`ชื่อกรณี ${i + 1} ต้องมี 1–100 ตัวอักษร`);
      for (const key of ['riverLevel', 'groundwaterLevel']) {
        if (typeof s[key] !== 'number' || !Number.isFinite(s[key])) errors.push(`กรณี ${i + 1}: ${key} ต้องเป็นตัวเลขจำกัด`);
        else if (g && (s[key] < g.toeElevation - g.foundationDepth - 30 || s[key] > g.crestElevation + 30)) errors.push(`กรณี ${i + 1}: ${key} อยู่นอกช่วงระดับที่รองรับ`);
      }
    });
  }
  if (g && w) for (const key of ['referenceRiver', 'referenceGround']) {
    if (w[key] < g.toeElevation - g.foundationDepth - 30 || w[key] > g.crestElevation + 30) errors.push(`${key} อยู่นอกช่วงระดับที่รองรับ`);
  }
  return errors;
}

/** Import is strict: missing inputs are never silently replaced with defaults. */
export function normalizeProject(input) {
  const p = typeof input === 'string' ? JSON.parse(input) : input;
  const candidate = p?.project && p.format === 'riverbank3d-project' ? p.project : p;
  const errors = validateProject(candidate);
  if (errors.length) throw new Error(errors.join('\n'));
  const out = { schemaVersion: SCHEMA_VERSION, name: candidate.name };
  for (const [group, fields] of Object.entries(numericFields)) out[group] = Object.fromEntries(Object.keys(fields).map(key => [key, candidate[group][key]]));
  out.analysis = { mesh: candidate.analysis.mesh, tolerance: candidate.analysis.tolerance, maxIterations: candidate.analysis.maxIterations };
  out.basis = { soil: candidate.basis.soil, soilReference: candidate.basis.soilReference, notes: candidate.basis.notes };
  out.scenarios = candidate.scenarios.map(({ id, label, riverLevel, groundwaterLevel }) => ({ id, label, riverLevel, groundwaterLevel }));
  return out;
}

export function projectKey(project) { return JSON.stringify(normalizeProject(project)); }

/** Deterministic SHA-256 fingerprints tie a run to all of its actual inputs. */
export async function projectHash(project) {
  const bytes = new TextEncoder().encode(projectKey(project));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export function projectWarnings(p) {
  const warnings = [
    'FEM 3D แบบยืดหยุ่นเชิงเส้น ใช้ดินเนื้อเดียว ค่าการเคลื่อนตัวคือผลต่างจากสภาวะอ้างอิง ไม่ใช่การทรุดตัวสะสมของเขื่อนเดิม',
    'ระดับน้ำภายในถูกกำหนดโดยผู้ใช้ ไม่ได้คำนวณการไหลซึมตามเวลาหรือ consolidation; กรณีลดน้ำภายนอกเป็น prescribed-head scenario',
    'อัตราการใช้กำลัง Mohr–Coulomb เป็นค่าคัดกรองเฉพาะ element ไม่ใช่ global factor of safety และไม่ใช่การยืนยันว่าโครงการปลอดภัย',
    'ชั้นกรองทรายและตีนเขื่อนแสดงเป็นบริบท ไม่ได้แบ่งเป็นวัสดุ/องค์ประกอบเฉพาะ; หินบนลาดคิดเป็นแรงผิว',
    'ฐานล่างตรึงสามแกน ด้านข้างจำกัดการเคลื่อนตัวตั้งฉากขอบ ต้องตรวจอิทธิพลระยะขอบและขนาด mesh ก่อนนำผลไปตัดสินใจ',
    'ระดับน้ำภายใน ขอบเขตหลังสัน/ด้านแม่น้ำ/ความลึกฐาน ช่วงจำลอง และพื้นที่โหลดเป็นสมมติฐานแบบจำลอง ไม่ใช่ข้อมูลสำรวจสามมิติที่ยืนยันแล้ว',
    'การจมน้ำของแรงผิวหินอ้างระดับผิวลาดด้านล่าง เป็นการประมาณชั้นหินบาง ไม่ได้คำนวณปริมาตรเปียกของชั้นหินหนาแยกต่างหาก',
  ];
  if (p.basis.soil === 'illustrative') warnings.unshift('ค่าดินเป็นค่าทดลอง ยังไม่ใช่ค่ารับรองจากผลสำรวจ S6006');
  else warnings.unshift('ผู้ใช้กำหนดค่าดินและเอกสารอ้างอิงเอง โปรแกรมยังไม่ได้ตรวจรับรองคุณภาพเอกสารหรือความเหมาะสมของพารามิเตอร์');
  return warnings;
}
