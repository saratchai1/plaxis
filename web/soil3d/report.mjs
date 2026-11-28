import { SOURCE, ENGINE_VERSION, projectWarnings } from './project.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const number = (value, digits = 4) => Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: digits }) : '—';
const scientific = value => Number.isFinite(value) ? value.toExponential(3) : '—';
const sum = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const fields = {
  geometry: {
    toeElevation: ['ระดับตีนลาด', 'm (datum สมมติ)'], crestElevation: ['ระดับสัน', 'm (datum สมมติ)'], slopeHV: ['ลาด H:1V', 'H/V'],
    riverBench: ['ระยะขอบเขตด้านแม่น้ำ', 'm'], crestWidth: ['ระยะขอบเขตหลังสัน (ไม่ใช่ความกว้างทางเดิน)', 'm'], foundationDepth: ['ความลึกฐานใต้ตีนลาด', 'm'], segmentLength: ['ความยาวช่วงจำลอง 3D', 'm'],
    rockThickness: ['ความหนาหินตั้งฉากลาด', 'm'], sandThickness: ['ชั้นทราย — บริบท ไม่ใช่ FE อีกวัสดุ', 'm'], toeEmbedment: ['ความลึกตีนเขื่อน — บริบท ไม่ใช่ FE อีกวัสดุ', 'm'],
  },
  material: { E: ['Young’s modulus E', 'kPa'], nu: ['Poisson’s ratio ν', '—'], gammaDry: ['γdry', 'kN/m³'], gammaSat: ['γsat', 'kN/m³'], c: ['cohesion c′ ที่สมมติสำหรับ effective stress', 'kPa'], phi: ['friction angle φ′ ที่สมมติสำหรับ effective stress', '°'] },
  loads: { surcharge: ['แรงกดเพิ่มในกรณีศึกษา (อ้างอิงไม่มีแรงนี้)', 'kPa'], surchargeWidth: ['ความกว้างแปลงแรงกดหลังสัน', 'm'], surchargeOffset: ['ระยะเริ่มแปลงแรงกดจากสัน', 'm'], surchargeLength: ['ความยาวแปลงแรงกดกลางช่วง 3D', 'm'], rockUnitWeight: ['น้ำหนักจำเพาะหิน', 'kN/m³'] },
  water: { gammaW: ['น้ำหนักจำเพาะน้ำ', 'kN/m³'], referenceRiver: ['ระดับน้ำภายนอกในสภาวะอ้างอิง', 'm'], referenceGround: ['ระดับน้ำภายในที่สมมติในสภาวะอ้างอิง', 'm'] },
  analysis: { mesh: ['ขนาด mesh', '—'], tolerance: ['เกณฑ์ residual ของ PCG', '—'], maxIterations: ['จำนวนรอบสูงสุด', '—'] },
};

function validResult(result) {
  if (!result?.project || !Array.isArray(result?.cases) || !result.cases.length || result.cases.some(c => !c.solver?.converged)) throw new Error('ส่งออกได้เฉพาะผลคำนวณที่ลู่เข้าและมีข้อมูลโครงการครบ');
}

