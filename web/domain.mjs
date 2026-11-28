/** Deterministic project/result contract. This module performs no soil calculation. */
export const RUNNER_VERSION = '0.1.0';
const ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const RESERVED_ID = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const CASE_KEYS = ['id', 'name', 'E_ref', 'c_ref', 'phi', 'nu', 'gamma_unsat', 'gamma_sat'];
const PARAM_KEYS = CASE_KEYS.slice(2);
const UNIT_SPEC = { length: 'm', force: 'kN', stress: 'kPa', angle: 'deg' };
const MODEL_SPEC = { dimension: '2D', soil_model: 'Mohr-Coulomb', drainage: 'Drained' };

export function makeDefaultManifest() {
  return {
    schema_version: '1.0',
    project: { id: 'geoflow-demo', name: 'คันดิน · ศึกษาความไวของค่าดิน', engineer: '', revision: 'A' },
    template: { material: 'Foundation', service_phase: 'Service', safety_phase: 'Safety' },
    model: { ...MODEL_SPEC }, units: { ...UNIT_SPEC },
    criteria: { srf_target: 1.5, settlement_limit_mm: 50, lateral_limit_mm: 25 },
    cases: [
      { id: 'CASE-01', name: 'ค่าตั้งต้น', E_ref: 15000, c_ref: 10, phi: 30, nu: 0.3, gamma_unsat: 18, gamma_sat: 20 },
      { id: 'CASE-02', name: 'สมมติฐานค่าต่ำ', E_ref: 12000, c_ref: 8, phi: 27, nu: 0.3, gamma_unsat: 18, gamma_sat: 20 },
      { id: 'CASE-03', name: 'สมมติฐานค่าสูง', E_ref: 18000, c_ref: 12, phi: 33, nu: 0.3, gamma_unsat: 18, gamma_sat: 20 },
    ],
  };
}

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const issue = (list, path, message) => list.push({ path, message });
function checkShape(value, keys, path, errors, exact = true) {
  if (!record(value)) { issue(errors, path, 'ต้องเป็นข้อมูล object'); return false; }
  for (const key of keys) if (!Object.hasOwn(value, key)) issue(errors, `${path}.${key}`, 'ไม่มีข้อมูลที่จำเป็น');
  if (exact) for (const key of Object.keys(value)) if (!keys.includes(key)) issue(errors, `${path}.${key}`, 'ฟิลด์นี้ยังไม่รองรับ');
  return true;
}
function textField(value, path, errors, { optional = false, max = 120, id = false } = {}) {
  if (typeof value !== 'string' || (!optional && !value.trim()) || [...value].length > max || /[\u0000-\u001f\u007f]/u.test(value)) {
    issue(errors, path, `กรอกข้อความ${optional ? '' : 'ที่ไม่ว่าง'} ยาวไม่เกิน ${max} ตัวอักษร`); return;
  }
  if ([...value].some(char => char.codePointAt(0) >= 0xD800 && char.codePointAt(0) <= 0xDFFF)) {
    issue(errors, path, 'ข้อความมีรหัส Unicode ที่ไม่สมบูรณ์'); return;
  }
  if (value !== value.trim()) issue(errors, path, 'ลบช่องว่างที่ต้นและท้ายข้อความ');
  if (id && !ID_PATTERN.test(value)) issue(errors, path, 'ใช้ A–Z, a–z, 0–9, - หรือ _ ยาว 1–40 ตัวอักษร');
  if (id && RESERVED_ID.test(value)) issue(errors, path, 'รหัสนี้เป็นชื่อที่ Windows สงวนไว้ กรุณาใช้รหัสอื่น');
}
function numberField(value, path, errors, predicate, rangeText) {
  if (typeof value !== 'number' || !Number.isFinite(value)) { issue(errors, path, 'กรอกตัวเลขที่มีค่าจำกัด'); return false; }
  if (!canonicalNumberAllowed(value)) {
    issue(errors, path, 'รองรับทศนิยมไม่เกิน 6 ตำแหน่ง และค่าน้อยกว่า 10¹²'); return false;
  }
  if (!predicate(value)) { issue(errors, path, rangeText); return false; }
  return true;
}

