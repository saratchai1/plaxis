import { normalizeAdvancedProject, advancedResultsMatch, advancedProjectKey, sha256Text, advancedWarnings, ADVANCED_VERSION, ADVANCED_SOURCES } from './advanced-project.mjs';
import { MATERIAL_FIELDS, getMaterialFieldProvenance, materialFieldUsage } from './material-library.mjs';

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const finite = value => typeof value === 'number' && Number.isFinite(value);
const number = (value, digits = 6) => finite(value) ? (value !== 0 && Math.abs(value) < 0.0001 ? value.toExponential(5) : value.toLocaleString('en-US', { maximumFractionDigits: digits })) : '—';

function prepare(input, result) {
  const project = normalizeAdvancedProject(input);
  if (result !== null && result !== undefined) {
    if (!advancedResultsMatch(project, result)) throw new Error('ผลไม่ตรงกับพารามิเตอร์ปัจจุบัน หรือยังไม่ลู่เข้า จึงส่งออกรายงานไม่ได้');
    if (!result.mesh || !Array.isArray(result.mesh.nodes) || !Array.isArray(result.mesh.elements) || !result.mesh.nodes.length || !result.mesh.elements.length) throw new Error('ไม่มีข้อมูลเมชครบสำหรับผลที่ส่งออก');
    for (const item of result.cases) {
      if (!finite(item.summary?.maxDisplacementMm) || item.summary.maxDisplacementMm < 0 || !finite(item.summary?.maxPhaseDisplacementMm) || item.summary.maxPhaseDisplacementMm < 0) throw new Error('ผลการเคลื่อนตัวในรายงานไม่ครบหรือไม่ใช่ตัวเลข');
      if (!Number.isInteger(item.solver?.iterations) || item.solver.iterations < 0) throw new Error('ข้อมูล iteration ไม่ถูกต้อง');
      for (const field of ['maxUtilization', 'maxUndrainedShearRatio']) if (item.summary[field] !== null && item.summary[field] !== undefined && (!finite(item.summary[field]) || item.summary[field] < 0)) throw new Error('ดัชนีกำลังไม่อยู่ในรูปแบบตัวเลขที่รองรับ');
      for (const field of ['tensionElements', 'excludedElements']) if (!Number.isInteger(item.summary[field]) || item.summary[field] < 0 || item.summary[field] > result.mesh.elements.length) throw new Error('จำนวนองค์ประกอบในผลสรุปไม่ถูกต้อง');
    }
  }
  return { project, result: result || null, hash: sha256Text(advancedProjectKey(project)) };
}

