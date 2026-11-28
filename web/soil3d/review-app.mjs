import { DOCUMENTS, EVIDENCE, SOURCE_QUESTIONS } from './review-evidence.mjs';
import { REVIEW_DEFAULTS, REVIEW_FIELDS, calculateReview } from './review-calcs.mjs';
import { createReviewProject, resultsMatchReview } from './review-bridge.mjs';
import { searchQuestions } from './review-qa.mjs';
import { reviewReport, reviewJSON } from './review-report.mjs';
import { createAnalysisController } from './controller.mjs';
import { buildMesh } from './fem.mjs';
import { createViewer } from './viewer.mjs';

const symbols = {
  home: '<path d="m3 10 9-7 9 7v10H3Zm6 10v-7h6v7"/>',
  formula: '<path d="M19 4h-9v16H5M7 9h8m3 5 4 6m0-6-4 6"/>',
  book: '<path d="M3 4h5a4 4 0 0 1 4 3 4 4 0 0 1 4-3h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Zm9 3v14"/>',
  chat: '<path d="M21 4H3v13h5l4 4 4-4h5ZM7 8h10M7 12h7"/>',
  cube: '<path d="m12 3 9 5v9l-9 5-9-5V8Zm0 10 9-5M3 8l9 5v9"/>',
  checklist: '<path d="M10 5h11M10 12h11M10 19h11M2 5l2 2 3-4M2 12l2 2 3-4M2 19l2 2 3-4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  present: '<path d="M3 4h18v13H3Zm9 13v5m-5 0h10M8 13V9m4 4V7m4 6V8"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  left: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  section: '<path d="M3 19V6l5 6h5l8-9v16ZM3 22h18"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  external: '<path d="M14 3h7v7m0-7L10 14M9 5H3v16h16v-6"/>',
  scan: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M5 12h14m-9-5h6m-6 10h6"/>',
  reset: '<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  play: '<path d="m8 4 12 8-12 8Z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  file: '<path d="M14 3H5v18h14V8Zm0 0v5h5M8 12h8M8 16h5"/>',
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (symbols[name] || symbols.file) + '</svg>';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fmt = (value, precision = 3) => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en-US', {minimumFractionDigits: precision, maximumFractionDigits: precision}) : '—';
const raw = value => value === null || value === undefined ? '—' : typeof value === 'number' ? value.toLocaleString('en-US', {maximumFractionDigits: 6}) : String(value);
const q = selector => document.querySelector(selector);
const qa = selector => [...document.querySelectorAll(selector)];
const sourceById = new Map(EVIDENCE.map(item => [item.id, item]));
const documentById = new Map(DOCUMENTS.map(item => [item.id, item]));
const names = {overview:'ภาพรวมโครงการ',calculations:'รายการคำนวณ',evidence:'หลักฐานต้นฉบับ',questions:'ถามจากโครงการ',model:'วิเคราะห์ 3D',review:'ประเด็นร่วมตรวจ'};
const shortCases = {current:'ค่าที่กำลังตรวจ',high:'น้ำสูง',low:'น้ำต่ำ',drawdown:'ลดน้ำภายนอก'};
const steps = [
  {page:'overview', title:'เริ่มจากโครงการและหลักฐานจริง', note:'อธิบายชนิดโครงสร้าง แล้วชี้ผลเสถียรภาพเดิมว่าเป็นค่าจากเอกสาร'},
  {page:'calculations', title:'เปลี่ยนตัวแปร แล้วตรวจสมการตาม', note:'ลองเปลี่ยนระดับน้ำหรือความลาด ดูผลตัวเลขและหน่วยที่คำนวณใหม่'},
  {page:'evidence', title:'เปิดประเด็นที่ต้องยืนยันจากต้นฉบับ', note:'เปิด “รูปตัดสำรวจในรายการคำนวณ” แล้วเทียบระดับน้ำกับแบบ'},
  {page:'questions', title:'ถามคำถามที่วิศวกรต้องการรู้', note:'ลองถามค่า FoS, ค่ากำลังดิน หรือการลดระดับน้ำ แล้วเปิดหลักฐานของคำตอบ'},
  {page:'model', title:'เปรียบเทียบ 4 กรณีน้ำด้วย 3D', note:'กดคำนวณ เลือกกรณี แล้วอ่าน Δu, residual และข้อจำกัดควบคู่กัน'},
  {page:'review', title:'สรุปงานที่ทำได้และข้อมูลที่ต้องยืนยัน', note:'ใช้ประเด็นร่วมตรวจเป็นวาระประชุม แล้วดาวน์โหลดรายงานจากข้อมูลในหน้าจอนี้'},
];
let inputs = {...REVIEW_DEFAULTS};
let review = calculateReview(inputs);
let project = null, previewMesh = null, results = null;
let activePage = 'overview', activeCase = 'current', running = false, runGeneration = 0;
let elapsedMs = null, stale = false, previewTimer, toastTimer, previewInputKey = '';
let lastQuestion = '', lastAnswers = null, allQuestions = false;
let presentationIndex = -1;
let viewOptions = {field:'material',mesh:false,deform:false,water:true,exaggeration:50};
const dialog = q('#evidence-dialog');
const heroViewer = createViewer(q('#hero-canvas'));
const modelViewer = createViewer(q('#model-canvas'), {
  onSelect: node => {
    q('#node-information').innerHTML = node ? '<strong>Node ' + (node.index + 1) + '</strong><br>X ' + fmt(node.coordinates[0],2) + ' · Y ' + fmt(node.coordinates[1],2) + ' · Z ' + fmt(node.coordinates[2],2) + ' m<br>Δu ' + fmt(node.magnitudeMm,4) + ' mm' : 'คลิกโหนดในภาพเพื่ออ่านค่า';
  },
  onLegend: renderLegend,
});
const controller = createAnalysisController({onProgress: progress => {
  const percent = Math.max(0, Math.min(100, Number(progress?.percent) || 0));
  q('#progress-fill').style.width = percent + '%';
  q('#progress-number').textContent = Math.round(percent) + '%';
  q('#progress-message').textContent = progress?.message || 'กำลังแก้ระบบสมการ FEM';
}});

function renderIcons() {
  qa('[data-icon]').forEach(node => { if (!node.querySelector('svg')) node.innerHTML = icon(node.dataset.icon); });
}
function toast(message, error = false) {
  const box = q('#toast');
  box.textContent = message; box.className = 'toast show' + (error ? ' error' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { box.className = 'toast'; }, 5000);
}
function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], {type:(type || 'application/json') + ';charset=utf-8'}));
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
function setPage(page, {scroll = true} = {}) {
  if (!Object.hasOwn(names, page)) return;
  activePage = page;
  if (presentationIndex >= 0) {
    presentationIndex = steps.findIndex(step => step.page === page);
    const step = steps[presentationIndex];
    q('#presentation-counter').textContent = String(presentationIndex + 1).padStart(2,'0') + ' / 06';
    q('#presentation-title').textContent = step.title; q('#presentation-note').textContent = step.note;
    q('[data-action="present-prev"]').disabled = presentationIndex === 0;
    q('[data-action="present-next"]').innerHTML = presentationIndex === steps.length - 1 ? 'จบการนำเสนอ ' + icon('checklist') : 'ถัดไป ' + icon('arrow');
  }
  qa('[data-page]').forEach(node => { const active = node.dataset.page === page; node.hidden = !active; node.classList.toggle('active', active); });
  qa('[data-nav]').forEach(node => {
    if (!node.classList.contains('nav-item')) return;
    const active = node.dataset.nav === page; node.classList.toggle('active', active);
    if (active) node.setAttribute('aria-current','page'); else node.removeAttribute('aria-current');
  });
  q('#page-name').textContent = names[page];
  document.body.classList.remove('menu-open'); q('[data-action="menu"]').setAttribute('aria-expanded','false');
  try { history.replaceState(null, '', '#' + page); } catch {}
  if (scroll) { window.scrollTo({top:0,behavior:'instant'}); q('#workspace').focus({preventScroll:true}); }
  if (page === 'model') updateScene();
  if (page === 'overview') updateHero();
}
function sourceButton(id) {
  const source = sourceById.get(id);
  if (!source) return '';
  const doc = documentById.get(source.documentId);
  return '<button class="source-pill" data-source="' + esc(id) + '" title="' + esc(source.title) + '">' + icon('file') + esc(doc?.id === 'drawings' ? 'แบบ' : 'คำนวณ') + ' หน้า ' + esc((source.pages || []).join(', ')) + '</button>';
}
function sourceButtons(ids = []) {
  return '<div class="source-links">' + [...new Set(ids)].map(sourceButton).join('') + '</div>';
}
function modifiedDependencies(item) { return item.dependencies?.some(key => inputs[key] !== REVIEW_DEFAULTS[key]) || false; }
function inputBasis(field) { return inputs[field.key] !== REVIEW_DEFAULTS[field.key] ? 'แก้จากค่าเริ่มต้น' : field.key === 'groundwaterLevel' ? 'head สมมติ' : field.sourceIds?.length ? 'อ้างอิงเอกสาร' : 'ค่าทดลอง'; }
function statusLabel(item) {
  if (item.status === 'reproduced') return 'เทียบเลขอ้างอิงได้';
  if (item.status === 'independent' && item.basis === 'source-unit-conversion') return 'แปลงหน่วยค่าต้นฉบับ';
  if (item.status === 'independent' && item.basis === 'modified-source-scenario') return 'คำนวณจากค่าทดลองที่แก้ไข';
  if (item.status === 'independent' && item.basis === 'source-derived') return modifiedDependencies(item) ? 'คำนวณจากค่าทดลองที่แก้ไข' : 'คำนวณจากค่าต้นฉบับ';
  return {independent:'กรณีศึกษาคำนวณใหม่',blocked:'ยังไม่แสดงผลยืนยัน',discrepancy:'ตัวเลขต้องตรวจทาน',documented:'ระบุในเอกสาร',qualified:'มีเงื่อนไขในการใช้',unresolved:'ต้องยืนยันเพิ่มเติม',estimated:'ค่าประมาณในต้นฉบับ',unknown:'ไม่ได้ระบุ'}[item.status] || item.status || 'รอตรวจทาน';
}
function statusChip(item) { return '<span class="status ' + esc(item.status || '') + '">' + esc(statusLabel(item)) + '</span>'; }