export function validateManifest(manifest) {
  const errors = [], warnings = [];
  if (!checkShape(manifest, ['schema_version', 'project', 'template', 'model', 'units', 'criteria', 'cases'], 'manifest', errors)) return { errors, warnings };
  if (manifest.schema_version !== '1.0') issue(errors, 'schema_version', 'รองรับ schema_version 1.0 เท่านั้น');
  if (checkShape(manifest.project, ['id', 'name', 'engineer', 'revision'], 'project', errors)) {
    textField(manifest.project.id, 'project.id', errors, { id: true, max: 40 });
    textField(manifest.project.name, 'project.name', errors);
    textField(manifest.project.engineer, 'project.engineer', errors, { optional: true });
    textField(manifest.project.revision, 'project.revision', errors, { max: 40 });
    if (!manifest.project.engineer) issue(warnings, 'project.engineer', 'ยังไม่ได้ระบุผู้จัดทำ');
  }
  if (checkShape(manifest.template, ['material', 'service_phase', 'safety_phase'], 'template', errors)) {
    for (const key of ['material', 'service_phase', 'safety_phase']) textField(manifest.template[key], `template.${key}`, errors);
    if (manifest.template.service_phase === manifest.template.safety_phase) issue(errors, 'template.safety_phase', 'Service และ Safety ต้องเป็นคนละ phase');
  }
  for (const [field, spec] of [['model', MODEL_SPEC], ['units', UNIT_SPEC]]) {
    if (checkShape(manifest[field], Object.keys(spec), field, errors)) {
      for (const [key, expected] of Object.entries(spec)) if (manifest[field][key] !== expected) issue(errors, `${field}.${key}`, `รุ่นนี้รองรับ ${expected} เท่านั้น`);
    }
  }
  if (checkShape(manifest.criteria, ['srf_target', 'settlement_limit_mm', 'lateral_limit_mm'], 'criteria', errors)) {
    numberField(manifest.criteria.srf_target, 'criteria.srf_target', errors, n => n > 1, 'ค่า SRF เป้าหมายต้องมากกว่า 1');
    for (const key of ['settlement_limit_mm', 'lateral_limit_mm']) numberField(manifest.criteria[key], `criteria.${key}`, errors, n => n > 0, 'ค่าการเคลื่อนตัวต้องมากกว่า 0 mm');
  }
  if (!Array.isArray(manifest.cases) || manifest.cases.length < 1 || manifest.cases.length > 30) {
    issue(errors, 'cases', 'ต้องมีกรณีวิเคราะห์ 1–30 กรณี');
  } else {
    const ids = new Set();
    manifest.cases.forEach((item, index) => {
      const p = `cases[${index}]`;
      if (!checkShape(item, CASE_KEYS, p, errors)) return;
      textField(item.id, `${p}.id`, errors, { id: true, max: 40 });
      textField(item.name, `${p}.name`, errors);
      const normalizedId = typeof item.id === 'string' ? item.id.toLowerCase() : item.id;
      if (ids.has(normalizedId)) issue(errors, `${p}.id`, 'รหัสกรณีซ้ำกัน (ไม่แยกตัวพิมพ์ใหญ่–เล็ก)');
      ids.add(normalizedId);
      numberField(item.E_ref, `${p}.E_ref`, errors, n => n > 0, 'Eref ต้องมากกว่า 0 kPa');
      numberField(item.c_ref, `${p}.c_ref`, errors, n => n >= 0, "c′ ต้องไม่น้อยกว่า 0 kPa");
      numberField(item.phi, `${p}.phi`, errors, n => n >= 0 && n < 50, "φ′ ต้องอยู่ในช่วง 0 ถึงน้อยกว่า 50°");
      numberField(item.nu, `${p}.nu`, errors, n => n >= 0 && n < 0.49, 'ν ต้องอยู่ในช่วง 0 ถึงน้อยกว่า 0.49');
      for (const key of ['gamma_unsat', 'gamma_sat']) numberField(item[key], `${p}.${key}`, errors, n => n > 0 && n <= 35, 'หน่วยน้ำหนักต้องมากกว่า 0 และไม่เกิน 35 kN/m³');
      if (item.gamma_sat < item.gamma_unsat) issue(errors, `${p}.gamma_sat`, 'γsat ต้องไม่น้อยกว่า γunsat');
      if (item.c_ref === 0 && item.phi === 0) issue(warnings, p, 'กรณีนี้ไม่มีกำลังต้านทานแรงเฉือนตาม Mohr–Coulomb');
      if (item.nu > 0.45) issue(warnings, `${p}.nu`, 'ตรวจสอบความเหมาะสมของ ν ที่ใกล้ incompressible');
    });
  }
  return { errors, warnings };
}