function table(headers, rows, cls = '') {
  return `<div class="table-wrap"><table class="${cls}"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const cellNumber = value => `<span class="number">${number(value)}</span>`;

const GEOMETRY_LABELS = {
  toeElevation: ['ระดับตีนลาด', 'm'], crestElevation: ['ระดับสัน', 'm'], slopeHV: ['ความลาด H:1V', 'H/V'], riverBench: ['ระยะแม่น้ำในโดเมน', 'm'], crestWidth: ['ความกว้างหลังสันในโดเมน', 'm'], foundationDepth: ['ความลึกฐาน', 'm'], segmentLength: ['ช่วงตามแนว Z', 'm'], rockThickness: ['ความหนาหินสำหรับแรงผิว', 'm'], sandThickness: ['ความหนาทรายกรองตามรูปตัด (ไม่เป็น element แยก)', 'm'], toeEmbedment: ['ตีนหินตามรูปตัด (ไม่เป็น element แยก)', 'm'],
};
const LOAD_LABELS = {
  surcharge: ['ความเข้ม surcharge ก่อนคูณเฟส', 'kPa'], surchargeWidth: ['ความกว้างโหลด X', 'm'], surchargeOffset: ['ระยะโหลดจากสัน', 'm'], surchargeLength: ['ความยาวโหลด Z', 'm'], rockUnitWeight: ['น้ำหนักจำเพาะหิน', 'kN/m³'],
};
const WATER_LABELS = { gammaW: ['น้ำหนักจำเพาะน้ำ', 'kN/m³'], referenceRiver: ['ระดับน้ำภายนอกอ้างอิง', 'm'], referenceGround: ['ระดับน้ำภายในอ้างอิง', 'm'] };

function parameterRows(group, labels) {
  return Object.entries(labels).map(([key, [label, unit]]) => [escapeHTML(label), cellNumber(group[key]), escapeHTML(unit), `<code>${key}</code>`]);
}
function provenanceLabel(p) {
  if (p.kind === 'user') return 'ค่าที่ผู้ใช้กำหนด/แก้ไข';
  if (p.kind === 'derived') return 'คำนวณประกอบ';
  if (p.kind === 'document') return 'อ้างอิงเอกสาร';
  return p.source ? 'ตัวเลขจากเอกสาร + สมมติฐานการตีความ' : 'ค่าทดลอง';
}
function usageLabel(material, key) {
  const use = materialFieldUsage(material, key);
  if (use === 'equilibrium') return 'ใช้ในสมดุล FEM';
  if (use === 'screening') return key === 'su' ? 'ดัชนี τmax/su หลังแก้ elastic' : 'เกณฑ์ c′–φ′ เฉพาะ element';
  return 'ทะเบียนเท่านั้น / ยังไม่ใช้ใน solver';
}
function materialsHTML(project) {
  return project.materials.map(material => {
    const original = material.sourceValues, used = project.layers.filter(l => l.materialId === material.id).map(l => l.name);
    const sourceLine = original?.url ? `<p class="source-values">ตารางหน้า ${escapeHTML(original.page)}: γ = <b>${number(original.gamma)}</b> kN/m³, c = <b>${original.c === null ? '— (ไม่ทราบ)' : number(original.c)}</b> kPa, φ = <b>${original.phi === null ? '— (ไม่ทราบ)' : number(original.phi)}</b>° · ต้นฉบับยังไม่ระบุ stress basis / saturated state ครบถ้วน</p>` : '<p class="source-values">วัสดุทดลอง ไม่มีชุดพารามิเตอร์นี้ในเอกสารโครงการที่ตรวจทาน</p>';
    return `<section class="material-section"><h3><span class="material-color" style="background:${escapeHTML(material.color)}"></span>${escapeHTML(material.name)} <small>${escapeHTML(material.id)}</small></h3><p class="subtle">Constitutive model: linear elastic · เกณฑ์กำลัง: ${material.strengthBasis === 'undrained' ? 'su diagnostic (ไม่ใช่ undrained FEM)' : 'effective c′–φ′ diagnostic'} · ${used.length ? `ใช้ใน ${escapeHTML(used.join(', '))}` : 'ยังไม่ได้มอบหมายให้ชั้นดิน'}</p>${sourceLine}${table(['พารามิเตอร์', 'ค่า / หน่วย', 'ใช้อย่างไร', 'ที่มาและความหมาย'], MATERIAL_FIELDS.map(field => {
      const provenance = getMaterialFieldProvenance(material, field.key);
      return [escapeHTML(field.label), `${cellNumber(material[field.key])} ${escapeHTML(field.unit)}`, escapeHTML(usageLabel(material, field.key)), `<b>${escapeHTML(provenanceLabel(provenance))}</b><br>${escapeHTML(provenance.note)}${provenance.source ? `<br><a href="${escapeHTML(provenance.source)}">แหล่งอ้างอิง${provenance.page ? ` หน้า ${escapeHTML(provenance.page)}` : ''}</a>` : ''}`];
    }), 'parameter-table')}</section>`;
  }).join('');
}

/** Self-contained, escaped HTML report; accepts input-only exports. */
export function buildAdvancedReport({ project: input, result = null, screenshot = null, view = null } = {}) {
  const { project, result: output, hash } = prepare(input, result);
  if (screenshot !== null && screenshot !== undefined && !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(screenshot)) throw new Error('ภาพรายงานต้องเป็น PNG/JPEG แบบ data URL เท่านั้น');
  const element = project.analysis.elementType === 'tet10' ? 'Tet10 · quadratic · 10 nodes' : 'Tet4 · linear · 4 nodes';
  const created = output?.createdAt || new Date().toISOString();
  const warnings = advancedWarnings(project);
  const sourceRows = Object.values(ADVANCED_SOURCES).map(source => [escapeHTML(source.title), escapeHTML(source.page), `<a href="${escapeHTML(source.url)}">เปิดต้นฉบับ</a>`, `<code class="hash">${escapeHTML(source.sha256)}</code>`]);
  const layerRows = project.layers.map((layer, index) => {
    const mat = project.materials.find(m => m.id === layer.materialId), stats = output?.mesh.layerStats?.find(l => l.id === layer.id);
    return [escapeHTML(layer.name), escapeHTML(mat?.name || layer.materialId), cellNumber(index ? project.layers[index - 1].bottomElevation : project.geometry.crestElevation), cellNumber(layer.bottomElevation), stats ? cellNumber(stats.elements) : '—', stats ? cellNumber(stats.volume) : '—'];
  });
  const phaseRows = project.phases.map(phase => [escapeHTML(phase.label), escapeHTML(phase.parentId || 'reference'), phase.enabled ? 'เปิด' : 'ปิด', cellNumber(phase.riverLevel), cellNumber(phase.groundwaterLevel), cellNumber(phase.surchargeFactor), cellNumber(phase.rockFactor), cellNumber(project.loads.surcharge * phase.surchargeFactor)]);
  const resultTable = output ? table(['เฟส', 'max |Δu| เทียบ reference<br>(mm)', 'max |Δu| เทียบแม่<br>(mm)', 'M–C ratio max<br>effective เท่านั้น', 'τmax/su max<br>ดัชนีทดลอง', 'แรงดึง / N/A<br>elements', 'Iterations / residual'], output.cases.map(item => [escapeHTML(item.label), cellNumber(item.summary.maxDisplacementMm), cellNumber(item.summary.maxPhaseDisplacementMm), cellNumber(item.summary.maxUtilization), cellNumber(item.summary.maxUndrainedShearRatio), `${number(item.summary.tensionElements)} / ${number(item.summary.excludedElements)}`, `${number(item.solver.iterations)}<br><code>${item.solver.relativeResidual.toExponential(4)}</code>`])) : '<div class="notice">รายงานชุดข้อมูล ยังไม่มีผล FEM ที่คำนวณตรงกับพารามิเตอร์ชุดนี้</div>';
  const viewCaption = view && typeof view === 'object' ? `เฟส ${escapeHTML(view.phaseId || '')} · field ${escapeHTML(view.field || '')} · ${view.deformed ? `รูปเคลื่อนตัวขยาย ×${escapeHTML(view.deformationScale)}` : 'รูปทรงเดิม'}` : 'ภาพหน้าจอที่แนบขณะส่งออก';
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHTML(project.name)} · Geotechnical review</title><style>
  :root{font-family:"Leelawadee UI","Tahoma",sans-serif;color:#24464f;background:#eef3f4;font-size:15px;line-height:1.75}*{box-sizing:border-box}body{margin:0}main{max-width:1140px;margin:28px auto;background:#fff;padding:38px 42px;box-shadow:0 5px 40px #1e424811;border:1px solid #d6e2e5}.top{display:flex;justify-content:space-between;gap:20px;border-bottom:2px solid #1c7268;padding-bottom:21px}.brand{font-weight:700;letter-spacing:2px;color:#296258}.kicker{font-size:11px;letter-spacing:1.5px;color:#7b989d}h1{font-size:27px;line-height:1.5;margin:13px 0 7px}h2{font-size:20px;margin:31px 0 12px;color:#285f63}h3{font-size:16px;margin:20px 0 7px;color:#37676a}h3 small{font-weight:400;color:#8ba0a3;font-size:12px}p{margin:6px 0 13px}a{color:#287c70;text-underline-offset:3px}small,.subtle{font-size:12px;color:#81969a}.stamp{font-size:11px;line-height:1.9;text-align:right;color:#83999c}.stamp b{display:block;background:#edf4ee;color:#487a60;padding:5px 9px;border:1px solid #d6e5d8}.hero-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:21px 0}.stat{background:#f1f6f5;padding:13px;border:1px solid #dce7e5;border-radius:6px}.stat span{font-size:11px;color:#7d969a;display:block}.stat b{font:23px/1.7 ui-monospace,monospace;color:#35676a}.notice{background:#f8f2e8;border-left:3px solid #b9975c;padding:13px 16px;color:#8b734f;font-size:13px;margin:17px 0;line-height:1.9}.notice b{font-weight:650}.table-wrap{width:100%;overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:12px;line-height:1.8;margin:10px 0 17px}th{text-align:left;background:#edf4f3;border:1px solid #d7e3e2;padding:9px 10px;color:#5d7d80;font-weight:600}td{vertical-align:top;border:1px solid #e1e9e8;padding:9px 10px;overflow-wrap:anywhere}.number,code{font-family:ui-monospace,monospace;font-size:11px;color:#456c78}.hash{word-break:break-all}.parameter-table td:nth-child(1){width:21%}.parameter-table td:nth-child(2){width:15%}.parameter-table td:nth-child(3){width:20%}.parameter-table td:nth-child(4){width:44%;font-size:11px;color:#779096}.source-values{background:#f5f7f1;color:#79886c;border:1px solid #e4e8d9;padding:9px 12px;font-size:12px}.material-color{display:inline-block;width:9px;height:20px;vertical-align:middle;margin-right:8px;border-radius:2px}.material-section{margin:25px 0 35px}.model-image{width:100%;max-height:620px;object-fit:contain;border:1px solid #dde7e9;background:#f7fafb}.caption{font-size:11px;color:#94a6ab;margin:3px 0 18px}.warnings{font-size:12px;color:#779196;padding-left:21px;line-height:1.9}.warnings li{margin:6px 0}.hash-box{background:#f4f7f8;border:1px solid #dfe8eb;padding:12px 15px;font-size:12px;margin:16px 0}.footer{margin-top:35px;border-top:1px solid #d9e4e7;padding-top:17px;font-size:11px;color:#8ba1a7}.print-button{border:0;border-radius:5px;background:#1c7568;color:white;font:inherit;font-size:13px;padding:8px 15px;cursor:pointer}.report-note{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;color:#769097}@media(max-width:760px){main{margin:0;padding:24px 17px;border:0}.top{flex-direction:column}.stamp{text-align:left}.hero-stats{grid-template-columns:1fr 1fr}h1{font-size:23px}table{min-width:650px}.parameter-table{min-width:750px}}@media print{@page{size:A4 landscape;margin:14mm}body{background:#fff}main{margin:0;padding:0;max-width:none;box-shadow:none;border:0}h2,h3{break-after:avoid}tr{break-inside:avoid}thead{display:table-header-group}table{font-size:10px;min-width:0}.table-wrap{overflow:visible}.parameter-table td:nth-child(4){font-size:9px}td,th{padding:6px 8px}.print-button{display:none}.hero-stats{break-inside:avoid}.notice,.source-values,.model-image{break-inside:avoid}.model-image{max-height:145mm}.footer{font-size:9px}.hash-box{break-inside:avoid}.material-section{margin-bottom:20px}}
  </style></head><body><main><header class="top"><div><div class="brand">RIVERBANK</div><div class="kicker">GEOTECHNICAL STUDIO / ENGINEERING REVIEW</div><h1>${escapeHTML(project.name)}</h1><p class="subtle">ชุดข้อมูล พารามิเตอร์ และผลวิเคราะห์สามมิติ · v${ADVANCED_VERSION}</p></div><div class="stamp"><b>${output ? 'ผลตรงกับข้อมูลและผ่านเกณฑ์ residual' : 'INPUT REGISTER · ยังไม่มีผล FEM'}</b><span>${escapeHTML(created)}</span><br><button class="print-button" id="print-report">พิมพ์ / บันทึก PDF</button></div></header>
  <div class="hero-stats"><div class="stat"><span>ชั้นดิน</span><b>${project.layers.length}</b></div><div class="stat"><span>วัสดุในทะเบียน</span><b>${project.materials.length}</b></div><div class="stat"><span>เฟสที่เปิด</span><b>${project.phases.filter(p => p.enabled).length}</b></div><div class="stat"><span>องค์ประกอบ ${escapeHTML(element.split(' · ')[0])}</span><b>${output ? number(output.mesh.elements.length, 0) : '—'}</b></div></div>
  <div class="notice"><b>ขอบเขตผล:</b> แบบจำลอง 3D ยืดหยุ่นเชิงเส้นหลายวัสดุ ค่า stiffness และรอยต่อชั้นดินเริ่มต้นเป็นค่าทดลอง ยังไม่ได้สอบเทียบภาคสนาม ไม่มี plasticity, Hardening Soil, consolidation หรือ global FS การใช้ Tet10 ตระกูลเดียวกับ PLAXIS 3D ยังไม่ยืนยันว่าให้ผลเทียบเท่า PLAXIS; ยังไม่ได้เปรียบเทียบโมเดลที่รันในโปรแกรมนั้นจริง</div>
  <div class="hash-box">SHA-256 ของพารามิเตอร์ที่รายงาน<br><code class="hash">${hash}</code></div>
  ${screenshot ? `<figure style="margin:20px 0"><img class="model-image" src="${screenshot}" alt="โมเดลสามมิติขณะส่งออกรายงาน"><figcaption class="caption">${viewCaption} · การขยายรูปทรงไม่เปลี่ยนค่าผลตัวเลข</figcaption></figure>` : ''}
  <h2>1. แบบจำลองและขอบเขต</h2><p>องค์ประกอบ: <b>${escapeHTML(element)}</b> · Mesh: <b>${escapeHTML(project.analysis.mesh)}</b> · ${output ? `${number(output.mesh.nodes.length, 0)} nodes / ${number(output.mesh.elements.length, 0)} elements` : 'จำนวนโหนดและองค์ประกอบจะปรากฏเมื่อคำนวณ'} · tolerance ${project.analysis.tolerance.toExponential(2)} / max iterations ${project.analysis.maxIterations}</p>
  ${table(['พารามิเตอร์รูปทรง', 'ค่า', 'หน่วย', 'ชื่อในข้อมูล'], parameterRows(project.geometry, GEOMETRY_LABELS))}
  <h3>ชั้นดินที่ใช้จริง</h3><p class="subtle">ระดับรอยต่อเป็น ${project.basis.layering === 'illustrative-horizontal' ? 'ชุดทดลอง' : 'ข้อมูลที่ผู้ใช้กำหนด'}; ยังไม่ได้ยืนยันจากผิวชั้นดินและสถานีหลุมเจาะ</p>${table(['ชั้นดิน', 'วัสดุ', 'ระดับบน (m)', 'ระดับล่าง (m)', 'Elements', 'Volume (m³)'], layerRows)}
  <p class="report-note">${escapeHTML(project.basis.notes)}</p>
  <h2>2. แรงกระทำ น้ำ และเฟสวิเคราะห์</h2>${table(['โหลด / น้ำ', 'ค่า', 'หน่วย', 'ชื่อในข้อมูล'], [...parameterRows(project.loads, LOAD_LABELS), ...parameterRows(project.water, WATER_LABELS)])}
  <p class="subtle">Reference: ตลิ่งเดิม ไม่มีหินและ surcharge; แรงดันน้ำภายในกำหนดจาก head โดยตรง ไม่ได้แก้การไหลซึมจากค่า k</p>${table(['เฟส', 'เทียบเฟสแม่', 'เปิด', 'Hr (m)', 'Hi (m)', '×q', '×หิน', 'q จริง (kPa)'], phaseRows)}
  <h2>3. ผลวิเคราะห์ที่ตรงกับข้อมูลชุดนี้</h2>${resultTable}<p class="subtle">Stress/u เป็นค่าเฉลี่ยใน element ส่วนดัชนีกำลังของ Tet10 ใช้ค่าสูงสุดที่จุด Gauss; Δu เทียบ reference เป็นผลต่างจากสมดุลอ้างอิงเดียวกัน; Δu เทียบแม่เป็นผลต่างระหว่างสมดุลอิสระ ไม่ใช่ plastic history หรือค่าการทรุดตัวสะสมที่ตรวจวัดจริง Stress ใน JSON ใช้แรงดึงบวก และช่อง contour แรงอัดบวกจะแปลงเครื่องหมายให้ตามคำอธิบาย</p>
  ${output ? `<h3>ข้อมูลสภาวะอ้างอิง</h3><p class="subtle">Hr ${number(output.reference.riverLevel)} m / Hi ${number(output.reference.groundwaterLevel)} m · residual ${output.reference.solver.relativeResidual.toExponential(4)} · ความเค้นจาก gravity elasticity ไม่ใช่ K₀ procedure</p><h3>ข้อสังเกตจากแต่ละกรณี</h3>${output.cases.map(item => `<h3>${escapeHTML(item.label)}</h3><ul class="warnings">${(item.warnings || []).map(w => `<li>${escapeHTML(w)}</li>`).join('') || '<li>ไม่มีข้อความเพิ่มเติมจาก solver สำหรับกรณีนี้</li>'}</ul>`).join('')}` : ''}
  <h2>4. ทะเบียนพารามิเตอร์ทุกวัสดุ</h2><p class="subtle">E′, ν′ และ γ ใช้ในสมดุล FEM; c′/φ′ และ su เป็นดัชนีกำลังแยกฐานหลังแก้สมการ; kx/ky/kz, K₀ และ ψ เป็นข้อมูลเตรียมโมเดลที่ยังไม่ใช้ใน solver</p>${materialsHTML(project)}
  <h2>5. หลักฐานต้นฉบับ</h2>${table(['เอกสาร', 'หน้าอ้างอิง', 'ลิงก์', 'SHA-256'], sourceRows)}<p class="notice">ระดับน้ำในรูปตัดรายการหน้า 16 กับแบบ ST-01/SD-02 ยังไม่ตรงกัน และผลต่างไม่เป็นค่าคงที่ การเลือกชุดระดับและ datum ต้องให้ผู้ออกแบบยืนยัน ค่า FS 3.378 / 2.588 / 2.164 เป็นผลที่เอกสารเดิมรายงาน ยังไม่ได้คำนวณยืนยันซ้ำด้วยโปรแกรมนี้</p>
  <h2>6. สมมติฐานและข้อจำกัดที่ต้องทบทวน</h2><ul class="warnings">${warnings.map(w => `<li>${escapeHTML(w)}</li>`).join('')}</ul><h2>7. การตรวจสอบโดยวิศวกร</h2><p>ยังไม่ได้อนุมัติแบบ โปรดตรวจความไวต่อขนาดเมช เงื่อนไขขอบเขต และพารามิเตอร์ดิน เทียบผลกับข้อมูลตรวจวัดจริง</p><p>ผู้ตรวจ ____________________ วันที่ __________ ข้อสังเกต ____________________</p><footer class="footer">สร้างจาก S6006 Geotechnical Studio ${ADVANCED_VERSION} · รายงานเก็บข้อมูลและผลคำนวณเพื่อทบทวนร่วมกับวิศวกรผู้ออกแบบ · การลู่เข้าของสมการยังไม่ใช่การรับรองความมั่นคงของโครงการ</footer></main><script>document.getElementById('print-report').addEventListener('click',()=>window.print());</script></body></html>`;
}

