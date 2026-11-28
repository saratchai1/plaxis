import {
  makeDefaultManifest, validateManifest, manifestHash, validateResultBundle,
  summarizeResult, resultsToCsv, embedRunner, makeSweep,
} from './domain.mjs';

const STORAGE_KEY = 'geoflow-workspace-v1';
const icons = {
  logo: '<path d="M4 22 14 7h13L17 22Z" fill="currentColor" stroke="none"/><path d="M4 27h23"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="3" fill="currentColor" stroke="none"/>',
  chart: '<path d="M4 3v17h17M8 15V9m5 6V5m5 10v-4"/>',
  book: '<path d="M12 5v16M3 4h5a4 4 0 0 1 4 3 4 4 0 0 1 4-3h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Z"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 16v5h16v-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5Zm0 4 9 5 9-5M3 16l9 5 9-5"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18"/>',
  file: '<path d="M14 3H5v18h14V8Zm0 0v5h5M8 12h8M8 16h5"/>',
  computer: '<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8m-4-5v5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.2"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7a2.1 2.1 0 0 0-4-4L5 15Z"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v12h5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  save: '<path d="M4 3h13l4 4v14H3V3Zm3 0v7h10V3M7 21v-7h10v7"/>',
  git: '<path d="M8 3v11a4 4 0 0 0 8 0V9M8 10l8-4"/><circle cx="8" cy="3" r="2" fill="currentColor"/><circle cx="16" cy="6" r="2" fill="currentColor"/><circle cx="8" cy="19" r="2" fill="currentColor"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  alert: '<path d="m12 3 10 18H2Zm0 6v5m0 3v.2"/>',
  sweep: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><circle cx="16" cy="18" r="2.5" fill="currentColor" stroke="none"/>',
  print: '<path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6Z"/><path d="M17 11h.2"/>',
};
function icon(name, extra = '') { return `<svg viewBox="0 0 ${name === 'logo' ? 32 : 24} ${name === 'logo' ? 32 : 24}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${icons[name] || icons.file}</svg>`; }
function escape(value) { return String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character])); }
function textNumber(value, digits = 2) { return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en-US', {minimumFractionDigits:digits,maximumFractionDigits:digits}) : '—'; }
function fileSlug(value) { return String(value).replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,50) || 'geoflow'; }
const knownViews = new Set(['overview', 'settings', 'results', 'guide']);
const initialView = location.hash.slice(1);
let state = {manifest: makeDefaultManifest(), bundle: null, stale: false, view: knownViews.has(initialView) ? initialView : 'overview', saved: false};
let importSequence = 0;
let toastTimer;
let exportBusy = false;
let restored = false;
try {
  const draft = localStorage.getItem(STORAGE_KEY);
  if (draft) {
    const parsed = JSON.parse(draft);
    if (validateManifest(parsed).errors.length === 0) { state.manifest = parsed; state.saved = true; restored = true; }
  }
} catch { /* A denied/invalid browser store must not stop the workbench. */ }

const app = document.querySelector('#app');
const dialog = document.querySelector('#editor-dialog');