function canonicalNumberAllowed(value) {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e12) return false;
  if (value !== 0 && Math.abs(value) < 0.000001) return false;
  const token = String(value);
  return !/[eE]/.test(token) && (!token.includes('.') || token.split('.')[1].length <= 6);
}
/** Shortest decimal JSON matches Python Decimal(str(n)); no exponent in the allowed range. */
export function canonicalStringify(value) {
  if (value === null) return 'null';
  if (typeof value === 'number') {
    if (!canonicalNumberAllowed(value)) throw new TypeError('Canonical numbers must be finite with at most 6 decimals.');
    return JSON.stringify(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(',')}]`;
  if (record(value)) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(',')}}`;
  throw new TypeError('Unsupported JSON value.');
}

export async function manifestHash(manifest) {
  const encoded = new TextEncoder().encode(canonicalStringify(manifest));
  if (!globalThis.crypto?.subtle) throw new Error('เปิดผ่าน HTTPS หรือ http://localhost เพื่อสร้างรหัสตรวจสอบข้อมูล');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function validateResultBundle(bundle, manifest) {
  const errors = [], warnings = [];
  const input = validateManifest(manifest);
  if (input.errors.length) return { errors: [{ path: 'manifest', message: 'แก้ข้อมูลโครงการก่อนนำเข้าผล' }], warnings };
  if (!checkShape(bundle, ['schema_version', 'source', 'project_id', 'plan_sha256', 'generated_at', 'template_sha256', 'runner_version', 'cases'], 'results', errors, false)) return { errors, warnings };
  if (bundle.schema_version !== '1.0') issue(errors, 'schema_version', 'รูปแบบผลลัพธ์ไม่รองรับ');
  if (!['plaxis', 'illustrative'].includes(bundle.source)) issue(errors, 'source', 'แหล่งผลลัพธ์ต้องระบุ plaxis หรือ illustrative');
  if (bundle.source === 'illustrative') issue(warnings, 'source', 'ผลตัวอย่างสำหรับสาธิต ไม่ใช่ผลวิเคราะห์จาก PLAXIS');
  if (bundle.project_id !== manifest.project.id) issue(errors, 'project_id', 'ผลลัพธ์เป็นของโครงการอื่น');
  if (bundle.plan_sha256 !== await manifestHash(manifest)) issue(errors, 'plan_sha256', 'ผลลัพธ์ไม่ตรงกับข้อมูลชุดปัจจุบัน กรุณารันใหม่หรือนำเข้าชุดข้อมูลเดิม');
  if (typeof bundle.template_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(bundle.template_sha256)) issue(errors, 'template_sha256', 'ไม่มี SHA-256 ของไฟล์แม่แบบ');
  if (typeof bundle.generated_at !== 'string' || !Number.isFinite(Date.parse(bundle.generated_at))) issue(errors, 'generated_at', 'วันเวลาผลลัพธ์ไม่ถูกต้อง');
  if (typeof bundle.runner_version !== 'string' || !bundle.runner_version.trim()) issue(errors, 'runner_version', 'ไม่มีรุ่น runner');
  if (!Array.isArray(bundle.cases)) { issue(errors, 'cases', 'ผลรายกรณีต้องเป็นรายการ'); return { errors, warnings }; }
  const expected = new Set(manifest.cases.map(c => c.id));
  const seen = new Set();
  for (const [index, item] of bundle.cases.entries()) {
    const p = `cases[${index}]`;
    if (!checkShape(item, ['case_id', 'status', 'settlement_mm', 'lateral_mm', 'srf_candidate', 'review_required', 'message'], p, errors, false)) continue;
    if (!expected.has(item.case_id)) issue(errors, `${p}.case_id`, 'พบรหัสกรณีที่ไม่มีในชุดงาน');
    if (seen.has(item.case_id)) issue(errors, `${p}.case_id`, 'ผลลัพธ์มีรหัสกรณีซ้ำ');
    seen.add(item.case_id);
    if (!['completed', 'failed'].includes(item.status)) issue(errors, `${p}.status`, 'สถานะผลไม่รองรับ');
    if (item.review_required !== true) issue(errors, `${p}.review_required`, 'ผลต้องระบุให้วิศวกรตรวจสอบก่อนรับรอง');
    if (typeof item.message !== 'string' || item.message.length > 5000) issue(errors, `${p}.message`, 'ข้อความผลไม่ถูกต้อง');
    if (item.status === 'failed') {
      for (const key of ['settlement_mm', 'lateral_mm', 'srf_candidate']) if (item[key] !== null) issue(errors, `${p}.${key}`, 'กรณีที่ล้มเหลวต้องไม่มีค่าผลคำนวณ');
      if (typeof item.message !== 'string' || !item.message.trim()) issue(errors, `${p}.message`, 'กรณีที่ล้มเหลวต้องบอกสาเหตุ');
    } else if (item.status === 'completed') {
      for (const key of ['settlement_mm', 'lateral_mm', 'srf_candidate']) {
        if (typeof item[key] !== 'number' || !Number.isFinite(item[key]) || (key === 'srf_candidate' ? item[key] <= 0 : item[key] < 0)) issue(errors, `${p}.${key}`, 'ผลต้องเป็นตัวเลขที่มีค่าจำกัดและอยู่ในช่วงที่ถูกต้อง');
      }
    }
  }
  for (const id of expected) if (!seen.has(id)) issue(errors, 'cases', `ไม่มีผลของ ${id}`);
  return { errors, warnings };
}

export function summarizeResult(result, criteria) {
  if (!result) return { label: 'รอผลจริง', tone: 'pending', details: ['รันชุดงานบนเครื่องที่ติดตั้ง PLAXIS แล้วนำเข้าผล'] };
  if (result.status === 'failed') return { label: 'รันไม่สำเร็จ', tone: 'failed', details: [result.message || 'ตรวจสอบ log จาก runner'] };
  const details = [];
  if (result.settlement_mm > criteria.settlement_limit_mm) details.push('การทรุดตัวสูงกว่าเกณฑ์ที่ตั้ง');
  if (result.lateral_mm > criteria.lateral_limit_mm) details.push('การเคลื่อนตัวด้านข้างสูงกว่าเกณฑ์ที่ตั้ง');
  if (result.srf_candidate < criteria.srf_target) details.push('ค่า SRF ที่คำนวณได้ต่ำกว่าเป้าหมาย');
  return { label: details.length ? 'มีค่าต้องทบทวน' : 'รอวิศวกรตรวจผล', tone: details.length ? 'exceeded' : 'review', details: [...details, 'ตรวจ convergence และกลไกวิบัติก่อนยอมรับ SRF เป็นค่า FoS'] };
}

function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (typeof value === 'string' && /^[\s]*[=+@-]/u.test(text)) text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}
export function resultsToCsv(bundle, manifest) {
  const headings = ['project_id', 'revision', 'case_id', 'case_name', ...PARAM_KEYS, 'status', 'settlement_mm_all_soil_nodes', 'lateral_mm_all_soil_nodes', 'srf_candidate_requires_review', 'source', 'review_required', 'message', 'plan_sha256', 'template_sha256'];
  const byId = new Map((bundle?.cases || []).map(r => [r.case_id, r]));
  const rows = manifest.cases.map(c => {
    const r = byId.get(c.id);
    return [manifest.project.id, manifest.project.revision, c.id, c.name, ...PARAM_KEYS.map(k => c[k]), r?.status || 'pending', r?.settlement_mm, r?.lateral_mm, r?.srf_candidate, bundle?.source || '', true, r?.message || 'Awaiting native PLAXIS result', bundle?.plan_sha256 || '', bundle?.template_sha256 || ''];
  });
  return '\ufeff' + [headings, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function embedRunner(source, manifest) {
  const { errors } = validateManifest(manifest);
  if (errors.length) throw new Error(errors[0].message);
  const marker = 'EMBEDDED_MANIFEST_B64 = None';
  if (typeof source !== 'string' || source.split(marker).length !== 2) throw new Error('ไม่พบรูปแบบ runner ที่รองรับ');
  const bytes = new TextEncoder().encode(JSON.stringify(manifest));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return source.replace(marker, `EMBEDDED_MANIFEST_B64 = '${btoa(binary)}'`);
}

export function makeSweep(manifest, parameter, values) {
  if (!['E_ref', 'c_ref', 'phi'].includes(parameter)) throw new Error('เลือกพารามิเตอร์ Eref, c′ หรือ φ′');
  if (!Array.isArray(values) || values.length < 1 || values.length > 30) throw new Error('กำหนดค่า sweep 1–30 ค่า');
  if (new Set(values).size !== values.length) throw new Error('ค่า sweep ต้องไม่ซ้ำกัน');
  const baseline = manifest?.cases?.[0];
  if (!baseline) throw new Error('ต้องมีกรณีตั้งต้น');
  const cases = values.map((value, index) => ({ ...baseline, id: `SWEEP-${String(index + 1).padStart(2, '0')}`, name: `${parameter} = ${value}`, [parameter]: value }));
  const check = validateManifest({ ...manifest, cases });
  if (check.errors.length) throw new Error(check.errors[0].message);
  return cases;
}