function csvCell(value) {
  if (typeof value === 'number') return finite(value) ? String(value) : '';
  let text = value === null || value === undefined ? '' : String(value);
  // Spreadsheet software may evaluate formula-leading text even inside quotes.
  if (/^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Rectangular phase summary, UTF-8 BOM and formula-safe textual cells. */
export function advancedResultsCsv({ project: input, result = null } = {}) {
  const { project, result: output, hash } = prepare(input, result);
  if (!output) throw new Error('ยังไม่มีผล FEM ที่ตรงกับข้อมูลปัจจุบัน');
  const columns = ['phase_id', 'phase_label', 'parent_id', 'river_level_m', 'groundwater_level_m', 'surcharge_factor', 'rock_factor', 'max_delta_u_reference_mm', 'max_delta_u_parent_mm', 'max_effective_mc_ratio', 'max_su_diagnostic_ratio', 'tension_elements', 'excluded_elements', 'iterations', 'relative_residual', 'project_sha256', 'element_type', 'mesh_nodes', 'mesh_elements'];
  const rows = output.cases.map(item => [item.id, item.label, item.parentId || 'reference', item.riverLevel, item.groundwaterLevel, item.surchargeFactor, item.rockFactor, item.summary.maxDisplacementMm, item.summary.maxPhaseDisplacementMm, item.summary.maxUtilization, item.summary.maxUndrainedShearRatio, item.summary.tensionElements, item.summary.excludedElements, item.solver.iterations, item.solver.relativeResidual, hash, project.analysis.elementType || 'tet4', output.mesh.nodes.length, output.mesh.elements.length]);
  return '\uFEFF' + [columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** English review sheet. Preserve input names and source-language notes verbatim. */
export function buildEnglishReport({project: input, result=null, verification=null}) {
  const {project,result:output,hash} = prepare(input,result);
  const encode = data=>escapeHTML(JSON.stringify(data,null,2));
  const config = {...project, materials:undefined};
  const cases = output ? [output.reference,...output.cases] : [];
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>GeoFlow · ${escapeHTML(project.name)}</title>
  <style>body{max-width:1050px;margin:auto;padding:4%;font:15px/1.5 Arial;color:#173c46}h2{margin-top:28px}th,td{padding:7px;border-bottom:1px solid #cedee2;text-align:left}table{border-collapse:collapse;width:100%}pre{font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;background:#f0f5f6;padding:1em}tr,h2{break-inside:avoid}h2{break-after:avoid}@media print{button{display:none}body{padding:0;font-size:11px}}</style>
  <button onclick="window.print()">Print / Save PDF</button>
  <h1>${escapeHTML(project.name)}</h1><p>Engineering calculation · ${output?'Numerical review only':'Input review only. No solution attached.'}</p>
  <p>Objective: compare equilibrium responses to river levels and loading. Layered isotropic linear elasticity with prescribed water heads. Three displacement DOFs per node. The bottom is fixed and lateral boundaries restrain normal displacement. Gravity, equivalent riprap weight, external hydrostatic pressure and crest surcharge enter the load vector. The stiffness integral ∫BᵀDB dV relates displacements to nodal loads. Independent PCG equilibrium solutions share an elastic reference configuration.</p>
  <p>X across bank, Y upward, Z along bank. Coordinates in m, force in kN, stress and pressure in kPa. Tensile stress positive. Material strength parameters only support local diagnostics.</p>
  <pre>${encode({application:'GeoFlow AI 5.0.0-rc.1',engine:output?.engineVersion,projectSHA256:hash,calculated:output?.createdAt,reported:new Date().toISOString(),sources:ADVANCED_SOURCES})}</pre>
  <h2>Solver and results</h2>
  ${output?`<p>${output.mesh.elements.length} ${escapeHTML(output.elementType)} elements · ${output.mesh.nodes.length} nodes. Maxima from nodal displacement norms. The reference row is absolute from an artificial stress-free configuration. Other rows use displacement relative to the reference and the stated parent.</p>
  ${table(['Case','Parent','Max (mm)','Max increment (mm)','Iterations','Relative residual'],cases.map((c,i)=>[escapeHTML(c.id),i?escapeHTML(c.parentId||'reference'):'—',number(c.summary.maxDisplacementMm),i?number(c.summary.maxPhaseDisplacementMm):'—',number(c.solver.iterations),number(c.solver.relativeResidual)]))}
  <h2>Assumptions, limitations and solver warnings</h2><ul>${[...output.assumptions,...cases.flatMap(c=>c.solver.warnings||[])].map(line=>'<li>'+escapeHTML(line)+'</li>').join('')}</ul>`:'Run analysis to obtain results.'}
  <h2>Independent reference checks</h2>
  <p>Separate Tet10 verification cases. These do not establish accuracy for this site. Mesh, boundary, material and groundwater sensitivity for this project remain pending.</p>
  ${verification?table(['Test','FEM','Reference','Unit','Error','Status'],verification.checks.map(c=>[escapeHTML(c.title),number(c.actual),number(c.expected),escapeHTML(c.unit),number(c.error),c.passed?'Pass':'Fail'])):'Not run'}
  <h2>Inputs, phases and solver settings</h2><pre>${encode(config)}</pre>
  <h2>Material parameters and data sources</h2>
  ${project.materials.map(m=>'<h3>'+escapeHTML(m.name)+'</h3>'+table(['Property','Value','Unit','Source'],MATERIAL_FIELDS.map(f=>[escapeHTML(f.key),number(m[f.key]),escapeHTML(f.unit),escapeHTML(getMaterialFieldProvenance(m,f.key).note)]))).join('')}
  <h2>Review required</h2><p>No field validation or design approval. Engineer __________________ Date __________</p>
  <p>Comments and disposition ________________________________________________________</p></html>`;
}