function renderInputs() {
  const groups = [...new Set(REVIEW_FIELDS.map(field => field.group))];
  q('#review-inputs').innerHTML = groups.map(group => {
    const fields = REVIEW_FIELDS.filter(field => field.group === group);
    const controls = fields.map(field => '<label class="input-item"><span class="input-label"><span>' + esc(field.label) + '</span><span class="basis">' + esc(inputBasis(field)) + '</span></span><span class="number-input"><input type="number" data-input="' + esc(field.key) + '" value="' + esc(inputs[field.key]) + '" min="' + esc(field.min) + '" max="' + esc(field.max) + '" step="' + esc(field.step ?? 'any') + '" aria-label="' + esc(field.label) + '"><span>' + esc(field.unit) + '</span></span><span class="field-note">' + esc(field.basis || '') + '</span></label>').join('');
    const presets = fields.some(field => field.key === 'riverLevel') ? '<div class="water-presets"><button data-water="survey">น้ำสำรวจ</button><button data-water="high">น้ำสูง</button><button data-water="drawdown">น้ำลดภายนอก</button></div><p class="field-note">ชุดทดลอง: น้ำในดินเป็น head สมมติ</p>' : '';
    return '<details class="input-section" open><summary>' + esc(group) + '</summary><div class="input-fields">' + controls + presets + '</div></details>';
  }).join('');
}
function renderCalculations() {
  const summary = review.summary || {};
  const sourceCount = review.items.filter(item => ['source-derived','source-unit-conversion'].includes(item.basis) && item.status !== 'blocked' && !modifiedDependencies(item)).length;
  const reproduced = review.items.filter(item => item.status === 'reproduced').length;
  const independent = review.items.filter(item => item.status === 'independent' && (!['source-derived','source-unit-conversion'].includes(item.basis) || modifiedDependencies(item))).length;
  const blocked = review.items.filter(item => item.status === 'blocked').length;
  q('#ledger-summary').innerHTML = '<span class="summary-chip"><b>' + review.items.length + '</b>รายการทั้งหมด</span><span class="summary-chip"><b>' + (sourceCount + reproduced) + '</b>คำนวณจากข้อมูลอ้างอิง</span><span class="summary-chip"><b>' + independent + '</b>กรณีศึกษา</span>' + (blocked ? '<span class="summary-chip pending"><b>' + blocked + '</b>ยังไม่แสดงผลยืนยัน</span>' : '');
  q('#evidence-count').textContent = EVIDENCE.length;
  q('#calculation-count').textContent = review.items.length;
  const groups = [...new Set(review.items.map(item => item.group))];
  const select = q('#calculation-group'), previous = select.value;
  select.innerHTML = '<option value="">ทุกกลุ่ม</option>' + groups.map(group => '<option value="' + esc(group) + '">' + esc(group) + '</option>').join('');
  select.value = groups.includes(previous) ? previous : '';
  const search = q('#calculation-search').value.trim().toLowerCase();
  const filtered = review.items.filter(item => (!select.value || item.group === select.value) && (!search || (item.title + ' ' + item.formula + ' ' + item.explanation).toLowerCase().includes(search)));
  q('#calculation-list').innerHTML = filtered.map(item => {
    const comparison = item.sourceValue !== null && item.sourceValue !== undefined ? '<p>ค่าอ้างอิง ' + esc(raw(item.sourceValue)) + ' ' + esc(item.unit || '') + (typeof item.difference === 'number' ? ' · ผลต่าง ' + esc(fmt(item.difference,6)) : '') + '</p>' : '';
    const detail = item.assumptions?.length ? '<details><summary>สมมติฐานและขอบเขต ' + item.assumptions.length + ' ข้อ</summary><ul>' + item.assumptions.map(text => '<li>' + esc(text) + '</li>').join('') + '</ul></details>' : '';
    return '<article class="calculation-card" id="calc-' + esc(item.id) + '"><div class="calculation-card-head"><div><div class="calculation-group">' + esc(item.group) + '</div><h3>' + esc(item.title) + '</h3></div>' + statusChip(item) + '</div><div class="calculation-main"><div><div class="equation">' + esc(item.formula) + '</div><span class="substitution">' + esc(item.substitution) + '</span></div><div class="calculation-value"><strong>' + fmt(item.value, Math.min(item.precision ?? 3,6)) + '</strong><span>' + esc(item.unit || '') + '</span></div></div><div class="calculation-detail"><p>' + esc(item.explanation) + '</p>' + comparison + detail + sourceButtons(item.sourceIds) + '</div></article>';
  }).join('');
  q('#calculation-empty').hidden = filtered.length > 0;
  const errors = review.errors || [];
  q('#input-errors').innerHTML = errors.length ? '<div class="alert"><strong>กรุณาตรวจตัวแปรที่ระบุ</strong><ul>' + errors.map(error => '<li>' + esc(error.message || error) + '</li>').join('') + '</ul></div>' : '';
  qa('[data-input]').forEach(input => { input.setAttribute('aria-invalid', errors.some(error => error.key === input.dataset.input) ? 'true' : 'false'); const field = REVIEW_FIELDS.find(field => field.key === input.dataset.input); const badge = input.closest('label')?.querySelector('.basis'); if (badge && field) badge.textContent = inputBasis(field); });
  renderModelStatus();
}
function updateReview() {
  review = calculateReview(inputs);
  invalidateModel();
  renderCalculations();
  if (lastQuestion) answerQuestion(lastQuestion, false);
  clearTimeout(previewTimer);
  previewTimer = setTimeout(refreshPreview, 150);
}
function invalidateModel() {
  runGeneration += 1; controller.cancel();
  if (results) stale = true;
  running = false; results = null; elapsedMs = null;
  viewOptions.field = 'material'; viewOptions.deform = false;
  q('#deformation-toggle').checked = false;
  q('#model-errors').innerHTML = '';
  setRunning(false); renderModelStatus(); updateScene();
}
function refreshPreview() {
  try {
    project = createReviewProject(review.inputs);
    previewMesh = buildMesh(project);
    previewInputKey = JSON.stringify(review.inputs);
    q('#hero-canvas').style.visibility = 'visible'; q('#model-canvas').style.visibility = 'visible';
    q('#model-errors').innerHTML = '';
    q('#run-model').disabled = false;
    updateHero(); updateScene(); renderModelStatus();
  } catch(error) {
    project = null; previewMesh = null; previewInputKey = '';
    q('#hero-canvas').style.visibility = 'hidden'; q('#model-canvas').style.visibility = 'hidden';
    q('#node-information').textContent = 'ข้อมูลไม่ครบ · รอสร้างรูปทรงใหม่';
    q('#model-errors').innerHTML = '<div class="alert">แบบจำลอง 3D ยังสร้างไม่ได้: ' + esc(error.message) + '</div>';
    q('#run-model').disabled = true;
    q('#mesh-information').textContent = 'ข้อมูลอยู่นอกขอบเขตแบบจำลอง';
  }
}
function updateHero() {
  if (project && previewMesh) heroViewer.setData({project,mesh:previewMesh,scenario:project.scenarios[0]});
}
function selectedCase() { return results?.cases.find(item => item.id === activeCase) || null; }
function selectedScenario() { return project?.scenarios.find(item => item.id === activeCase) || project?.scenarios[0]; }
function updateScene() {
  q('#node-information').textContent = 'คลิกโหนดในภาพเพื่ออ่านค่า';
  if (!project || !previewMesh) return;
  modelViewer.setOptions(viewOptions);
  modelViewer.setData({project,mesh:results?.mesh || previewMesh,result:selectedCase(),scenario:selectedScenario()});
  q('#mesh-information').textContent = (results?.mesh || previewMesh).nodes.length.toLocaleString('en-US') + ' nodes · ' + (results?.mesh || previewMesh).elements.length.toLocaleString('en-US') + ' Tet4';
}
function renderLegend({field,max,unit,hasResults}) {
  const box = q('#model-legend'); if (!box) return;
  if (field === 'material' || !hasResults) {
    box.innerHTML = '<div class="legend-title">วัสดุประกอบภาพ · FEM ดินเนื้อเดียว</div><div class="legend-materials"><span><i style="background:#b28d5b"></i>ดิน</span><span><i style="background:#78827d"></i>หิน</span><span><i style="background:#73aab6"></i>น้ำ</span></div>';
  } else {
    box.innerHTML = '<div class="legend-title">' + (field === 'displacement' ? 'Δu · mm' : 'Local M–C · ratio') + '</div><div class="legend-ramp"></div><div class="legend-ticks"><span>0</span><span>' + fmt(max / 2,2) + '</span><span>' + fmt(max,2) + '</span></div>' + (field === 'utilization' ? '<div class="legend-title">สีเทา = ไม่ประเมินค่าใช้กำลัง</div>' : '');
  }
}
function renderModelStatus() {
  const c = selectedCase(), scenarios = project?.scenarios || [];
  q('#case-tabs').innerHTML = scenarios.map(item => '<button class="case-tab' + (item.id === activeCase ? ' active' : '') + '" data-case="' + esc(item.id) + '" aria-pressed="' + (item.id === activeCase) + '">' + esc(shortCases[item.id] || item.label) + '</button>').join('');
  q('#model-displacement').innerHTML = fmt(c?.summary?.maxDisplacementMm,3) + '<small>mm</small>';
  q('#model-utilization').innerHTML = fmt(c?.summary?.maxUtilization,3) + '<small>ratio</small>';
  q('#model-exclusions').textContent = c ? 'แรงดึง ' + c.summary.tensionElements + ' · ไม่ประเมิน ' + c.summary.excludedElements + ' elements' : stale ? 'ข้อมูลเปลี่ยนแล้ว · คำนวณใหม่' : 'รอผลการคำนวณ';
  q('#model-assumption-text').textContent = project ? 'ดินเนื้อเดียว E = ' + raw(project.material.E) + ' kPa, ν = ' + raw(project.material.nu) + ', c′ = ' + raw(project.material.c) + ' kPa, φ′ = ' + raw(project.material.phi) + '°; q = ' + fmt(project.loads.surcharge,5) + ' kPa บนพื้นที่สมมติ ' + raw(project.loads.surchargeWidth) + ' × ' + raw(project.loads.surchargeLength) + ' m. ' : '';
  q('#runtime').textContent = running ? 'กำลังคำนวณบนเครื่องนี้' : results ? results.cases.length + ' กรณี · ' + fmt(elapsedMs / 1000,2) + ' วินาทีบนเครื่องนี้' : stale ? 'ข้อมูลเปลี่ยนแล้ว · รอคำนวณใหม่' : 'ยังไม่ได้คำนวณ';
  q('#case-results').innerHTML = scenarios.map(s => {
    const output = results?.cases.find(item => item.id === s.id);
    const valid = output?.solver?.converged === true;
    return '<tr class="' + (s.id === activeCase ? 'active' : '') + '"><td><button class="row-case" data-case="' + esc(s.id) + '">' + esc(shortCases[s.id] || s.label) + '</button></td><td class="number">' + fmt(s.riverLevel,2) + ' / ' + fmt(s.groundwaterLevel,2) + '</td><td class="number">' + fmt(valid ? output.summary.maxDisplacementMm : null,4) + '</td><td class="number">' + fmt(valid ? output.summary.maxUtilization : null,3) + '</td><td class="number">' + (valid ? Number(output.solver.relativeResidual).toExponential(2) : '—') + '</td><td>' + (valid ? '<button class="source-pill" data-result="' + esc(s.id) + '">ลู่เข้า · ตรวจข้อจำกัด ' + icon('external') + '</button>' : '<span class="status qualified">' + (output ? 'ไม่ลู่เข้า' : stale ? 'ต้องรันใหม่' : 'ยังไม่คำนวณ') + '</span>') + '</td></tr>';
  }).join('');
  q('#model-reference').textContent = project ? 'Reference: น้ำแม่น้ำ / ในดิน ' + fmt(project.water.referenceRiver,2) + ' / ' + fmt(project.water.referenceGround,2) + ' m ไม่มี surcharge. ทุกกรณีใช้ q = ' + fmt(project.loads.surcharge,5) + ' kPa และเทียบสภาวะอ้างอิงเดียวกัน. ระดับน้ำภายในเป็นสมมติฐาน prescribed head; ยังไม่แก้ seepage ตามเวลา.' : '';
  q('#model-hash').textContent = results ? 'INPUT SHA-256 · ' + results.projectHash : '';
  qa('[data-field]').forEach(button => {
    button.disabled = button.dataset.field !== 'material' && !c;
    button.classList.toggle('active', button.dataset.field === viewOptions.field);
  });
  q('#deformation-toggle').disabled = !c;
  q('#run-model').disabled = !project && !running;
}
function setRunning(value) {
  running = value; const button = q('#run-model');
  button.className = 'button large ' + (value ? 'danger' : 'primary');
  button.innerHTML = icon(value ? 'stop' : 'play') + (value ? 'ยกเลิกการคำนวณ' : 'คำนวณ 4 กรณี');
  q('#model-progress').hidden = !value;
  if (value) { q('#progress-fill').style.width = '0%'; q('#progress-number').textContent = '0%'; q('#progress-message').textContent = 'กำลังเตรียมระบบสมการ FEM'; }
  renderModelStatus();
}
async function runModel() {
  if (running) { controller.cancel(); runGeneration += 1; setRunning(false); toast('ยกเลิกการคำนวณแล้ว'); return; }
  let current;
  try { current = createReviewProject(review.inputs); } catch(error) { toast(error.message,true); return; }
  project = current; results = null; elapsedMs = null; stale = false;
  viewOptions.field = 'material'; viewOptions.deform = false; q('#deformation-toggle').checked = false; updateScene();
  const generation = ++runGeneration;
  setRunning(true); q('#model-errors').innerHTML = '';
  const start = performance.now();
  try {
    const computed = await controller.run(current);
    if (generation !== runGeneration) return;
    if (!resultsMatchReview(review, computed)) throw new Error('ผลคำนวณไม่ตรงกับข้อมูลปัจจุบัน หรือมีกรณีที่ไม่ลู่เข้า จึงไม่แสดงเป็นผลยืนยัน');
    elapsedMs = performance.now() - start;
    results = computed; previewMesh = computed.mesh; viewOptions.field = 'displacement';
    if (!results.cases.some(item => item.id === activeCase)) activeCase = results.cases[0].id;
    updateScene();
    if (lastQuestion) answerQuestion(lastQuestion, false);
    toast('คำนวณครบ 4 กรณีแล้ว · เปิดรายละเอียดเพื่อตรวจการลู่เข้าและข้อจำกัด');
  } catch(error) {
    if (generation !== runGeneration) return;
    if (error.name !== 'AbortError') {
      q('#model-errors').innerHTML = '<div class="alert">' + esc(error.message) + '</div>';
      toast(error.message,true);
    }
  } finally {
    if (generation === runGeneration) { setRunning(false); renderModelStatus(); updateScene(); }
  }
}
function renderDocuments() {
  q('#documents').innerHTML = DOCUMENTS.map(doc => '<article class="document-card"><div class="document-icon">' + icon('file') + '</div><div><h2>' + esc(doc.title) + '</h2><p>' + doc.pages + ' หน้า · ตรวจภาพแล้ว ' + (doc.reviewedPages?.length ?? '—') + ' หน้าในทะเบียนนี้</p><a href="' + esc(doc.url) + '" target="_blank" rel="noreferrer">เปิดเอกสารฉบับเต็ม ' + icon('external') + '</a></div></article>').join('');
  q('#evidence-topic').innerHTML = '<option value="">ทุกหัวข้อ</option>' + [...new Set(EVIDENCE.map(item => item.topic))].map(topic => '<option value="' + esc(topic) + '">' + esc(topic) + '</option>').join('');
}
function evidenceImage(source) { return globalThis.__REVIEW_EVIDENCE_IMAGES__?.[source.imageUrl] || source.imageUrl; }
function renderEvidence() {
  const term = q('#evidence-search').value.trim().toLowerCase(), topic = q('#evidence-topic').value;
  const filtered = EVIDENCE.filter(source => (!topic || source.topic === topic) && (!term || [source.title,source.summary,source.pages?.join(' '),...source.values.map(value => value.label + ' ' + raw(value.value))].join(' ').toLowerCase().includes(term)));
  q('#evidence-filter-count').textContent = filtered.length + ' / ' + EVIDENCE.length + ' ประเด็น';
  q('#evidence-list').innerHTML = filtered.length ? filtered.map(source => {
    const doc = documentById.get(source.documentId), pages = (source.pages || []).join(', ');
    const image = source.imageUrl ? '<img loading="lazy" src="' + esc(evidenceImage(source)) + '" alt="' + esc(source.imageCaption || source.title) + '">' : icon('file') + '<span>' + esc(doc?.id === 'drawings' ? 'แบบก่อสร้าง' : 'รายการคำนวณ') + '<br>PDF หน้า ' + esc(pages) + '</span>';
    return '<article class="evidence-card"><button class="evidence-preview ' + (!source.imageUrl ? 'no-image' : '') + '" data-source="' + esc(source.id) + '" aria-label="เปิดหลักฐาน ' + esc(source.title) + '">' + image + '<span class="preview-label">PDF หน้า ' + esc(pages) + '</span></button><div class="evidence-body"><div class="evidence-topic">' + esc(source.topic) + '</div><h3>' + esc(source.title) + '</h3><p>' + esc(source.summary) + '</p><button class="text-button" data-source="' + esc(source.id) + '">อ่านหลักฐานและข้อจำกัด ' + icon('arrow') + '</button></div></article>';
  }).join('') : '<div class="empty-state">ไม่พบหลักฐานที่ตรงกับคำค้นนี้</div>';
}
function openDialog(title, body, eyebrow = '') {
  if (dialog.open) dialog.close();
  dialog.innerHTML = '<div class="dialog-head"><div>' + (eyebrow ? '<div class="eyebrow">' + esc(eyebrow) + '</div>' : '') + '<h2 id="dialog-title">' + esc(title) + '</h2></div><button class="icon-button" data-action="close-dialog" aria-label="ปิด">' + icon('close') + '</button></div><div class="dialog-body">' + body + '</div>';
  dialog.showModal(); dialog.scrollTop = 0;
}
function openSource(id) {
  const source = sourceById.get(id);
  if (!source) { toast('ยังไม่มีหลักฐานสำหรับรายการนี้',true); return; }
  const doc = documentById.get(source.documentId), image = evidenceImage(source);
  const values = source.values?.length ? '<table class="dialog-values"><thead><tr><th>รายการ</th><th>ค่าที่ระบุ</th><th>สถานะ</th></tr></thead><tbody>' + source.values.map(value => '<tr><td>' + esc(value.label) + '</td><td>' + esc(raw(value.value)) + ' ' + esc(value.unit || '') + '</td><td>' + statusChip(value) + '</td></tr>').join('') + '</tbody></table>' : '';
  const caveats = source.caveats?.length ? '<h3>ขอบเขตการตีความ</h3><ul>' + source.caveats.map(text => '<li>' + esc(text) + '</li>').join('') + '</ul>' : '';
  const picture = image ? '<figure style="margin:0"><button class="image-zoom" data-action="image-zoom" aria-pressed="false" aria-label="ขยายภาพหลักฐาน"><img class="dialog-image" src="' + esc(image) + '" alt="' + esc(source.imageCaption || source.title) + '"></button><figcaption class="dialog-caption">' + esc(source.imageCaption || '') + '<br>คลิกภาพเพื่อขยาย · เลขหน้าเป็นหน้า PDF</figcaption></figure>' : '';
  const content = '<div class="' + (image ? 'dialog-grid' : '') + '">' + picture + '<div class="dialog-copy"><p>' + esc(source.summary) + '</p>' + values + caveats + '</div></div><div class="dialog-document"><div><strong>' + esc(doc?.title) + '</strong> · PDF หน้า ' + esc((source.pages || []).join(', ')) + (source.sheet ? ' · ' + esc(source.sheet) : '') + '<code>SHA-256 ' + esc(doc?.sha256 || '—') + '</code></div><a class="button" href="' + esc(doc?.url || '#') + '" target="_blank" rel="noreferrer">เปิด PDF ฉบับเต็ม ' + icon('external') + '</a></div>';
  openDialog(source.title, content, source.topic + ' / SOURCE EVIDENCE');
}
function renderSuggestions() {
  const items = allQuestions ? SOURCE_QUESTIONS : SOURCE_QUESTIONS.slice(0,10);
  q('#suggested-questions').innerHTML = items.map(item => '<button class="question-suggestion" data-question-id="' + esc(item.id) + '"><span>' + esc(item.question) + '</span>' + icon('arrow') + '</button>').join('') + (!allQuestions && SOURCE_QUESTIONS.length > 10 ? '<button class="question-suggestion" data-action="all-questions"><span>ดูคำถามทั้งหมด ' + SOURCE_QUESTIONS.length + ' ข้อ</span>' + icon('plus') + '</button>' : '');
}
function answerQuestion(text, scroll = true) {
  lastQuestion = text.trim();
  if (!lastQuestion) { lastAnswers = null; q('#question-results').innerHTML = ''; return; }
  lastAnswers = searchQuestions(lastQuestion, {review,results});
  const answers = lastAnswers.matches || [];
  q('#question-results').innerHTML = '<div class="answer-message ' + (lastAnswers.kind === 'unresolved' ? 'unresolved' : '') + '">' + icon('info') + '<span>' + esc(lastAnswers.message || 'คำตอบจากทะเบียนหลักฐานและผลคำนวณปัจจุบัน') + '</span></div>' + answers.map(answer => {
    const calcs = answer.calculationIds?.length ? '<div class="answer-calcs">' + answer.calculationIds.map(id => { const item = review.items.find(item => item.id === id); return item ? '<button data-calc="' + esc(id) + '">' + icon('formula') + ' ' + esc(item.title) + ' · ' + fmt(item.value,3) + ' ' + esc(item.unit || '') + '</button>' : ''; }).join('') + '</div>' : '';
    return '<article class="answer-card"><div class="answer-head"><h2>' + esc(answer.question) + '</h2>' + statusChip(answer) + '</div><div class="answer-body"><p>' + esc(answer.answer) + '</p>' + (answer.nextStep ? '<div class="answer-next"><strong>ตรวจต่อ:</strong> ' + esc(answer.nextStep) + '</div>' : '') + calcs + '</div><div class="answer-footer">' + sourceButtons(answer.sourceIds) + '<span>คำตอบอ้างอิงข้อมูลที่ตรวจไว้</span></div></article>';
  }).join('');
  if (scroll) q('#question-results').scrollIntoView({behavior:'smooth',block:'start'});
}
function modelDetails(id) {
  const c = results?.cases.find(item => item.id === id);
  if (!c) return;
  const rows = [
    ['น้ำแม่น้ำ / ในดิน',fmt(c.riverLevel,2) + ' / ' + fmt(c.groundwaterLevel,2) + ' m'],
    ['การเคลื่อนตัวเพิ่มสูงสุด',fmt(c.summary.maxDisplacementMm,6) + ' mm'],
    ['Local M–C สูงสุด',fmt(c.summary.maxUtilization,6) + ' · ไม่ใช่ global FoS'],
    ['แรงดึง / ไม่ประเมินค่าใช้กำลัง',c.summary.tensionElements + ' / ' + c.summary.excludedElements + ' elements'],
    ['เกินเกณฑ์แรงอัด Mohr–Coulomb',c.summary.yieldedElements + ' elements'],
    ['Strain norm สูงสุด',fmt(c.summary.maxStrainMagnitude * 100,4) + '%'],
    ['PCG iterations',c.solver.iterations],
    ['Relative residual',Number(c.solver.relativeResidual).toExponential(7)],
    ['Reaction balance',typeof c.solver.reactionBalance === 'number' ? Number(c.solver.reactionBalance).toExponential(7) : JSON.stringify(c.solver.reactionBalance)],
  ];
  const body = '<div class="method-text"><p>ผลเชิงตัวเลขของแบบจำลองยืดหยุ่นและค่าดินทดลอง เทียบกับ reference water 97.30 / 97.30 m โดยไม่มี surcharge; การลู่เข้าของสมการไม่ได้ยืนยันแบบจำลองหรือความปลอดภัยของโครงการ</p><table class="dialog-values"><tbody>' + rows.map(row => '<tr><td>' + esc(row[0]) + '</td><td>' + esc(row[1]) + '</td></tr>').join('') + '</tbody></table><h3>ข้อสังเกตจากตัวคำนวณ</h3><ul>' + (c.warnings?.length ? c.warnings.map(w => '<li>' + esc(w) + '</li>').join('') : '<li>ไม่มีข้อสังเกตเพิ่มเติมจาก solver; ต้องตรวจความเหมาะสมของสมมติฐานเสมอ</li>') + '</ul><p>Strain norm มากกว่า 1% ใช้เป็นตัวชี้ให้ทบทวน small strain ไม่ใช่เกณฑ์ตรวจรับ. บริเวณที่มีแรงดึงหรือเกิน envelope ต้องใช้แบบจำลองที่รองรับพฤติกรรมนั้น.</p></div>';
  openDialog(c.label, body, '3D RESULT / ' + c.id.toUpperCase());
}
function modelMethod() {
  openDialog('วิธีวิเคราะห์และความหมายของผล', '<div class="method-text"><p>แก้สมดุลแรงด้วย finite elements แบบ Tet4 สามมิติ ใช้ isotropic linear elasticity และตัวแก้สมการ PCG. ทุกกรณีเริ่มจาก geometry และข้อมูลวัสดุชุดเดียวกัน แล้วเทียบ displacement กับ reference state เดียวกัน.</p><h3>อ่านผลให้ตรงความหมาย</h3><ul><li>Δu คือการเคลื่อนตัวเพิ่มจาก reference state ไม่ใช่การทรุดตัวสะสมของเขื่อนจริง</li><li>Local M–C utilization เป็นการคัดกรองเฉพาะ element ที่นิยาม capacity ได้ ไม่ใช่ global factor of safety</li><li>Residual บอกสมดุลเชิงตัวเลขของสมการ ไม่ยืนยันความถูกต้องของค่าดินหรือเงื่อนไขขอบเขต</li></ul><h3>ขอบเขตแบบจำลอง</h3><ul><li>ดินเนื้อเดียว ค่าความแข็งและกำลังดินเป็นสมมติฐาน หินบนลาดคิดเป็นแรงผิว ชั้นกรองและตีนหินเป็นบริบททางรูปทรง</li><li>น้ำในดินเป็น hydrostatic head ที่กำหนดให้ ยังไม่แก้ seepage, consolidation หรือเวลาระดับน้ำลด</li><li>ยังไม่จำลอง plasticity, interface, การก่อสร้างเป็นขั้น และ global slip-surface search</li><li>ฐานล่างตรึงสามแกน ขอบด้านข้างเป็น rollers ต้องศึกษาระยะขอบและ mesh convergence ก่อนใช้ประเมินจริง</li><li>ความเข้ม surcharge แปลงจากหน้า 1 แต่ขอบเขตโหลด 3D เป็นค่าทดลอง จึงไม่เท่ากับโหลดใน Slope/W เดิมโดยอัตโนมัติ</li></ul><h3>การควบคุมภาพ</h3><p>ลากเพื่อหมุน · ล้อเพื่อซูม · Shift + ลากเพื่อเลื่อน · คลิกโหนดเพื่ออ่านค่า · ลูกศรหมุนและ + / − ซูมเมื่อ focus อยู่ที่ภาพ. ตัวเลือกขยายรูปทรงใช้ Δu ×50 และระบุบนภาพเสมอ.</p></div>', 'METHOD & INTERPRETATION');
}
function exportReport() {
  try {
    const payload = {review,results,question:lastQuestion,answers:lastAnswers,imageDataUrl:resultsMatchReview(review,results) ? modelViewer.snapshot() : project && previewInputKey === JSON.stringify(review.inputs) ? heroViewer.snapshot() : null,elapsedMs};
    download(reviewReport(payload), 'S6006-Design-Review.html', 'text/html');
    toast('ดาวน์โหลดรายงานข้อมูลปัจจุบัน พร้อมสมการและหลักฐานแล้ว');
  } catch(error) { toast('สร้างรายงานไม่สำเร็จ: ' + error.message,true); }
}
function setPresentation(index) {
  if (index < 0) { presentationIndex = -1; document.body.classList.remove('presenting'); q('#presentation-bar').hidden = true; return; }
  presentationIndex = Math.min(steps.length - 1, Math.max(0, index));
  const step = steps[presentationIndex];
  document.body.classList.add('presenting'); q('#presentation-bar').hidden = false;
  q('#presentation-counter').textContent = String(presentationIndex + 1).padStart(2,'0') + ' / ' + String(steps.length).padStart(2,'0');
  q('#presentation-title').textContent = step.title; q('#presentation-note').textContent = step.note;
  q('[data-action="present-prev"]').disabled = presentationIndex === 0;
  q('[data-action="present-next"]').innerHTML = presentationIndex === steps.length - 1 ? 'จบการนำเสนอ ' + icon('checklist') : 'ถัดไป ' + icon('arrow');
  setPage(step.page);
}
document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  if (button.dataset.nav) { setPage(button.dataset.nav); return; }
  if (button.dataset.source) { openSource(button.dataset.source); return; }
  if (button.dataset.result) { modelDetails(button.dataset.result); return; }
  if (button.dataset.case) { activeCase = button.dataset.case; renderModelStatus(); updateScene(); return; }
  if (button.dataset.field) { viewOptions.field = button.dataset.field; modelViewer.setOptions(viewOptions); renderModelStatus(); return; }
  if (button.dataset.questionId) {
    const item = SOURCE_QUESTIONS.find(item => item.id === button.dataset.questionId);
    if (item) { q('#question-input').value = item.question; answerQuestion(item.question); } return;
  }
  if (button.dataset.calc) {
    q('#calculation-search').value = ''; q('#calculation-group').value = ''; renderCalculations();
    setPage('calculations'); document.getElementById('calc-' + button.dataset.calc)?.scrollIntoView({behavior:'smooth',block:'center'}); return;
  }
  if (button.dataset.water) {
    const levels = {survey:[97.3,97.3],high:[99.1,99.1],drawdown:[87.4,99.1]}[button.dataset.water];
    if (levels) { inputs.riverLevel = levels[0]; inputs.groundwaterLevel = levels[1]; renderInputs(); updateReview(); toast('เปลี่ยนกรณีน้ำแล้ว · ระดับน้ำในดินเป็นสมมติฐาน'); }
    return;
  }
  switch(button.dataset.action) {
    case 'menu': { const open = document.body.classList.toggle('menu-open'); button.setAttribute('aria-expanded',String(open)); break; }
    case 'present': setPresentation(0); break;
    case 'present-prev': setPresentation(presentationIndex - 1); break;
    case 'present-next': setPresentation(presentationIndex >= steps.length - 1 ? -1 : presentationIndex + 1); break;
    case 'present-close': setPresentation(-1); break;
    case 'fullscreen':
      try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { toast('เบราว์เซอร์นี้ไม่รองรับการเปิดเต็มจอ'); }
      break;
    case 'hero-orbit': heroViewer.reset(); break;
    case 'hero-section': heroViewer.crossSection(); break;
    case 'model-orbit': case 'model-reset': modelViewer.reset(); break;
    case 'model-section': modelViewer.crossSection(); break;
    case 'zoom-in': modelViewer.zoomBy(1.2); break;
    case 'zoom-out': modelViewer.zoomBy(1/1.2); break;
    case 'model-method': modelMethod(); break;
    case 'run': await runModel(); break;
    case 'report': exportReport(); break;
    case 'review-json':
      try { download(reviewJSON({review,results,question:lastQuestion,answers:lastAnswers,elapsedMs}), 'S6006-Design-Review.json', 'application/json'); toast('ดาวน์โหลดข้อมูลตรวจทาน JSON แล้ว'); } catch(error) { toast(error.message,true); }
      break;
    case 'workbench':
      if (typeof globalThis.__RIVERBANK_WORKBENCH_HTML__ === 'string') { download(globalThis.__RIVERBANK_WORKBENCH_HTML__, 'Riverbank3D-S6006.html', 'text/html'); toast('ดาวน์โหลดเครื่องมือ 3D เต็มแล้ว · เปิดไฟล์เพื่อปรับวัสดุและขอบเขตแบบจำลอง'); }
      else location.href = './index.html';
      break;
    case 'reset-inputs': inputs = {...REVIEW_DEFAULTS}; renderInputs(); updateReview(); toast('คืนค่าอ้างอิงและสมมติฐานเริ่มต้นแล้ว'); break;
    case 'all-questions': allQuestions = true; renderSuggestions(); break;
    case 'image-zoom': { const expanded = dialog.querySelector('.dialog-grid')?.classList.toggle('zoomed'); button.setAttribute('aria-pressed',String(!!expanded)); button.setAttribute('aria-label',expanded ? 'ย่อภาพหลักฐาน' : 'ขยายภาพหลักฐาน'); break; }
    case 'close-dialog': dialog.close(); break;
  }
});
document.addEventListener('input', event => {
  const input = event.target;
  if (input.matches('[data-input]')) { inputs[input.dataset.input] = input.value === '' ? null : Number(input.value); updateReview(); return; }
  if (input.id === 'calculation-search') renderCalculations();
  if (input.id === 'evidence-search') renderEvidence();
});
q('#calculation-group').addEventListener('change',renderCalculations);
q('#evidence-topic').addEventListener('change',renderEvidence);
q('#question-form').addEventListener('submit', event => { event.preventDefault(); answerQuestion(q('#question-input').value); });
q('#mesh-toggle').addEventListener('change',event => { viewOptions.mesh = event.target.checked; modelViewer.setOptions(viewOptions); });
q('#deformation-toggle').addEventListener('change',event => { viewOptions.deform = event.target.checked; modelViewer.setOptions(viewOptions); });
dialog.addEventListener('click', event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); } });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) { document.body.classList.remove('menu-open'); q('[data-action="menu"]').setAttribute('aria-expanded','false'); q('[data-action="menu"]').focus(); }
  if (presentationIndex < 0 || dialog.open || event.target.matches('input,textarea,select,canvas') || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'ArrowRight' || event.key === 'PageDown') { event.preventDefault(); setPresentation(Math.min(steps.length - 1,presentationIndex + 1)); }
  if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); setPresentation(Math.max(0,presentationIndex - 1)); }
  if (event.key === 'Escape') setPresentation(-1);
});
document.addEventListener('pointerdown', event => {
  if (document.body.classList.contains('menu-open') && !event.target.closest('.sidebar') && !event.target.closest('[data-action="menu"]')) {
    document.body.classList.remove('menu-open'); q('[data-action="menu"]').setAttribute('aria-expanded','false');
  }
});
window.addEventListener('hashchange', () => setPage(location.hash.slice(1),{scroll:false}));
renderInputs(); renderDocuments(); renderEvidence(); renderSuggestions(); renderCalculations(); renderIcons(); refreshPreview();
setPage(Object.hasOwn(names,location.hash.slice(1)) ? location.hash.slice(1) : 'overview',{scroll:false});