function toast(message, error = false) {
  const node = document.querySelector('#toast');
  node.textContent = message;
  node.className = `toast visible${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.className = 'toast'; }, 4300);
}
function assessment() {
  try { return validateManifest(state.manifest); }
  catch { return {errors:[{path:'manifest',message:'รูปแบบข้อมูลโครงการไม่ถูกต้อง'}],warnings:[]}; }
}
function saveDraft() {
  if (assessment().errors.length) { state.saved = false; return; }
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.manifest)); state.saved = true; }
  catch { state.saved = false; }
}
function changed() {
  importSequence += 1;
  if (state.bundle) state.stale = true;
  saveDraft();
  renderValidation();
  renderLocalStatus();
}
function renderLocalStatus() {
  const node = document.querySelector('#local-status');
  if (node) node.innerHTML = `${icon(state.saved ? 'check' : 'edit')}<span>${state.saved ? 'บันทึกในเครื่องแล้ว' : 'แบบร่างยังไม่บันทึก'}</span>`;
}
function validationHtml() {
  const {errors,warnings} = assessment();
  if (!errors.length && !warnings.length) return '';
  const issues = errors.length ? errors : warnings;
  return `<div class="validation-card${errors.length ? '' : ' warning'}" role="${errors.length ? 'alert' : 'status'}"><h3>${errors.length ? `ตรวจข้อมูลอีก ${errors.length} จุดก่อนส่งออก` : 'หมายเหตุสำหรับชุดข้อมูลนี้'}</h3><ul>${issues.map(item=>`<li><code>${escape(item.path)}</code> ${escape(item.message)}</li>`).join('')}</ul></div>`;
}
function renderValidation() {
  const wrapper = document.querySelector('#validation');
  if (wrapper) wrapper.innerHTML = validationHtml();
  const {errors} = assessment();
  document.querySelectorAll('[data-export="python"], [data-export="manifest"]').forEach(button => { button.disabled = errors.length > 0 || exportBusy; });
  document.querySelectorAll('[data-field]').forEach(input => {
    const field = input.dataset.field;
    const isInvalid = errors.some(error => error.path === field || error.path.replace(/\[(\d+)\]/g,'.$1') === field);
    input.setAttribute('aria-invalid', String(isInvalid));
  });
  const readiness = document.querySelector('#input-readiness');
  if (readiness) {
    readiness.className = `tag ${errors.length ? 'amber' : 'teal'}`;
    readiness.textContent = errors.length ? `ตรวจ ${errors.length} จุด` : 'ข้อมูลครบ';
  }
  const check = document.querySelector('#input-check');
  if (check) { check.className = `run-check ${errors.length ? 'warn' : 'done'}`; check.innerHTML=icon(errors.length?'alert':'check'); }
  const message = document.querySelector('#input-message');
  if (message) message.textContent=errors.length ? 'แก้ข้อมูลที่ระบุก่อนสร้างชุดรัน' : `${state.manifest.cases.length} กรณี • ตรวจรูปแบบแล้ว`;
  const summary = document.querySelector('#stat-readiness');
  if (summary) summary.innerHTML=errors.length ? `${errors.length}<small>จุดที่ต้องแก้</small>` : 'พร้อม<small>เตรียมชุดรัน</small>';
}

function shell() {
  const nav = [['overview','grid','ชุดงานวิเคราะห์'],['settings','settings','ตั้งค่าโครงการ'],['results','chart','เปรียบเทียบผล'],['guide','book','วิธีใช้งาน']];
  return `<div class="app-shell">
    <aside class="sidebar" aria-label="เมนูหลัก">
      <a class="brand" href="#overview" aria-label="GeoFlow หน้าหลัก"><span class="brand-mark">${icon('logo')}</span><span><span class="brand-name">GeoFlow</span><br><span class="brand-sub">PLAXIS AUTOMATION</span></span></a>
      <div class="nav-caption">ENGINEERING WORKSPACE</div>
      <nav class="side-nav">${nav.map(([view,symbol,label])=>`<button type="button" class="nav-button${state.view===view?' active':''}" data-view="${view}" ${state.view===view?'aria-current="page"':''}>${icon(symbol)}<span>${label}</span>${view==='overview'?`<span class="nav-count">${state.manifest.cases.length}</span>`:''}</button>`).join('')}</nav>
      <div class="sidebar-bottom"><div class="engine-badge"><div class="eyebrow">YOUR ANALYSIS ENGINE</div><strong>PLAXIS 2D</strong><p>รันผ่านเครื่องวิศวกร<br>ใช้โมเดลมาตรฐานของทีม</p></div><a class="repo-link" href="https://github.com/saratchai1/plaxis" target="_blank" rel="noreferrer">${icon('git')}<span>Source repository</span></a></div>
    </aside>
    <div class="main-shell"><header class="topbar"><div class="breadcrumb">${icon('layers')}<span>Workspace</span>${icon('chevron')}<strong>${escape(state.manifest.project.id)}</strong></div><div class="mobile-brand">${icon('logo')}GeoFlow</div><div class="topbar-right"><div class="local-status" id="local-status"></div><div class="avatar" title="Engineering workspace">EN</div></div></header>
      <main id="main" class="main-content" tabindex="-1"><div id="view-content"></div><footer class="workspace-bottom"><span>GeoFlow v0.1 · PLAXIS 2D automation workbench</span><span>ข้อมูลอยู่ในเบราว์เซอร์นี้ · รันตัวคำนวณบนเครื่องที่ติดตั้ง PLAXIS</span></footer></main>
    </div>
  </div>`;
}
function heading(eyebrow,title,description,actions='') {
  return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${description}</p></div>${actions?`<div class="heading-actions">${actions}</div>`:''}</div>`;
}
function exportButtons() {
  return `<button class="btn btn-secondary" type="button" data-action="import-project">${icon('upload')}นำเข้าโครงการ</button><button class="btn btn-primary" type="button" data-export="python">${icon('download')}ดาวน์โหลดชุดรัน</button>`;
}
function caseRows() {
  return state.manifest.cases.map((item,index)=>`<tr>
    <td class="case-name-cell"><strong><span class="case-marker"></span>${escape(item.name)}</strong><span class="mono">${escape(item.id)}</span></td>
    <td><input class="table-input" type="number" step="0.1" value="${escape(item.phi)}" data-field="cases.${index}.phi" aria-label="φ′ ${escape(item.id)}"></td>
    <td><input class="table-input" type="number" step="0.1" value="${escape(item.c_ref)}" data-field="cases.${index}.c_ref" aria-label="c′ ${escape(item.id)}"></td>
    <td><input class="table-input wide" type="number" step="100" value="${escape(item.E_ref)}" data-field="cases.${index}.E_ref" aria-label="E ref ${escape(item.id)}"></td>
    <td><div class="table-actions"><button class="icon-button" type="button" data-action="edit-case" data-index="${index}" title="แก้ไขกรณี" aria-label="แก้ไข ${escape(item.id)}">${icon('edit')}</button><button class="icon-button" type="button" data-action="duplicate-case" data-index="${index}" title="ทำสำเนา" aria-label="ทำสำเนา ${escape(item.id)}" ${state.manifest.cases.length>=30?'disabled':''}>${icon('copy')}</button><button class="icon-button delete" type="button" data-action="remove-case" data-index="${index}" title="ลบกรณี" aria-label="ลบ ${escape(item.id)}" ${state.manifest.cases.length<=1?'disabled':''}>${icon('trash')}</button></div></td>
  </tr>`).join('');
}
function overview() {
  const count = state.manifest.cases.length;
  return `<section class="view">${heading('AUTOMATION WORKSPACE','ทำงานซ้ำให้เป็นอัตโนมัติ','เตรียมข้อมูลครั้งเดียว รันทุกกรณี และเปรียบเทียบผลในที่เดียว',exportButtons())}
    <section class="workflow-banner" aria-label="ขั้นตอนการทำงาน"><div class="workflow-intro"><div class="eyebrow">FROM INPUT TO ENGINEERING REVIEW</div><h2>ให้วิศวกรโฟกัสที่การตัดสินใจ</h2><p>เปลี่ยนค่าดินจากแม่แบบที่ตรวจแล้ว สร้างชุดรัน PLAXIS และรวบรวมผลกลับมาอย่างเป็นระบบ</p><span class="tag">${icon('shield')}ตัวคำนวณ: PLAXIS บนเครื่องวิศวกร</span></div><div class="pipeline"><div class="pipe-step current"><div class="pipe-symbol">${icon('layers')}</div><strong>เตรียมชุดกรณี</strong><p>Input & parameter sweep</p></div><div class="pipe-step"><div class="pipe-symbol">${icon('computer')}</div><strong>รันบน PLAXIS</strong><p>Native analysis engine</p></div><div class="pipe-step"><div class="pipe-symbol">${icon('chart')}</div><strong>ตรวจและเปรียบเทียบ</strong><p>Results & review report</p></div></div></section>
    <div class="stats-grid"><div class="card stat-card"><span class="stat-icon">${icon('layers')}</span><div class="stat-copy"><span>กรณีในชุดวิเคราะห์</span><strong>${count}<small>กรณี</small></strong><small class="subnote">ปรับพารามิเตอร์แยกแต่ละกรณี</small></div></div><div class="card stat-card"><span class="stat-icon teal">${icon('settings')}</span><div class="stat-copy"><span>พารามิเตอร์ต่อกรณี</span><strong>6<small>ค่าดิน</small></strong><small class="subnote">Drained · Mohr–Coulomb</small></div></div><div class="card stat-card"><span class="stat-icon purple">${icon('file')}</span><div class="stat-copy"><span>สถานะชุดข้อมูล</span><strong id="stat-readiness">พร้อม<small>เตรียมชุดรัน</small></strong><small class="subnote">ยังไม่ใช่ผลการคำนวณ</small></div></div></div>
    <div class="workspace-grid"><div><section class="card cases-panel"><div class="card-head"><div><h2>ชุดกรณีวิเคราะห์</h2><p>เปลี่ยนค่าที่ต้องการศึกษา เทียบกับกรณีฐาน</p></div><div class="table-toolbar"><button type="button" class="btn btn-secondary" data-action="sweep" aria-label="Parameter sweep" title="Parameter sweep">${icon('sweep')}<span>Parameter sweep</span></button><button type="button" class="btn btn-soft" data-action="add-case" aria-label="เพิ่มกรณี" title="เพิ่มกรณี" ${count>=30?'disabled':''}>${icon('plus')}<span>เพิ่มกรณี</span></button></div></div><div class="table-wrap"><table class="case-table"><thead><tr><th>CASE / กรณีวิเคราะห์</th><th>φ′ <span class="muted">(deg)</span></th><th>c′ <span class="muted">(kPa)</span></th><th>E ref <span class="muted">(kPa)</span></th><th><span class="muted">จัดการ</span></th></tr></thead><tbody>${caseRows()}</tbody></table></div><button class="empty-add" type="button" data-action="add-case" ${count>=30?'disabled':''}>${icon('plus')}เพิ่มกรณีจากค่าของกรณีฐาน</button><div class="table-foot"><span class="table-note">${icon('info')}ตัวอย่างสำหรับเตรียมงาน · เปลี่ยนเป็นค่าจากผลสำรวจของโครงการ</span><span>${count} / 30 cases</span></div></section><div id="validation"></div><details class="card detail-disclosure spacer-top"><summary>ดู manifest ที่จะส่งให้ตัวรัน</summary><pre id="manifest-preview">${escape(JSON.stringify(state.manifest,null,2))}</pre></details></div>
    <aside class="workspace-aside"><section class="card run-card"><div class="card-head"><h2>ชุดรันอัตโนมัติ</h2><span id="input-readiness" class="tag teal">ข้อมูลครบ</span></div><ol class="run-steps"><li class="run-step"><span class="run-check done" id="input-check">${icon('check')}</span><div><strong>ข้อมูลกรณีวิเคราะห์</strong><p id="input-message">${count} กรณี • ตรวจรูปแบบแล้ว</p></div></li><li class="run-step"><span class="run-check">${icon('file')}</span><div><strong>โมเดลแม่แบบ</strong><p>ตรวจชื่อและหน่วยบนเครื่องวิศวกร</p></div></li><li class="run-step"><span class="run-check">${icon('computer')}</span><div><strong>PLAXIS calculation</strong><p>รอรันด้วย Python บนเครื่อง</p></div></li><li class="run-step"><span class="run-check">${icon('chart')}</span><div><strong>ผลและรายงาน</strong><p>${state.bundle&&!state.stale?'นำเข้าผลแล้ว • รอตรวจทาน':'รอนำเข้าผลจากชุดรัน'}</p></div></li></ol><div class="run-card-actions"><button type="button" class="btn btn-primary btn-full" data-export="python">${icon('download')}ดาวน์โหลด Python</button><button type="button" class="btn btn-secondary btn-full" data-action="import-results">${icon('upload')}นำเข้าผลการรัน</button><p class="small">ไฟล์ Python รวมพารามิเตอร์ชุดนี้แล้ว<br>เปิดวิธีใช้งานสำหรับการรันครั้งแรก</p></div></section><section class="card scope-card"><div class="scope-title">${icon('info')}ขอบเขตรุ่นแรก</div><p>PLAXIS 2D · Drained · Mohr–Coulomb<br>ใช้ geometry, groundwater, loads และ phases จากแม่แบบของทีม</p><button type="button" class="btn btn-ghost" data-view="guide">ดูขั้นตอนใช้งาน</button></section></aside></div>
  </section>`;
}
function field(label,path,{type='text',hint='',unit='',step='',readonly=false}={}) {
  const value = path.split('.').reduce((item,key)=>item?.[key],state.manifest);
  return `<label class="form-field"><span>${label}${unit?`<span class="field-unit">${unit}</span>`:''}</span><input type="${type}" value="${escape(value)}" data-field="${path}" ${step?`step="${step}"`:''} ${readonly?'readonly':''}>${hint?`<small>${hint}</small>`:''}</label>`;
}
function settings() {
  return `<section class="view">${heading('PROJECT CONFIGURATION','ตั้งค่าให้ตรงกับโมเดลของทีม','ชื่อแม่แบบและเกณฑ์ตรวจทานจะถูกเก็บไปกับทุกชุดงาน',`<button class="btn btn-secondary" type="button" data-export="manifest">${icon('download')}ส่งออก JSON</button><button class="btn btn-primary" type="button" data-view="overview">${icon('layers')}กลับไปชุดกรณี</button>`)}
    <div class="settings-grid"><div class="settings-stack"><section class="card"><div class="card-head"><div><h2>รายละเอียดโครงการ</h2><p>ใช้ระบุที่มาและ revision ในผลการวิเคราะห์</p></div><span class="tag blue">PROJECT</span></div><div class="card-body"><div class="form-grid">${field('ชื่อโครงการ','project.name')}${field('รหัสโครงการ','project.id',{hint:'ตัวอักษรอังกฤษ ตัวเลข ขีดกลาง หรือขีดล่าง'})}${field('ผู้จัดทำ','project.engineer',{hint:'ใช้ประกอบรายงานตรวจทาน'})}${field('Revision','project.revision')}</div></div></section>
    <section class="card"><div class="card-head"><div><h2>เชื่อมชื่อใน PLAXIS</h2><p>อ้างอิง Identification ที่ไม่ซ้ำในโมเดลแม่แบบ</p></div><span class="tag">TEMPLATE</span></div><div class="card-body"><div class="section-note">เปิดแม่แบบที่ตรวจแล้ว และใช้คำสั่ง <strong>--inspect</strong> เพื่อตรวจชื่อจริงก่อนรันครั้งแรก</div><div class="form-grid">${field('Material Identification','template.material',{hint:'วัสดุที่ต้องการเปลี่ยนค่าตามชุดกรณี'})}${field('Service phase Identification','template.service_phase',{hint:'Plastic / Consolidation / Fully coupled flow-deformation'})}${field('Safety phase Identification','template.safety_phase',{hint:'Safety ต้องต่อจาก Service phase ที่เลือกโดยตรง'})}</div><div class="readonly-values"><span class="tag blue">2D</span><span class="tag blue">Mohr–Coulomb</span><span class="tag blue">Drained</span><span class="tag">m · kN · kPa · deg</span></div></div></section>
    <section class="card"><div class="card-head"><div><h2>เกณฑ์สำหรับตรวจทาน</h2><p>ค่าที่ทีมกำหนดสำหรับการเปรียบเทียบครั้งนี้</p></div><span class="tag">REVIEW</span></div><div class="card-body"><div class="form-grid three">${field('SRF เป้าหมาย','criteria.srf_target',{type:'number',step:'.01'})}${field('การทรุดตัวสูงสุด','criteria.settlement_limit_mm',{type:'number',unit:'mm',step:'1'})}${field('การเคลื่อนด้านข้างสูงสุด','criteria.lateral_limit_mm',{type:'number',unit:'mm',step:'1'})}</div><p class="small muted spacer-top">SRF ที่ดึงจาก Safety phase ยังต้องตรวจ convergence และกลไกวิบัติใน PLAXIS ก่อนยอมรับเป็น FoS</p></div></section><div id="validation"></div><div class="settings-actions"><button class="btn btn-secondary" type="button" data-action="import-project">${icon('upload')}นำเข้าโครงการ JSON</button><button class="btn btn-secondary" type="button" data-action="save">${icon('save')}บันทึกในเครื่อง</button><button class="btn btn-ghost" type="button" data-action="reset">ใช้โครงการตัวอย่าง</button></div></div>
    <aside class="card card-body help-panel"><h3>ตั้งค่าครั้งเดียว ใช้ซ้ำได้</h3><p>เก็บไฟล์ JSON ของแต่ละโครงการ แล้วนำเข้ากลับมาเพื่อสร้างชุดรันหรือปรับ revision</p><hr><h3>สิ่งที่อยู่ในแม่แบบ</h3><p>รูปตัด ชั้นดินอื่น น้ำใต้ดิน แรงกระทำ ขอบเขต และลำดับก่อสร้าง ใช้จากไฟล์ PLAXIS ที่วิศวกรตรวจไว้</p><h3>สิ่งที่ GeoFlow เปลี่ยน</h3><p><code>ERef · cRef · phi · nu · gammaUnsat · gammaSat</code></p><hr><p>ไม่มีรหัสผ่านหรือข้อมูลเข้าสู่ระบบอยู่ในไฟล์โครงการ ตัวรันจะขอรหัสผ่านที่เครื่องวิศวกร</p><button class="btn btn-soft btn-full" type="button" data-view="guide">${icon('book')}วิธีเตรียมแม่แบบ</button></aside></div>
  </section>`;
}
function results() {
  const usable = state.bundle && !state.stale;
  const isSample = usable && state.bundle.source === 'illustrative';
  const actions = `<button class="btn btn-secondary" type="button" data-action="import-results">${icon('upload')}นำเข้าผล JSON</button><button class="btn btn-primary" type="button" data-action="print" ${!usable?'disabled':''}>${icon('print')}พิมพ์รายงาน</button>`;
  let content='';
  if (!usable) {
    content=`${state.stale?`<div class="results-note stale">ข้อมูลโครงการเปลี่ยนหลังนำเข้าผล ชุดผลเดิมจึงไม่ตรงกับชุดงานปัจจุบัน กรุณาส่งออกชุดรันใหม่และนำเข้าผลที่ตรงกัน</div>`:''}<section class="card"><div class="results-empty"><div class="empty-icon">${icon('chart')}</div><h2>${state.stale?'รอผลจากชุดงานปัจจุบัน':'ผลจริงจะปรากฏที่นี่'}</h2><p>ดาวน์โหลดชุดรัน เปิดบนเครื่องที่ติดตั้ง PLAXIS แล้วนำเข้าไฟล์ results.json เพื่อเปรียบเทียบการทรุดตัว การเคลื่อนด้านข้าง และค่า SRF</p><button class="btn btn-primary" type="button" data-action="import-results">${icon('upload')}นำเข้าผลการรัน</button><br><button class="btn btn-ghost" type="button" data-view="guide">ดูวิธีรันบน Windows</button></div></section>`;
  } else {
    const bundle = state.bundle;
    const succeeded = bundle.cases.filter(item=>item.status==='completed').length;
    const rows = state.manifest.cases.map(item=>{
      const result=bundle.cases.find(row=>row.case_id===item.id);
      const summary=summarizeResult(result,state.manifest.criteria);
      const tone=summary.tone==='exceeded'||summary.tone==='failed'?'red':'amber';
      const detail=Array.isArray(summary.details)?summary.details.join(' · '):summary.details;
      return `<tr><td><strong>${escape(item.name)}</strong><div class="result-detail mono">${escape(item.id)}</div></td><td class="number">${textNumber(result?.settlement_mm)}</td><td class="number">${textNumber(result?.lateral_mm)}</td><td class="number">${textNumber(result?.srf_candidate,3)}</td><td><span class="tag ${tone}">${escape(isSample?'ข้อมูลตัวอย่าง':summary.label)}</span><div class="result-detail">${escape(detail || result?.message || 'รอวิศวกรตรวจทาน')}</div></td></tr>`;
    }).join('');
    content=`<div class="print-heading"><h1>GeoFlow · รายงานเปรียบเทียบกรณีวิเคราะห์</h1><p>${escape(state.manifest.project.name)} · ${escape(state.manifest.project.id)} · Rev. ${escape(state.manifest.project.revision)}<br>ผู้จัดทำ: ${escape(state.manifest.project.engineer||'ยังไม่ระบุ')} · วันที่ข้อมูล: ${escape(bundle.generated_at)}</p></div>${isSample?'<div class="results-note sample"><strong>ข้อมูลตัวอย่างประกอบหน้าจอ — ไม่ใช่ผลจากการคำนวณจริงของโครงการ</strong></div>':''}<div class="results-note">${icon('info','style="width:15px;height:15px;vertical-align:middle;margin-right:5px"')}การทรุดตัวและการเคลื่อนด้านข้างมาจาก <strong>${escape(state.manifest.template.service_phase)}</strong> · ค่า SRF จาก <strong>${escape(state.manifest.template.safety_phase)}</strong> เป็นค่าที่ต้องตรวจ convergence และกลไกวิบัติก่อนยอมรับ</div><div class="stats-grid"><div class="card stat-card"><div class="stat-copy"><span>คำนวณเสร็จ</span><strong>${succeeded}<small>จาก ${bundle.cases.length} กรณี</small></strong></div></div><div class="card stat-card"><div class="stat-copy"><span>SRF เป้าหมายที่กำหนด</span><strong>${textNumber(state.manifest.criteria.srf_target)}<small>สำหรับตรวจทาน</small></strong></div></div><div class="card stat-card"><div class="stat-copy"><span>สถานะการยอมรับ</span><strong style="font-size:1.12rem">รอตรวจทาน<small>โดยวิศวกร</small></strong></div></div></div><section class="card"><div class="card-head"><div><h2>ผลเปรียบเทียบชุดกรณี</h2><p>ค่าการเคลื่อนตัวเป็นขนาดสูงสุดของโหนดใน Service phase</p></div><button class="btn btn-secondary" type="button" data-action="csv">${icon('download')}CSV</button></div><div class="table-wrap"><table class="results-table"><thead><tr><th>กรณีวิเคราะห์</th><th>ทรุดตัว (mm)</th><th>ด้านข้าง (mm)</th><th>SRF · candidate</th><th>สถานะตรวจทาน</th></tr></thead><tbody>${rows}</tbody></table></div><div class="result-audit">Project: ${escape(bundle.project_id)} · Runner: ${escape(bundle.runner_version)} · ${escape(bundle.generated_at)}<br>Plan SHA-256: <code>${escape(bundle.plan_sha256)}</code><br>Template SHA-256: <code>${escape(bundle.template_sha256)}</code><br>เกณฑ์เปรียบเทียบ: ทรุดตัว ≤ ${textNumber(state.manifest.criteria.settlement_limit_mm)} mm · ด้านข้าง ≤ ${textNumber(state.manifest.criteria.lateral_limit_mm)} mm · SRF เป้าหมาย ≥ ${textNumber(state.manifest.criteria.srf_target)}</div></section>`;
  }
  return `<section class="view">${heading('RESULTS & ENGINEERING REVIEW','เปรียบเทียบผลการวิเคราะห์','นำเข้าผลที่ตรงกับชุดข้อมูล และตรวจทานก่อนนำไปใช้งาน',actions)}${content}</section>`;
}
function guide() {
  return `<section class="view">${heading('GETTING STARTED','จากชุดข้อมูล สู่ผลวิเคราะห์จริง','ทำงานบน Windows ที่ติดตั้ง PLAXIS 2D และเปิด Remote Scripting',`<button class="btn btn-primary" type="button" data-export="python">${icon('download')}ดาวน์โหลดชุดรัน</button>`)}
    <div class="guide-grid"><div class="guide-list"><section class="card guide-item"><span class="guide-number">1</span><div><h2>เตรียมโมเดลแม่แบบของทีม</h2><p>ใช้ไฟล์ .p2dx ที่ตรวจ geometry, groundwater, loads, mesh และลำดับก่อสร้างแล้ว วัสดุที่เลือกต้องเป็น Drained Mohr–Coulomb และหน่วยเป็น m / kN</p><ul><li>กำหนด Material Identification ให้ไม่ซ้ำ</li><li>เลือก Service phase แบบ Plastic, Consolidation หรือ Fully coupled flow-deformation</li><li>ให้ Safety phase เริ่มต่อจาก Service phase นี้โดยตรง</li></ul></div></section>
    <section class="card guide-item"><span class="guide-number">2</span><div><h2>เปิด Python Remote Scripting</h2><p>ใน PLAXIS Input เปิด <strong>Expert → Configure remote scripting server</strong> ตั้งพอร์ต Input เช่น 10000 และเก็บรหัสผ่านไว้ที่เครื่อง รันสคริปต์ด้วย Python environment ที่ใช้ plxscripting ของ PLAXIS รุ่นที่ติดตั้ง</p><p class="code-caption">ตัวรันเชื่อมต่อ localhost และขอรหัสผ่านใน terminal เว็บนี้ไม่รับหรือเก็บรหัสผ่าน</p></div></section>
    <section class="card guide-item"><span class="guide-number">3</span><div><h2>ตรวจแม่แบบ แล้วเตรียมชุดกรณี</h2><p>ดาวน์โหลด geoflow_job.py และเปิด terminal ในโฟลเดอร์นั้น ตรวจการจับคู่ชื่อก่อน แล้วนำชื่อจริงมากรอกใน “ตั้งค่าโครงการ”</p><pre class="code-block">python geoflow_job.py --inspect --template "C:/Projects/template.p2dx"</pre><p class="code-caption">บันทึกงานที่เปิดอยู่ก่อนใช้ inspect เพราะตัวรันจะเปิดแม่แบบใน PLAXIS ส่วน dry-run ตรวจรูปแบบข้อมูลโดยไม่เชื่อม PLAXIS</p><pre class="code-block">python geoflow_job.py --dry-run</pre></div></section>
    <section class="card guide-item"><span class="guide-number">4</span><div><h2>รันทุกกรณีด้วยคำสั่งเดียว</h2><p>เมื่อชื่อและข้อมูลตรงกัน ดาวน์โหลดชุดรันฉบับปัจจุบัน แล้วสั่งรัน ตัวรันจะเปิดแม่แบบและบันทึกเป็นโมเดลแยกของแต่ละกรณีก่อนเปลี่ยนพารามิเตอร์</p><pre class="code-block">python geoflow_job.py --run --template "C:/Projects/template.p2dx"</pre><p class="code-caption">บันทึกงานที่เปิดอยู่ใน PLAXIS ก่อนเริ่ม batch เพราะตัวรันจะสลับเปิดโมเดลของแต่ละกรณี รหัสผ่านกรอกที่ terminal เมื่อระบบถาม</p></div></section>
    <section class="card guide-item"><span class="guide-number">5</span><div><h2>นำเข้าผล ตรวจกลไกวิบัติ และออกรายงาน</h2><p>นำเข้า results.json จากโฟลเดอร์ผลการรัน GeoFlow จะตรวจว่า hash และรายการกรณีตรงกับชุดปัจจุบัน แล้วจัดตารางเปรียบเทียบ ส่งออก CSV และพิมพ์รายงานได้</p><p class="code-caption">ค่า SRF ยังต้องตรวจความคงที่และ failure mechanism ใน PLAXIS Output ส่วนผล displacement จะดึงจาก Service phase เสมอ</p><button class="btn btn-soft spacer-top" type="button" data-action="import-results">${icon('upload')}นำเข้าผลการรัน</button></div></section></div>
    <aside class="card card-body help-panel"><h3>รุ่นแรกนี้ทำอะไร</h3><p>เตรียม input batch ตรวจรูปแบบข้อมูล ส่งออกตัวรัน และรวบรวมผลจาก native PLAXIS</p><hr><h3>เงื่อนไขการใช้งานจริง</h3><p>ต้องมี PLAXIS 2D พร้อมสิทธิ์ Remote Scripting และตรวจความเข้ากันได้กับรุ่นที่ติดตั้ง การรัน native ยังต้องยืนยันบนเครื่องวิศวกร</p><hr><h3>เอกสารอ้างอิง</h3><div class="guide-links"><a href="https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0108870" target="_blank" rel="noreferrer">Bentley · Python Remote Scripting</a><a href="https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0110027" target="_blank" rel="noreferrer">Bentley · Safety analysis & displacements</a><a href="https://github.com/saratchai1/plaxis" target="_blank" rel="noreferrer">Source code & setup documentation</a></div></aside></div>
  </section>`;
}
function render() {
  app.innerHTML = shell();
  document.querySelector('#view-content').innerHTML = ({overview,settings,results,guide})[state.view]();
  renderLocalStatus();
  renderValidation();
}
function navigate(view) {
  if (!knownViews.has(view)) return;
  state.view=view;
  if (location.hash !== `#${view}`) history.replaceState(null,'',`#${view}`);
  render();
  window.scrollTo({top:0,behavior:'instant'});
}
function nextCaseId() {
  const ids=new Set(state.manifest.cases.map(item=>item.id.toLowerCase()));
  for(let index=1;index<=999;index++){const id=`CASE-${String(index).padStart(2,'0')}`;if(!ids.has(id.toLowerCase()))return id;}
  throw new Error('ไม่สามารถสร้างรหัสกรณีใหม่ได้');
}
function mutateCases() { changed(); render(); }
function addCase(baseIndex=0,duplicate=false) {
  if(state.manifest.cases.length>=30){toast('รองรับไม่เกิน 30 กรณีต่อชุด',true);return;}
  const item=structuredClone(state.manifest.cases[baseIndex]);
  item.id=nextCaseId(); item.name=duplicate?`${item.name} — สำเนา`:`กรณี ${state.manifest.cases.length+1}`;
  state.manifest.cases.push(item);mutateCases();
  toast(duplicate?'สร้างสำเนากรณีแล้ว':'เพิ่มกรณีจากค่าของกรณีฐานแล้ว');
}
function openCaseEditor(index) {
  const current=state.manifest.cases[index];
  const editorField=(key,label,type='number',unit='')=>`<label class="form-field"><span>${label}${unit?` <span class="field-unit">${unit}</span>`:''}</span><input name="${key}" type="${type}" ${type==='number'?'step="any"':''} value="${escape(current[key])}" required></label>`;
  dialog.innerHTML=`<form id="case-editor" novalidate><div class="dialog-head"><div><div class="eyebrow">MATERIAL PARAMETERS</div><h2 id="dialog-title">แก้ไข ${escape(current.id)}</h2></div><button class="icon-button" type="button" data-close aria-label="ปิด">${icon('close')}</button></div><div class="dialog-body"><div class="form-grid">${editorField('id','รหัสกรณี','text')}${editorField('name','ชื่อกรณี','text')}${editorField('phi','มุมเสียดทาน φ′','number','deg')}${editorField('c_ref','Cohesion c′','number','kPa')}${editorField('E_ref','Young’s modulus E ref','number','kPa')}${editorField('nu','Poisson’s ratio ν')}${editorField('gamma_unsat','หน่วยน้ำหนักไม่อิ่มตัว','number','kN/m³')}${editorField('gamma_sat','หน่วยน้ำหนักอิ่มตัว','number','kN/m³')}</div><div id="dialog-error" class="dialog-error" role="alert" hidden></div></div><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>ยกเลิก</button><button class="btn btn-primary" type="submit">${icon('check')}บันทึกกรณี</button></div></form>`;
  dialog.querySelector('form').addEventListener('submit',event=>{
    event.preventDefault();
    const values=new FormData(event.currentTarget);const next={};
    for(const key of Object.keys(current)){const raw=values.get(key);next[key]=(key==='id'||key==='name')?String(raw??''):(raw===''?null:Number(raw));}
    const candidate=structuredClone(state.manifest);candidate.cases[index]=next;
    const errors=validateManifest(candidate).errors.filter(item=>item.path.startsWith('cases'));
    if(errors.length){const error=dialog.querySelector('#dialog-error');error.hidden=false;error.textContent=errors.map(item=>`${item.path}: ${item.message}`).join(' · ');return;}
    state.manifest.cases[index]=next;dialog.close();mutateCases();toast('บันทึกพารามิเตอร์กรณีแล้ว');
  });
  dialog.showModal();
}
function openSweep() {
  dialog.innerHTML=`<form id="sweep-editor" novalidate><div class="dialog-head"><div><div class="eyebrow">PARAMETER STUDY</div><h2 id="dialog-title">สร้างชุดกรณีอัตโนมัติ</h2></div><button class="icon-button" type="button" data-close aria-label="ปิด">${icon('close')}</button></div><div class="dialog-body"><p class="small muted" style="margin-bottom:20px">ใช้กรณีแรกเป็นฐาน เปลี่ยนพารามิเตอร์หนึ่งตัวต่อชุด แล้วสร้างรายการใหม่แทนชุดกรณีปัจจุบัน</p><div class="form-grid"><label class="form-field"><span>พารามิเตอร์ที่ศึกษา</span><select name="parameter"><option value="phi">φ′ — มุมเสียดทาน (deg)</option><option value="c_ref">c′ — Cohesion (kPa)</option><option value="E_ref">E ref — Young’s modulus (kPa)</option></select></label><label class="form-field"><span>ค่าที่ต้องการ คั่นด้วย comma</span><input name="values" type="text" value="25, 28, 30, 32, 35" placeholder="25, 28, 30" required><small>ได้ไม่เกิน 30 กรณีต่อชุด</small></label></div><div class="sweep-preview" id="sweep-preview"></div><div id="dialog-error" class="dialog-error" role="alert" hidden></div></div><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-close>ยกเลิก</button><button class="btn btn-primary" type="submit">${icon('layers')}สร้างชุดใหม่แทนรายการปัจจุบัน</button></div></form>`;
  const getValues=()=>{const raw=dialog.querySelector('[name="values"]').value.trim();return raw?raw.split(/[,\s]+/).map(value=>Number(value)):[];};
  const preview=()=>{const values=getValues();dialog.querySelector('#sweep-preview').textContent=`กรณีฐาน: ${state.manifest.cases[0].name} · จะสร้าง ${values.length} กรณี${values.length?` · ${values.join(', ')}`:''}`;};
  dialog.querySelector('[name="values"]').addEventListener('input',preview);preview();
  dialog.querySelector('form').addEventListener('submit',event=>{
    event.preventDefault();
    try{const parameter=dialog.querySelector('[name="parameter"]').value;const cases=makeSweep(state.manifest,parameter,getValues());const candidate={...state.manifest,cases};const validation=validateManifest(candidate);if(validation.errors.length)throw new Error(validation.errors.map(item=>item.message).join(' · '));state.manifest.cases=cases;dialog.close();mutateCases();toast(`สร้างชุดศึกษา ${cases.length} กรณีแล้ว`);}
    catch(error){const node=dialog.querySelector('#dialog-error');node.hidden=false;node.textContent=error.message;}
  });dialog.showModal();
}
function confirmReset() {
  dialog.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">เปิดโครงการตัวอย่าง</h2><button class="icon-button" type="button" data-close aria-label="ปิด">${icon('close')}</button></div><div class="dialog-body"><p class="small muted">ชุดข้อมูลปัจจุบันในเบราว์เซอร์นี้จะถูกแทนที่ แนะนำส่งออก JSON หากต้องการเก็บงานเดิมไว้</p></div><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" id="confirm-reset">เปิดตัวอย่าง</button></div>`;
  dialog.querySelector('#confirm-reset').addEventListener('click',()=>{state.manifest=makeDefaultManifest();state.bundle=null;state.stale=false;changed();dialog.close();navigate('overview');toast('เปิดชุดตัวอย่างแล้ว — เปลี่ยนค่าตามโครงการจริงก่อนรัน');});dialog.showModal();
}
function download(content,name,type='application/json') {
  const blob=new Blob([content],{type:`${type};charset=utf-8`});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
async function exportFile(kind) {
  const validation=assessment();
  if(validation.errors.length){renderValidation();toast('ตรวจข้อมูลที่ระบุก่อนส่งออก',true);return;}
  if(exportBusy)return;
  exportBusy=true;renderValidation();
  try{
    if(kind==='manifest'){download(JSON.stringify(state.manifest,null,2),`${fileSlug(state.manifest.project.id)}.json`);toast('ส่งออก manifest ของโครงการแล้ว');}
    else{
      const snapshot=structuredClone(state.manifest);
      const response=await fetch('./runner/geoflow_runner.py',{cache:'no-store'});
      if(!response.ok)throw new Error('ยังโหลดไฟล์ตัวรันไม่ได้ กรุณาลองใหม่');
      const source=await response.text();
      const script=embedRunner(source,snapshot);
      download(script,'geoflow_job.py','text/x-python');
      toast('ดาวน์โหลด geoflow_job.py แล้ว เปิด “วิธีใช้งาน” เพื่อรันบนเครื่องวิศวกร');
    }
  }catch(error){toast(error.message||'ส่งออกไฟล์ไม่สำเร็จ',true);}
  finally{exportBusy=false;renderValidation();}
}
async function readUpload(file) {
  if(!file)throw new Error('ยังไม่ได้เลือกไฟล์');
  if(file.size>5*1024*1024)throw new Error('ไฟล์ใหญ่เกิน 5 MB กรุณาเลือกไฟล์ JSON สรุปชุดงาน');
  try{return JSON.parse(await file.text());}catch{throw new Error('ไฟล์นี้ไม่ใช่ JSON ที่อ่านได้ กรุณาตรวจไฟล์อีกครั้ง');}
}
async function importProject(file) {
  try{const candidate=await readUpload(file);const validation=validateManifest(candidate);if(validation.errors.length)throw new Error(`นำเข้าไม่ได้: ${validation.errors.slice(0,3).map(item=>`${item.path}: ${item.message}`).join(' · ')}`);state.manifest=candidate;state.bundle=null;state.stale=false;changed();navigate('overview');toast('นำเข้าโครงการและชุดกรณีแล้ว');}
  catch(error){toast(error.message||'นำเข้าโครงการไม่สำเร็จ',true);}
}
async function importResults(file) {
  const currentSequence=++importSequence;
  try{
    if(assessment().errors.length)throw new Error('กรุณาแก้ข้อมูลโครงการก่อนนำเข้าผล');
    const manifest=structuredClone(state.manifest);const bundle=await readUpload(file);
    const validation=await validateResultBundle(bundle,manifest);
    if(currentSequence!==importSequence)throw new Error('ข้อมูลโครงการเปลี่ยนระหว่างนำเข้า กรุณานำเข้าผลอีกครั้ง');
    if(validation.errors.length)throw new Error(`นำเข้าผลไม่ได้: ${validation.errors.slice(0,3).map(item=>item.message).join(' · ')}`);
    state.bundle=bundle;state.stale=false;navigate('results');toast(bundle.source==='illustrative'?'นำเข้าข้อมูลตัวอย่างแล้ว — ไม่ใช่ผลคำนวณจริง':'นำเข้าผลที่ตรงกับชุดงานแล้ว กรุณาตรวจทานผล');
  }catch(error){toast(error.message||'นำเข้าผลไม่สำเร็จ',true);}
}

app.addEventListener('input',event=>{
  const input=event.target.closest('[data-field]');if(!input)return;
  const path=input.dataset.field.split('.');let target=state.manifest;for(const segment of path.slice(0,-1))target=target[segment];
  target[path.at(-1)]=input.type==='number'?(input.value===''?null:Number(input.value)):input.value;
  changed();
  const preview=document.querySelector('#manifest-preview');if(preview)preview.textContent=JSON.stringify(state.manifest,null,2);
});
app.addEventListener('click',async event=>{
  const button=event.target.closest('button');if(!button||button.disabled)return;
  if(button.dataset.view){navigate(button.dataset.view);return;}
  if(button.dataset.export){await exportFile(button.dataset.export);return;}
  const action=button.dataset.action;
  switch(action){
    case 'import-project':document.querySelector('#project-file').click();break;
    case 'import-results':document.querySelector('#results-file').click();break;
    case 'add-case':addCase();break;
    case 'duplicate-case':addCase(Number(button.dataset.index),true);break;
    case 'remove-case':if(state.manifest.cases.length>1){state.manifest.cases.splice(Number(button.dataset.index),1);mutateCases();toast('ลบกรณีจากชุดงานแล้ว');}break;
    case 'edit-case':openCaseEditor(Number(button.dataset.index));break;
    case 'sweep':openSweep();break;
    case 'reset':confirmReset();break;
    case 'save':saveDraft();renderLocalStatus();toast(state.saved?'บันทึกโครงการในเบราว์เซอร์นี้แล้ว':'ยังบันทึกไม่ได้ กรุณาตรวจข้อมูลหรือการตั้งค่าเบราว์เซอร์',!state.saved);break;
    case 'csv':if(state.bundle&&!state.stale){try{download(resultsToCsv(state.bundle,state.manifest),`${fileSlug(state.manifest.project.id)}-results.csv`,'text/csv');toast('ส่งออกตารางผล CSV แล้ว');}catch(error){toast(error.message,true);}}break;
    case 'print':if(state.bundle&&!state.stale){navigate('results');requestAnimationFrame(()=>window.print());}break;
  }
});
dialog.addEventListener('click',event=>{if(event.target.closest('[data-close]'))dialog.close();});
document.querySelector('#project-file').addEventListener('change',event=>{const file=event.target.files?.[0];event.target.value='';if(file)void importProject(file);});
document.querySelector('#results-file').addEventListener('change',event=>{const file=event.target.files?.[0];event.target.value='';if(file)void importResults(file);});
window.addEventListener('hashchange',()=>{const view=location.hash.slice(1);if(knownViews.has(view))navigate(view);});
saveDraft();
render();
if(restored) { /* Restored valid data is identified by the saved indicator. */ }

// Expose no credentials or native connection from the browser. Hash availability is
// checked early so import/export errors are understandable in nonsecure contexts.
manifestHash(state.manifest).catch(()=>toast('เบราว์เซอร์นี้ยังใช้ SHA-256 ไม่ได้ กรุณาเปิดผ่าน localhost หรือ HTTPS',true));