export function buildReportHtml(result, { imageDataUrl = '' } = {}) {
  validResult(result);
  const p = result.project;
  const assumptions = [...new Set([...projectWarnings(p), ...(result.assumptions || [])])];
  const img = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(imageDataUrl) ? `<img class="model" src="${esc(imageDataUrl)}" alt="ภาพมุมมองแบบจำลองขณะส่งออกรายงาน — ดูชื่อกรณีและสเกลจากหน้าจอ"/><p class="small">ภาพบันทึกมุมมองขณะส่งออก ไม่ใช่รูปมาตราส่วนสำหรับก่อสร้าง</p>` : '';
  const basis = p.basis.soil === 'illustrative' ? 'ค่าดินทดลอง — ยังไม่ใช่ค่าที่ตรวจรับรองสำหรับ S6006' : 'ค่าดินที่ผู้ใช้กำหนด — โปรแกรมไม่ได้รับรองเอกสารอ้างอิง';
  const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const summary = table(['กรณี', 'น้ำแม่น้ำ / ภายใน (m)', 'max |Δu| (mm)', 'max utilization*', 'เกินกำลัง / แรงดึง / N/A (element)'], result.cases.map(c => [esc(c.label), `${number(c.riverLevel, 2)} / ${number(c.groundwaterLevel, 2)}`, number(c.summary?.maxDisplacementMm), number(c.summary?.maxUtilization), `${number(c.summary?.yieldedElements, 0)} / ${number(c.summary?.tensionElements, 0)} / ${number(c.summary?.excludedElements, 0)}`]));
  const applicability = table(['กรณี', 'max strain norm (ไม่มีหน่วย)', 'min principal compression (kPa)', 'ข้อความตรวจทาน'], result.cases.map(c => [esc(c.label), scientific(c.summary?.maxStrainMagnitude), number(c.summary?.minimumPrincipalCompression), [...(c.warnings || []), ...(c.solver?.warnings || [])].map(esc).join('<br>') || 'ต้องตรวจสมมติฐานและความไวของแบบจำลอง']));
  const convergence = table(['กรณี', 'รอบ PCG', 'relative residual', 'relative force imbalance'], result.cases.map(c => [esc(c.label), number(c.solver?.iterations, 0), scientific(c.solver?.relativeResidual), scientific(sum(c.solver?.reactionBalance))]));
  const forceRows = result.cases.map(c => [esc(c.label), ...(c.solver?.externalForce || []).map(v => number(v, 5)), ...(c.solver?.supportReaction || []).map(v => number(v, 5))]);
  const forces = forceRows.every(r => r.length === 7) ? table(['กรณี', 'Fx', 'Fy', 'Fz', 'Rx', 'Ry', 'Rz'], forceRows) : '';
  const sections = Object.entries(fields).map(([group, labels]) => {
    const rows = Object.entries(labels).map(([key, [label, unit]]) => {
      const value = p[group][key];
      let origin = 'สมมติ/ผู้ใช้กำหนด';
      if (group === 'geometry' && key in SOURCE.geometry) origin = value === SOURCE.geometry[key] ? 'ตรงรูปตัดอ้างอิง S6006' : 'ผู้ใช้เปลี่ยนจากรูปตัดอ้างอิง';
      if (group === 'analysis') origin = 'การตั้งค่าตัวคำนวณ';
      return [esc(label), esc(typeof value === 'number' ? (key === 'tolerance' ? scientific(value) : number(value, 8)) : value), esc(unit), esc(origin)];
    });
    const title = { geometry: 'รูปทรงและขอบเขต', material: 'วัสดุดินเนื้อเดียว', loads: 'น้ำหนักบรรทุก', water: 'สภาวะน้ำอ้างอิง', analysis: 'การคำนวณ' }[group];
    return `<section><h2>${title}</h2>${table(['รายการ', 'ค่า', 'หน่วย', 'ที่มา'], rows)}</section>`;
  }).join('');
  const caseInputs = table(['รหัส', 'กรณี', 'ระดับแม่น้ำ (m)', 'ระดับน้ำภายในที่สมมติ (m)'], p.scenarios.map(c => [esc(c.id), esc(c.label), number(c.riverLevel, 8), number(c.groundwaterLevel, 8)]));
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.name)} — รายงานการศึกษา 3D</title><style>
  *{box-sizing:border-box}body{font-family:Tahoma,"Noto Sans Thai",Arial,sans-serif;color:#18303d;max-width:1120px;margin:32px auto;padding:0 28px;line-height:1.65;font-size:15px}h1{font-size:28px;margin:8px 0}h2{font-size:20px;margin:28px 0 12px}h3{font-size:17px}p{margin:10px 0}.brand{font-size:13px;letter-spacing:.12em;color:#187c7a;font-weight:700}.lead{background:#e9f5f2;border-left:5px solid #167976;padding:16px 20px}.basis{background:#fff5e0;border:1px solid #e7c584;padding:14px}.small{font-size:12px;color:#566976}.meta{font-size:12px;overflow-wrap:anywhere}.model{display:block;width:100%;max-height:460px;object-fit:contain;background:#eaf1f4;border:1px solid #cedde2}table{width:100%;border-collapse:collapse;font-size:13px;margin:12px 0 22px}th{text-align:left;background:#eaf0f3;color:#244455}th,td{padding:9px;border:1px solid #d8e2e7;vertical-align:top;overflow-wrap:anywhere}tr{break-inside:avoid}th{font-weight:600}a{color:#116c78}li{margin:7px 0}.formula{font-family:Georgia,serif;background:#f3f7f8;padding:12px}.foot{margin-top:32px;border-top:1px solid #c9d9df;padding-top:12px}button{border:0;background:#153b51;color:white;padding:12px 20px;border-radius:6px;font-size:15px;cursor:pointer}@media print{body{margin:0;max-width:none;padding:0;font-size:10pt}h1{font-size:20pt}h2{font-size:14pt;break-after:avoid}p,li{orphans:3;widows:3}table{font-size:8.5pt}th,td{padding:6px}.noprint{display:none}.model{max-height:290px}@page{size:A4;margin:16mm}}
  </style></head><body><button class="noprint" onclick="window.print()">พิมพ์ / บันทึก PDF</button><p class="brand">RIVERBANK 3D · S6006</p><h1>${esc(p.name)}</h1><p>${esc(SOURCE.project)} · ${esc(SOURCE.location)}</p><div class="lead"><b>รายงานการศึกษาแบบจำลอง 3D ยืดหยุ่นเชิงเส้น</b><br>วิเคราะห์การตอบสนองต่อการเปลี่ยนระดับน้ำและโหลดเพิ่มบนดินสมมติเนื้อเดียว ไม่ใช่รายงานรับรองความมั่นคงของโครงการ</div><p class="basis"><b>${esc(basis)}</b><br>${esc(p.basis.soilReference || 'ยังไม่ระบุรายงานสำรวจดิน/การเลือกพารามิเตอร์')}<br>${esc(p.basis.notes)}</p><p class="meta">Engine ${esc(result.engineVersion || ENGINE_VERSION)} · เวลาคำนวณ ${esc(result.createdAt || 'ไม่ระบุ')}<br>Input SHA-256: ${esc(result.projectHash || 'ไม่ระบุ')}</p>${img}
  <section><h2>ผลเปรียบเทียบจากสภาวะอ้างอิง</h2><p>อ้างอิงระดับแม่น้ำ ${number(p.water.referenceRiver, 2)} m และระดับน้ำภายในที่สมมติ ${number(p.water.referenceGround, 2)} m โดยไม่มีโหลดเพิ่ม สภาวะอ้างอิงมีน้ำหนักดิน หินบนลาด และแรงน้ำอยู่แล้ว แต่ละกรณีเพิ่มแรงกด ${number(p.loads.surcharge)} kPa บนแปลงที่ระบุ พร้อมเปลี่ยนระดับน้ำ ค่า Δu คือผลต่างระหว่างสมดุลของกรณีนั้นกับสมดุลอ้างอิง ไม่ใช่การทรุดตัวสะสมหลังการก่อสร้าง</p>${summary}<p class="small">* utilization คำนวณจาก effective principal stresses ของแต่ละ element เฉพาะสถานะอัดที่ใช้สูตรได้ ไม่ใช่ค่า FS ทั้งลาด ค่าตั้งแต่ 1 บ่งชี้ว่าความเค้นยืดหยุ่นแตะ/เกินเกณฑ์กำลังที่กำหนด; element ที่มีแรงดึงหรือกำลังต้านทานไม่เป็นบวกแสดงเป็น N/A และไม่นำมาลดค่าสูงสุด</p><p>จำนวน node ${number(result.mesh?.nodes?.length, 0)} · Tet4 element ${number(result.mesh?.elements?.length, 0)} · ความยาวช่วงจำลอง ${number(p.geometry.segmentLength)} m; ความยาวตามรายการปริมาณ 1,000 m และหน้าปกแบบ 1,195 m เป็นคนละขอบเขตข้อมูล</p></section>
  <section><h2>สมการและความหมายของผล</h2><p class="formula">K u = f<sub>body</sub> + f<sub>surface</sub> + ∫ Bᵀ [p,p,p,0,0,0]ᵀ dV<br>σ′ = D ε(u), &nbsp; σ = σ′ − p I, &nbsp; p = γ<sub>w</sub> max(h<sub>internal</sub> − y, 0)<br>U = (σ′₁ − σ′₃) / [2c′ cos φ′ + (σ′₁ + σ′₃) sin φ′]</p><p>สมการ FE ใช้ tension-positive; ในสูตร U เปลี่ยน principal stress เป็น compression-positive และเรียง σ′₁ ≥ σ′₃ แรงน้ำภายนอกเป็นแรงตั้งฉากเข้าสู่ผิว น้ำหนักหินบนลาดลดด้วยแรงลอยตัวในส่วนจมน้ำ ตัวคำนวณไม่มีความสัมพันธ์พลาสติก ไม่มีการลดกำลังเพื่อหาจุดวิบัติ และไม่มีผลวิเคราะห์โครงสร้างคอนกรีต</p></section>
  <section><h2>การลู่เข้าและสมดุลแรง</h2>${convergence}<p>relative residual ตรวจเฉพาะ degree of freedom ที่เป็นอิสระ; relative force imbalance ตรวจผลรวมแรงภายนอกและแรงปฏิกิริยา เงื่อนไขเหล่านี้ตรวจการแก้สมการ ไม่ได้ตรวจความถูกต้องของค่าดินหรือขอบเขตโครงการ</p>${forces ? `<h3>แรงรวม / แรงปฏิกิริยา (kN)</h3>${forces}` : ''}<h3>ขอบเขตการตีความความเค้นและความเครียด</h3>${applicability}<p>N/A นับ element ที่ไม่สามารถนิยาม utilization ได้ทั้งหมด รวมแรงดึงและกำลังต้านทานไม่เป็นบวก ค่า strain norm เป็น Frobenius norm ของ tensor ความเครียดทั้งหมดจากสมดุลยืดหยุ่น เกณฑ์แจ้งเตือน 0.01 ใช้ชี้ให้ตรวจสมมติฐาน small strain ไม่ใช่ค่าการยอมรับตามมาตรฐานออกแบบ</p></section>
  ${sections}<section><h2>ข้อมูลระดับน้ำของแต่ละกรณี</h2>${caseInputs}<p>${esc(SOURCE.datum)} ระดับน้ำแม่น้ำ 99.10 / 97.30 / 87.40 m เป็นตัวเลขจากเอกสารเดิม (ระดับสำรวจเมื่อ 1 พ.ย. 2560) ระดับน้ำภายในและรูปแบบการลดน้ำเป็นสมมติฐานแบบจำลอง ไม่ใช่ผลตรวจวัด piezometer และไม่ใช่สภาพน้ำปัจจุบัน</p></section>
  <section><h2>สมมติฐานและขอบเขตการใช้</h2><ul>${assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul><p>ก่อนใช้ประกอบการตัดสินใจโครงการ ต้องตรวจรายงานเจาะสำรวจดิน การแบ่งชั้นดินและ drainage basis รูปตัดจริงตามสถานี ระดับน้ำภายใน/การลดระดับน้ำ ขนาดขอบเขตและ mesh รวมถึงตรวจเสถียรภาพรวม การกัดเซาะ ฐานรากและโครงสร้างประกอบด้วยวิธีที่เหมาะกับโครงการ</p></section>
  <section><h2>เอกสารอ้างอิงและที่มา</h2><ul><li><a href="${SOURCE.drawing.url}">${esc(SOURCE.drawing.title)}</a> · PDF หน้า ${esc(SOURCE.drawing.pages)}</li><li><a href="${SOURCE.calculation.url}">${esc(SOURCE.calculation.title)}</a> · ตารางวัสดุหน้า 16; ค่า FS เดิมไม่ได้ถูกนำมาเป็นผลคำนวณของโปรแกรมนี้</li><li><a href="${SOURCE.audit.url}">โครงการ S6006 ที่ตรวจสอบไว้ก่อนหน้า</a></li><li><a href="https://docs.fenicsproject.org/dolfinx/main/python/demos/demo_elasticity.html">FEniCS Project: 3D linear elasticity and weak form</a></li><li><a href="https://docs.itascacg.com/itasca930/3dec/docproject/source/theory/fluid/fluid_porepress.html">Itasca: effective stress sign convention</a></li></ul></section><p class="foot small">รายงานนี้เก็บ snapshot ข้อมูลที่ใช้คำนวณไว้กับผล การแก้ข้อมูลในโปรแกรมภายหลังไม่เปลี่ยนรายงานนี้ ไม่มีการเรียก PLAXIS หรือส่งข้อมูลคำนวณไปยังเซิร์ฟเวอร์</p></body></html>`;
}

/** Long-form CSV: a row for every case summary, node displacement and element stress. */
export function resultsCsv(result) {
  validResult(result);
  const quote = value => {
    let text = value === null || value === undefined ? '' : String(value);
    // Prevent spreadsheet formula execution from imported project/scenario names.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const rows = [['record_type', 'project', 'input_sha256', 'case_id', 'case_name', 'item_index_0based', 'x_m', 'y_m', 'z_m', 'quantity', 'value', 'unit', 'basis']];
  const push = (type, c, i, xyz, quantity, value, unit, basis = '') => rows.push([type, result.project.name, result.projectHash, c.id, c.label, i, ...xyz, quantity, value, unit, basis]);
  for (const c of result.cases) {
    for (const [key, unit] of [['maxDisplacementMm','mm'],['maxUtilization','ratio'],['yieldedElements','count'],['tensionElements','count'],['excludedElements','count'],['maxStrainMagnitude','strain'],['minimumPrincipalCompression','kPa']]) push('summary', c, '', ['','',''], key, c.summary[key], unit, 'snapshot; local utilization is not global FoS');
    push('solver', c, '', ['','',''], 'relativeResidual', c.solver.relativeResidual, 'ratio');
    push('solver', c, '', ['','',''], 'iterations', c.solver.iterations, 'count');
    push('water', c, '', ['','',''], 'riverLevel', c.riverLevel, 'm', 'drawing assumed datum');
    push('water', c, '', ['','',''], 'groundwaterLevel', c.groundwaterLevel, 'm', 'prescribed internal head');
    c.displacements.forEach((u, i) => {
      const xyz = result.mesh.nodes[i];
      ['dx','dy','dz'].forEach((key, k) => push('node', c, i, xyz, key, u[k], 'm', 'incremental from reference'));
      push('node', c, i, xyz, 'magnitude', c.magnitude[i], 'm', 'incremental from reference');
    });
    c.effectiveStress.forEach((stress, i) => {
      const xyz = [0,1,2].map(k => result.mesh.elements[i].reduce((total, n) => total + result.mesh.nodes[n][k], 0) / 4);
      ['xx','yy','zz','xy','yz','zx'].forEach((key, k) => push('element', c, i, xyz, 'effective_stress_'+key, stress[k], 'kPa', 'absolute equilibrium; tension positive'));
      push('element', c, i, xyz, 'mc_utilization', c.utilization[i], 'ratio', c.utilization[i] === null ? 'N/A: tension or nonpositive capacity' : 'local compression-positive principal-stress screen; not global FoS');
    });
  }
  return '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\r\n');
}
