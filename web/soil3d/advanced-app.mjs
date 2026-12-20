import { createAdvancedProject, validateAdvancedProject, normalizeAdvancedProject, advancedProjectKey, ADVANCED_VERSION, advancedWarnings } from './advanced-project.mjs';
import { MATERIAL_FIELDS, getMaterialFieldProvenance, markMaterialFieldEdited, materialFieldUsage } from './material-library.mjs';
import { buildAdvancedMesh } from './advanced-fem.mjs';
import { createAdvancedController } from './advanced-controller.mjs';
import { createAdvancedViewer, ADVANCED_FIELDS, meshStations, sectionFaces } from './advanced-viewer.mjs';
import { buildAdvancedReport, advancedResultsCsv, buildEnglishReport } from './advanced-report.mjs';
import { runVerificationBenchmarks, PLAXIS_COMPARISON, VALIDATION_NOTE } from './advanced-validation.mjs';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const finite = v => typeof v === 'number' && Number.isFinite(v);
const fmt = (v, digits = 2) => finite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—';
const compact = v => finite(v) ? Math.abs(v) < .001 && v !== 0 ? v.toExponential(2) : fmt(v, Math.abs(v) < 1 ? 4 : 2) : '—';
const icons = {
  bank: '<path d="m3 16 8-11 10 14M6 17l5-7 6 9M3 21h18"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5"/>',
  materials: '<path d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z"/>',
  water: '<path d="M12 3s-6 7-6 10a6 6 0 0 0 12 0c0-3-6-10-6-10ZM3 21h18"/>',
  mesh: '<path d="m3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5M12 12v10M3 7l9 15 9-15M3 17l9-5 9 5"/>',
  phases: '<path d="M5 3v17h15M5 7h6v5h5v6h4"/><circle cx="11" cy="7" r="2"/><circle cx="16" cy="12" r="2"/>',
  chart: '<path d="M4 3v17h17M7 15l4-6 4 3 6-7"/><circle cx="11" cy="9" r="1.5"/>',
  folder: '<path d="M3 6h6l2 2h10v12H3V6ZM3 6V4h6l2 2h8v2"/>',
  save: '<path d="M4 3h13l4 4v14H3V3h1ZM7 3v7h10V3M7 21v-7h10v7"/>',
  play: '<path d="m8 4 12 8-12 8V4Z"/>',
  stop: '<path d="M5 5h14v14H5z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1"/>',
  reset: '<path d="M3 11a9 9 0 1 1 3 8M3 5v6h6"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
  fit: '<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  report: '<path d="M6 3h9l4 4v14H5V3h1Zm9 0v5h4M9 12h6m-6 4h6"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  point: '<circle cx="12" cy="12" r="5"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.info}</svg>`;
function fillIcons(root = document) { root.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); }); }
fillIcons();

let project = createAdvancedProject(), result = null, mesh = null, meshKey = '', errors = [], mode = 'soil';
let selectedLayer = project.layers[0].id, selectedMaterial = project.layers[0].materialId, selectedPhase = project.phases.find(p => p.id === 'service')?.id || project.phases[0].id;
let selectedField = 'displacement', probe = null, running = false, generation = 0, elapsed = null, meshTimer = null, toastTimer = null;
let deformationScale = 50, volumeWireframe = false, displacementBasis='reference', vectors=false;
let phaseTimer=null, sectionMesh=null, syncTimer=null;
function notify(event,detail,model=null) {
  if (window.parent!==window && location.origin!=='null')
    window.parent.postMessage({type:'geoflow',event,detail,project:model},location.origin);
}
function updateScale() {
  const active = !!currentResult() && $('toggle-deform').checked;
  $('amplification').textContent=(active ? displacementBasis+' ×'+deformationScale : 'Original ×0')+
    (vectors && currentResult() ? ' · vectors '+displacementBasis+' ×'+deformationScale : '');
}
function stopPlayback() {
  clearInterval(phaseTimer); phaseTimer=null;
  if ($('phase-play')) $('phase-play').textContent='Play cases';
}
const sourceDefaults = createAdvancedProject();
const modes = {
  soil: ['MODEL / SOIL', 'ชั้นดินและรูปทรงสามมิติ', 'SOIL'],
  materials: ['MODEL / MATERIALS', 'วัสดุและพารามิเตอร์ดิน', 'MATERIAL'],
  loads: ['BOUNDARIES / WATER & LOADS', 'แรงกระทำและระดับน้ำ', 'LOADS'],
  mesh: ['DISCRETIZATION / TET10', 'เมชสามมิติและขอบเขต', 'MESH'],
  phases: ['ANALYSIS / INDEPENDENT PHASES', 'เฟสและกรณีวิเคราะห์', 'PHASE'],
  output: ['RESULTS / 3D CONTOURS', 'ผลวิเคราะห์และการเปรียบเทียบ', 'OUTPUT'],
};
const controller = createAdvancedController({ onProgress(progress) {
  $('analysis-progress').value = progress.percent || 0;
  $('progress-value').textContent = `${Math.round(progress.percent || 0)}%`;
  $('status-message').textContent = progress.message || 'กำลังแก้สมการ';
} });
const viewer = createAdvancedViewer($('model-canvas'), { onSelect(value) { probe = value; if (mode === 'output') renderProbe(); }, onLegend: renderLegend });

function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4300); }
function badge(kind, text) { return `<span class="badge ${esc(kind)}">${esc(text)}</span>`; }
function provenanceBadge(material, key) {
  const provenance = getMaterialFieldProvenance(material, key);
  const kind = provenance.kind === 'user' ? 'modified' : provenance.kind;
  const label = provenance.kind === 'user' ? 'แก้ไขโดยผู้ใช้' : provenance.kind === 'document' ? 'จากเอกสาร' : provenance.kind === 'derived' ? 'คำนวณประกอบ' : provenance.source ? 'เอกสาร + สมมติ' : 'ค่าทดลอง';
  return `<span class="badge ${esc(kind)}" title="${esc(provenance.note)}">${esc(label)}</span>`;
}
function sourceBadge(group, key, label) { return Object.is(project[group]?.[key], sourceDefaults[group]?.[key]) ? badge(key === 'surcharge' ? 'derived' : 'document', label) : badge('modified', 'ค่าที่แก้ไข'); }
function phase() { return project.phases.find(p => p.id === selectedPhase) || project.phases[0]; }
function currentResult() { return result?.cases?.find(c => c.id === selectedPhase) || null; }
function material(id) { return project.materials.find(m => m.id === id); }
function elementLabel() { return project.analysis.elementType === 'tet10' ? 'Tet10' : 'Tet4'; }
function layer() { return project.layers.find(l => l.id === selectedLayer) || project.layers[0]; }
function setStatus(message) { $('status-message').textContent = message; }
function clearResults(message = 'ข้อมูลเปลี่ยนแล้ว — กรุณาคำนวณใหม่') {
  stopPlayback();
  generation++; controller.cancel(); running = false; result = null; probe = null; elapsed = null;
  $('hash-short').textContent = 'ยังไม่มีผลคำนวณ'; $('elapsed').textContent = '';
  $('progress-wrap').hidden = true; $('run-analysis').hidden = false; $('cancel-analysis').hidden = true;
  if (message) setStatus(message);
}
function projectChanged({ rebuild = false, full = false } = {}) {
  clearResults(); errors = validateAdvancedProject(project);
  if (rebuild) { meshKey = ''; mesh = null; }
  renderStatus(); renderTree(); renderStats(); renderDock(); renderMaterialTable();
  if (full) renderInspector();
  renderViewer();
  clearTimeout(meshTimer);
  if (errors.length) { mesh = null; renderViewer(); }
  else meshTimer = setTimeout(() => { rebuildMesh(); renderViewer(); renderStats(); renderTree(); }, 70);
}
function rebuildMesh() {
  errors = validateAdvancedProject(project);
  if (errors.length) { mesh = null; return; }
  const key = JSON.stringify({ geometry: project.geometry, layers: project.layers, mesh: project.analysis.mesh, materialIds: project.materials.map(m => m.id), elementType: project.analysis.elementType });
  if (key === meshKey && mesh) return;
  try { mesh = buildAdvancedMesh(project); meshKey = key; }
  catch (error) { mesh = null; meshKey = ''; errors = [error.message]; }
  renderStatus();
}
function renderStatus() {
  $('validation-alert').hidden = !errors.length;
  $('validation-alert').innerHTML = errors.length ? `<b>แก้ข้อมูลก่อนคำนวณ</b><ul>${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '';
  $('run-analysis').disabled = !!errors.length || running;
  $('save-project').disabled = !!errors.length;
  clearTimeout(syncTimer);
  syncTimer=setTimeout(()=>notify(null,null,project),250);
  $('export-english').disabled = !!errors.length || running;
  $('export-report').disabled = !!errors.length || running;
  $('export-csv').disabled = !result || running;
  $('export-json').disabled = !result || running;
  $('result-state').textContent = running ? 'กำลังคำนวณ' : errors.length ? 'ข้อมูลไม่ครบ' : result ? 'ผลตรงกับข้อมูลปัจจุบัน' : 'ยังไม่คำนวณ';
  $('result-state').className = `state-label${running ? ' running' : result ? '' : ' stale'}`;
  $('hash-short').textContent = result?.projectHash ? `SHA256 ${result.projectHash.slice(0, 12)}…` : 'ยังไม่มีผลคำนวณ';
}
function renderTree() {
  $('layer-tree').innerHTML = project.layers.map((l, i) => `<button class="tree-item ${l.id === selectedLayer && ['soil', 'materials'].includes(mode) ? 'active' : ''}" data-select-layer="${esc(l.id)}"><span class="swatch" style="background:${esc(material(l.materialId)?.color || '#aaa')}"></span><span class="item-name">${esc(material(l.materialId)?.name || l.name)}</span><span class="tree-number">${i + 1}</span></button>`).join('');
  $('phase-tree').innerHTML = project.phases.map((p, i) => `<button class="tree-item ${p.id === selectedPhase ? 'active' : ''} ${!p.enabled ? 'disabled' : ''} ${result?.cases?.some(c => c.id === p.id) ? 'solved' : ''}" data-select-phase="${esc(p.id)}"><span class="phase-dot">${result?.cases?.some(c => c.id === p.id) ? '✓' : i}</span><span class="item-name">${esc(p.label.split(' · ')[0])}</span><span class="tree-number">${p.enabled ? '' : 'OFF'}</span></button>`).join('');
  $('tree-summary').innerHTML = `<div><span>Materials / volumes</span><b>${project.materials.length} / ${project.layers.length}</b></div><div><span>Active phases</span><b>${project.phases.filter(p => p.enabled).length}</b></div><div><span>Mesh elements</span><b>${mesh ? mesh.elements.length.toLocaleString('en-US') : '—'}</b></div><div><span>Boundary conditions</span><b>Fixed / roller</b></div>`;
  $('add-layer').disabled = project.layers.length >= 8;
  $('add-phase').disabled = project.phases.length >= 12;
}
function setMode(next) {
  if (next!=='output') stopPlayback();
  mode = next in modes ? next : 'soil';
  document.querySelectorAll('[data-mode]').forEach(button => { const active = button.dataset.mode === mode; button.classList.toggle('active', active); if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
  $('mode-eyebrow').textContent = mode === 'mesh' ? `DISCRETIZATION / ${elementLabel().toUpperCase()}` : modes[mode][0]; $('mode-title').textContent = modes[mode][1]; $('inspector-type').textContent = modes[mode][2];
  $('material-panel').hidden = mode !== 'materials'; $('viewport-panel').hidden = mode === 'materials';
  if (mode === 'mesh') $('toggle-mesh').checked = true;
  if (mode !== 'mesh') { volumeWireframe = false; viewer.setOptions({ xray: false }); }
  if (mode === 'materials' && !material(selectedMaterial)) selectedMaterial = layer().materialId;
  renderTree(); renderStats(); renderMaterialTable(); renderDock(); renderInspector(); renderViewer();
  history.replaceState(null, '', `#${mode}`);
}
function renderViewer() {
  const p = phase(), data = currentResult();
  if (sectionMesh !== mesh) {
    sectionMesh = mesh;
    const stations = mesh ? meshStations(mesh) : [];
    $('section-z').replaceChildren(...stations.map(z=>new Option('Z = '+fmt(z,2)+' m',z,false,z===stations.at(-1))));
  }
  $('save-section').disabled = !data || !mesh;
  $('save-png').disabled = !mesh;
  updateScale();
  viewer.setData({ project, mesh, result: data, scenario: p, reference:result?.reference });
  viewer.setOptions({sectionZ:Number($('section-z').value),basis:displacementBasis,vectors});
  viewer.setOptions({ field: mode === 'output' ? selectedField : 'material', mesh: $('toggle-mesh').checked, deform: $('toggle-deform').checked && !!data, water: $('toggle-water').checked, exaggeration: deformationScale, xray: volumeWireframe });
  $('scene-caption').textContent = mode === 'output' ? 'FINITE ELEMENT RESULTS' : mode === 'mesh' ? 'CONFORMING TETRAHEDRAL MESH' : 'LAYERED 3D DOMAIN';
  $('scene-subtitle').textContent = mode === 'output' ? ADVANCED_FIELDS.find(f => f.id === selectedField)?.label || 'ผลวิเคราะห์' : `${project.layers.length} ชั้นดิน · ระดับรอยต่อสมมติ`;
  $('scene-phase').textContent = p ? `${p.label.split(' · ')[0]} / ${p.enabled ? 'active' : 'off'}` : '';
  $('mesh-info').textContent = mesh ? `${mesh.nodes.length.toLocaleString('en-US')} nodes · ${mesh.elements.length.toLocaleString('en-US')} ${elementLabel()}` : errors.length ? 'รอข้อมูลที่ถูกต้อง' : 'กำลังสร้างเมชใหม่';
  $('element-tag').textContent = `${elementLabel()} / 3D FEM`;
  if (!mesh) $('legend').innerHTML = `<div class="legend-title">${errors.length ? 'รอข้อมูลที่ถูกต้อง' : 'กำลังสร้างเมชใหม่'}</div>`;
}
function renderLegend(data) {
  if (data.id === 'material' || !data.hasResults) {
    const seen = new Set(), list = data.materials.filter(m => !seen.has(m.id) && seen.add(m.id));
    $('legend').innerHTML = `<div class="legend-title">วัสดุในเมชจริง</div><div class="legend-materials">${list.map(m => `<span><i style="background:${esc(m.color)}"></i>${esc(m.name)}</span>`).join('')}</div>`;
  } else {
    $('legend').innerHTML = `<div class="legend-title">${esc(data.label)} ${esc(data.unit)}</div>${data.location === 'element' ? `<div class="field-note">${['utilization', 'suRatio'].includes(data.id) ? 'ค่าสูงสุดที่จุด Gauss ใน element' : 'ค่าเฉลี่ยในองค์ประกอบ'}</div>` : ''}${data.valid ? `<div class="legend-bar"></div><div class="legend-limits"><span>${compact(data.min)}</span><span>${compact(data.max)}</span></div>` : '<span>ไม่มีค่าที่ใช้ได้ในวัสดุ/สภาวะนี้</span>'}${data.excluded ? `<div class="field-note">สีเทา = ไม่ใช้เกณฑ์นี้ / แรงดึง (${data.excluded.toLocaleString('en-US')})</div>` : ''}`;
  }
}
function stat(label, value, unit, note) { return `<div class="stat-card"><span>${esc(label)}</span><strong>${esc(value)} <small>${esc(unit)}</small></strong><small>${esc(note)}</small></div>`; }
function renderStats() {
  const g = project.geometry, data = currentResult();
  if (mode === 'output') $('quick-stats').innerHTML = stat('|Δu| สูงสุดเทียบ reference', fmt(data?.summary?.maxDisplacementMm, 3), 'mm', 'การตอบสนองของโมเดลทดลอง') + stat('|Δu| สูงสุดเทียบเฟสแม่', fmt(data?.summary?.maxPhaseDisplacementMm, 3), 'mm', 'ผลต่างระหว่างสมดุลอิสระ') + stat('Relative residual', data?.solver?.relativeResidual?.toExponential(2) || '—', '', 'ตรวจการแก้สมการ ไม่ใช่ FS');
  else if (mode === 'mesh') $('quick-stats').innerHTML = stat('จุดต่อทั้งหมด', mesh?.nodes.length.toLocaleString('en-US') || '—', 'nodes', '3 องศาอิสระต่อจุด') + stat('องค์ประกอบ', mesh?.elements.length.toLocaleString('en-US') || '—', elementLabel(), 'รอยต่อชั้นดินตรงกับเมช') + stat('ชั้นดินในโมเดล', String(project.layers.length), 'layers', 'E / ν / γ ต่างกันตามวัสดุ');
  else $('quick-stats').innerHTML = stat('ความสูงลาด', fmt(g.crestElevation - g.toeElevation), 'm', 'รูปตัดอ้างอิง SD-02') + stat('ระดับน้ำภายนอก', fmt(phase()?.riverLevel), 'm', 'ระดับสมมติของโครงการ') + stat('โหลดเพิ่มในเฟสนี้', fmt(project.loads.surcharge * phase()?.surchargeFactor), 'kPa', `ตัวคูณ ${fmt(phase()?.surchargeFactor, 2)} · พื้นที่ ${fmt(project.loads.surchargeWidth, 1)} × ${fmt(project.loads.surchargeLength, 1)} m`);
}
function renderMaterialTable() {
  $('material-table').innerHTML = project.materials.map(m => `<tr class="clickable ${m.id === selectedMaterial ? 'selected' : ''}" data-select-material="${esc(m.id)}"><td><div class="table-name"><i style="background:${esc(m.color)}"></i><button data-select-material="${esc(m.id)}">${esc(m.name)}<small>Linear elastic · ${project.layers.some(l => l.materialId === m.id) ? 'ใช้ในชั้นดิน' : 'คลังวัสดุ'}</small></button></div></td><td class="num">${fmt(m.E, 0)}</td><td class="num">${fmt(m.nu, 2)}</td><td class="num">${fmt(m.gammaDry, 1)} / ${fmt(m.gammaSat, 1)}</td><td>${m.strengthBasis === 'undrained' ? `su = ${fmt(m.su, 0)} kPa` : `c′ ${fmt(m.c, 1)} / φ′ ${fmt(m.phi, 1)}°`}<div class="field-note">${m.strengthBasis === 'undrained' ? 'ดัชนี τmax/su หลังแก้ elastic' : 'ดัชนี M–C หลังแก้ elastic'}</div></td><td>${provenanceBadge(m, 'E')}</td></tr>`).join('');
}
function curve() {
  if (!result?.cases?.length) return '';
  const cases = result.cases, max = Math.max(1e-12, ...cases.map(c => c.summary.maxDisplacementMm)), W = 620, H = 150, left = 43, right = 13, top = 18, bottom = 32, plot = W - left - right, step = plot / cases.length, bh = H - top - bottom;
  const rows = [0, .5, 1].map(f => `<line x1="${left}" y1="${H - bottom - bh * f}" x2="${W - right}" y2="${H - bottom - bh * f}" stroke="#e3ecee"/><text x="${left - 6}" y="${H - bottom - bh * f + 3}" text-anchor="end" fill="#90a4ac" font-size="9">${fmt(max * f, 1)}</text>`).join('');
  const bars = cases.map((c, i) => { const x = left + step * i + step * .22, y = H - bottom - c.summary.maxDisplacementMm / max * bh, w = step * .56; return `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(.7, H - bottom - y)}" rx="3" fill="${c.id === selectedPhase ? '#438c79' : '#c1d7d5'}"/><text x="${x + w / 2}" y="${Math.max(10, y - 5)}" text-anchor="middle" fill="#6b8a92" font-size="9">${fmt(c.summary.maxDisplacementMm, 2)}</text><text x="${x + w / 2}" y="${H - 12}" text-anchor="middle" fill="#91a6ad" font-size="8">${esc(c.label.split(' · ')[0])}</text>`; }).join('');
  return `<div class="curve-wrap"><div class="curve-title">max |Δu| (mm) · เปรียบเทียบสมดุลอิสระ ไม่ใช่ time history</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="กราฟเปรียบเทียบการเคลื่อนตัวสูงสุดของแต่ละเฟส">${rows}${bars}</svg></div>`;
}
function renderDock() {
  if (mode === 'output') {
    $('dock-kicker').textContent = 'PHASE COMPARISON'; $('dock-title').textContent = 'ผลทุกกรณี';
    if (!result) { $('dock-content').innerHTML = `<div class="empty-results">${icon('chart')}คำนวณเพื่อดูผลสามมิติและเปรียบเทียบทุกเฟส<br>ผลเดิมจะถูกล้างทุกครั้งเมื่อแก้ค่าพารามิเตอร์<button class="button small" data-action="run">${icon('play')}คำนวณทุกเฟส</button></div>`; return; }
    $('dock-content').innerHTML = `<div class="table-scroll"><table><thead><tr><th>เฟส</th><th>น้ำภายนอก / ภายใน</th><th>max Δu<br>เทียบ reference (mm)</th><th>max Δu<br>เทียบแม่ (mm)</th><th>Residual</th><th>Iterations</th></tr></thead><tbody>${result.cases.map((c, i) => `<tr class="clickable ${c.id === selectedPhase ? 'selected' : ''}" data-select-phase="${esc(c.id)}"><td><button class="table-button" data-select-phase="${esc(c.id)}">${esc(c.label.split(' · ')[0])}</button></td><td class="num">${fmt(c.riverLevel, 2)} / ${fmt(c.groundwaterLevel, 2)}</td><td class="num">${fmt(c.summary.maxDisplacementMm, 3)}</td><td class="num">${fmt(c.summary.maxPhaseDisplacementMm, 3)}</td><td class="num">${c.solver.relativeResidual.toExponential(2)}</td><td class="num">${c.solver.iterations}</td></tr>`).join('')}</tbody></table></div>${curve()}<p class="panel-note">แต่ละเฟสแก้สมการยืดหยุ่นแยกกัน การเทียบเฟสแม่เป็นการลบผล ไม่จำลอง plastic strain หรือประวัติการก่อสร้าง</p>`;
  } else if (mode === 'phases' || mode === 'loads') {
    $('dock-kicker').textContent = 'LOAD & WATER CASES'; $('dock-title').textContent = 'กรณีวิเคราะห์ที่เตรียมไว้';
    $('dock-content').innerHTML = `<div class="table-scroll"><table><thead><tr><th>เฟส</th><th>อ้างอิง</th><th>Hr / Hi (m)</th><th>× q</th><th>× หิน</th><th>สถานะ</th></tr></thead><tbody>${project.phases.map(p => `<tr class="clickable ${p.id === selectedPhase ? 'selected' : ''}" data-select-phase="${esc(p.id)}"><td><button class="table-button" data-select-phase="${esc(p.id)}">${esc(p.label.split(' · ')[0])}</button></td><td>${esc(p.parentId || 'reference')}</td><td class="num">${fmt(p.riverLevel)} / ${fmt(p.groundwaterLevel)}</td><td class="num">${fmt(p.surchargeFactor, 1)}</td><td class="num">${fmt(p.rockFactor, 1)}</td><td>${p.enabled ? badge('derived', 'เปิด') : badge('neutral', 'ปิด')}</td></tr>`).join('')}</tbody></table></div><p class="panel-note">น้ำภายในเป็น prescribed head; กรณีน้ำลดภายนอกคงระดับภายในสูงเพื่อทดลอง ยังไม่มี transient seepage</p>`;
  } else {
    $('dock-kicker').textContent = mode === 'mesh' ? 'ELEMENT MATERIAL ASSIGNMENT' : 'LAYER ASSIGNMENT'; $('dock-title').textContent = mode === 'mesh' ? 'วัสดุที่ประกอบเข้า stiffness จริง' : 'ลำดับชั้นดินที่กำหนด';
    $('dock-content').innerHTML = `<div class="table-scroll"><table><thead><tr><th>ชั้น / วัสดุ</th><th>ระดับบน</th><th>ระดับล่าง</th><th>${mode === 'mesh' ? 'Elements' : 'E′ (kPa)'}</th><th>${mode === 'mesh' ? 'Volume (m³)' : 'ฐานข้อมูล'}</th></tr></thead><tbody>${project.layers.map((l, i) => { const m = material(l.materialId), stat = mesh?.layerStats?.find(s => s.id === l.id); return `<tr class="clickable ${l.id === selectedLayer ? 'selected' : ''}" data-select-layer="${esc(l.id)}"><td><div class="table-name"><i style="background:${esc(m?.color)}"></i><button data-select-layer="${esc(l.id)}">${esc(m?.name || l.materialId)}</button></div></td><td class="num">${fmt(i ? project.layers[i - 1].bottomElevation : project.geometry.crestElevation)}</td><td class="num">${fmt(l.bottomElevation)}</td><td class="num">${mode === 'mesh' ? stat?.elements?.toLocaleString('en-US') || '—' : fmt(m?.E, 0)}</td><td>${mode === 'mesh' ? `<span class="num">${fmt(stat?.volume, 1)}</span>` : badge('assumed', 'รอยต่อทดลอง')}</td></tr>`; }).join('')}</tbody></table></div><p class="panel-note">ระดับ +99 / +94 / +86 / +78 m เป็นชั้นทดลองเริ่มต้น ยังไม่ได้จับคู่หลุมเจาะกับสถานีจริง หินเรียงคิดเป็นแรงผิวโดยไม่เพิ่ม stiffness ของชั้นหิน</p>`;
  }
}
function numberField(label, group, key, value, unit = '', opts = {}) {
  const attributes = opts.attributes || `data-group="${esc(group)}" data-key="${esc(key)}"`;
  return `<label class="field"><span class="field-head"><span>${esc(label)}</span>${opts.badge || ''}</span><span class="input-box"><input type="number" value="${finite(value) ? value : ''}" step="${opts.step ?? 'any'}" ${opts.min !== undefined ? `min="${opts.min}"` : ''} ${opts.max !== undefined ? `max="${opts.max}"` : ''} ${attributes} ${opts.disabled ? 'disabled' : ''} aria-label="${esc(label)}"><span>${esc(unit)}</span></span>${opts.note ? `<span class="field-note">${esc(opts.note)}</span>` : ''}</label>`;
}
function textField(label, value, attributes) { return `<label class="field"><span class="field-head">${esc(label)}</span><span class="input-box"><input type="text" value="${esc(value)}" ${attributes} aria-label="${esc(label)}"></span></label>`; }
function selectField(label, attributes, options, selected, note = '') { return `<label class="field"><span class="field-head">${esc(label)}</span><select ${attributes} aria-label="${esc(label)}">${options.map(([value, label]) => `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>${note ? `<span class="field-note">${esc(note)}</span>` : ''}</label>`; }
function section(title, content) { return `<section class="inspector-section"><h3>${title}</h3>${content}</section>`; }
function phaseSelector() { return selectField('เฟสที่แสดง', 'data-view-phase', project.phases.map(p => [p.id, p.label]), selectedPhase); }
function renderInspector() {
  let html = '';
  if (mode === 'soil') {
    const g = project.geometry, l = layer(), index = project.layers.indexOf(l), top = index ? project.layers[index - 1].bottomElevation : g.crestElevation;
    html += section('รูปตัดและขอบเขต', numberField('ระดับสัน', 'geometry', 'crestElevation', g.crestElevation, 'm', { badge: sourceBadge('geometry', 'crestElevation', 'SD-02') }) + numberField('ระดับตีนลาด', 'geometry', 'toeElevation', g.toeElevation, 'm', { badge: sourceBadge('geometry', 'toeElevation', 'SD-02') }) + numberField('ความลาด H : 1V', 'geometry', 'slopeHV', g.slopeHV, 'H/V') + `<div class="two-fields">${numberField('ช่วงตามแนว Z', 'geometry', 'segmentLength', g.segmentLength, 'm')}${numberField('ความลึกฐาน', 'geometry', 'foundationDepth', g.foundationDepth, 'm')}</div><div class="field-separator"></div><div class="two-fields">${numberField('ระยะแม่น้ำ', 'geometry', 'riverBench', g.riverBench, 'm')}${numberField('หลังสัน', 'geometry', 'crestWidth', g.crestWidth, 'm')}</div><p class="inspector-note">ขอบเขตโดเมนและช่วงตามแนวเป็นสมมติฐาน ควรทดสอบความไวของระยะขอบ</p>`);
    html += section('ชั้นดินที่เลือก', selectField('ชั้นดิน', 'data-view-layer', project.layers.map(x => [x.id, x.name]), l.id) + selectField('วัสดุประจำชั้น', `data-layer="${esc(l.id)}" data-key="materialId"`, project.materials.map(m => [m.id, m.name]), l.materialId) + numberField('ระดับล่างของชั้น', 'layer', 'bottomElevation', l.bottomElevation, 'm', { attributes: `data-layer="${esc(l.id)}" data-key="bottomElevation"`, badge: badge('assumed', 'รอยต่อสมมติ'), disabled: index === project.layers.length - 1, note: index === project.layers.length - 1 ? 'ฐานชั้นสุดท้ายผูกกับความลึกโดเมน' : `ระดับบน ${fmt(top)} m; หนา ${fmt(top - l.bottomElevation)} m` }) + `<div class="row-actions"><button class="button small" data-action="material">แก้วัสดุนี้</button><button class="button small" data-action="split-layer" ${project.layers.length >= 8 ? 'disabled' : ''}>แบ่งชั้น</button></div><button class="text-button" data-action="remove-layer" ${project.layers.length <= 1 ? 'disabled' : ''}>รวมชั้นที่เลือกเข้ากับชั้นข้างเคียง</button><div><button class="text-button" data-action="reset">คืนค่าตั้งต้น S6006 ทั้งโครงการ</button></div>`);
  } else if (mode === 'materials') {
    const m = material(selectedMaterial);
    const fields = roles => MATERIAL_FIELDS.filter(f => roles.includes(f.role)).map(f => {
      const usage = materialFieldUsage(m, f.key), inactive = usage === 'stored';
      return numberField(f.label, 'material', f.key, m[f.key], f.unit, { attributes: `data-material="${esc(m.id)}" data-key="${esc(f.key)}"`, badge: inactive ? badge('inactive', 'ยังไม่ใช้ใน solver') : provenanceBadge(m, f.key), step: f.step, min: f.min, max: f.max, note: f.description });
    }).join('');
    html += section('วัสดุที่เลือก', `<div class="material-heading"><i style="background:${esc(m.color)}"></i><div><strong>${esc(m.name)}</strong><small>Linear elastic · E′ / ν′</small></div></div>${selectField('วัสดุ', 'data-view-material', project.materials.map(x => [x.id, x.name]), m.id)}<div class="parameter-status">ทุกค่าที่เติมไว้เปิดดูที่มาได้ ค่าในทะเบียนไม่ได้หมายความว่าพารามิเตอร์ทั้งหมดถูกใช้ในตัวคำนวณ</div>`);
    html += section('Stiffness / unit weight', fields(['stiffness', 'weight']));
    html += section('เกณฑ์กำลังหลังแก้สมการ', selectField('ฐานกำลังสำหรับดัชนีเฉพาะจุด', `data-material="${esc(m.id)}" data-key="strengthBasis"`, [['effective', 'Effective c′–φ′'], ['undrained', 'su · diagnostic']], m.strengthBasis, 'เปลี่ยนเกณฑ์หลังแก้สมการเท่านั้น ไม่ใช่ drainage type ของ PLAXIS') + fields(['effective-strength', 'undrained-strength']));
    html += section('Hydraulic / initial-state register', `<p class="inspector-note" style="margin:0 0 12px">ข้อมูลเตรียมโมเดล ยังไม่ใช้แก้การไหลซึม K₀ หรือ plastic flow</p>${fields(['inventory'])}`);
    const src = m.sourceValues;
    html += section('ตารางต้นฉบับแยกจากชุดทดลอง', src?.url ? `<div class="mini-kpis"><div><small>γ ต้นฉบับ</small><strong>${fmt(src.gamma, 1)}</strong><span> kN/m³</span></div><div><small>c / φ ต้นฉบับ</small><strong>${src.c === null ? '—' : fmt(src.c, 0)} / ${src.phi === null ? '—' : fmt(src.phi, 0)}</strong><span> kPa / °</span></div></div><div class="source-row">${icon('report')}<div><a href="${esc(src.url)}" target="_blank" rel="noopener">S6006.pdf หน้า ${esc(src.page)}</a><br>ขีดในต้นฉบับยังเป็นไม่ทราบค่า; stress basis ต้องให้ผู้ออกแบบยืนยัน</div></div>` : '<p class="inspector-note">ชุดนี้เป็นดินสมมติสำหรับทดลอง ไม่มีชุดพารามิเตอร์นี้ในรายงาน S6006</p>');
  } else if (mode === 'loads') {
    const l = project.loads, g = project.geometry, p = phase();
    html += section('Surcharge · finite patch', numberField('ความเข้มโหลด q', 'loads', 'surcharge', l.surcharge, 'kPa', { badge: sourceBadge('loads', 'surcharge', '1 tf/m² = 9.80665') }) + `<div class="two-fields">${numberField('กว้าง X', 'loads', 'surchargeWidth', l.surchargeWidth, 'm')}${numberField('ยาว Z', 'loads', 'surchargeLength', l.surchargeLength, 'm')}</div><div class="field-separator"></div>${numberField('ระยะจากสัน', 'loads', 'surchargeOffset', l.surchargeOffset, 'm')}`);
    html += section('หินเรียงเป็นแรงผิว', numberField('ความหนาหิน', 'geometry', 'rockThickness', g.rockThickness, 'm') + numberField('น้ำหนักจำเพาะหิน', 'loads', 'rockUnitWeight', l.rockUnitWeight, 'kN/m³') + '<p class="inspector-note">ใช้แรงแนวดิ่งบนพื้นที่ผิวลาดและน้ำหนักจมน้ำ ไม่มี stiffness ของหินหรือการเปิด–ปิด soil cluster</p>');
    html += section('น้ำในเฟสที่เลือก', phaseSelector() + numberField('ระดับน้ำภายนอก Hr', 'phase', 'riverLevel', p.riverLevel, 'm', { attributes: `data-phase="${esc(p.id)}" data-key="riverLevel"` }) + numberField('ระดับน้ำภายใน Hi', 'phase', 'groundwaterLevel', p.groundwaterLevel, 'm', { attributes: `data-phase="${esc(p.id)}" data-key="groundwaterLevel"`, badge: badge('assumed', 'prescribed') }) + numberField('น้ำหนักจำเพาะน้ำ', 'water', 'gammaW', project.water.gammaW, 'kN/m³') + '<p class="inspector-note">Hi ใช้แรงดัน hydrostatic ในดิน ไม่ได้คำนวณระดับน้ำจากค่า k</p>');
    html += section('สภาวะอ้างอิงตลิ่งเดิม', numberField('Hr อ้างอิง', 'water', 'referenceRiver', project.water.referenceRiver, 'm') + numberField('Hi อ้างอิง', 'water', 'referenceGround', project.water.referenceGround, 'm') + '<p class="inspector-note">Reference ไม่มีหินและ surcharge; ทุก Δu อ้างสมดุลนี้</p>');
  } else if (mode === 'mesh') {
    html += section('ชนิดองค์ประกอบ', selectField('Finite element interpolation', 'data-group="analysis" data-key="elementType"', [['tet10', 'Tet10 · quadratic · 10 nodes'], ['tet4', 'Tet4 · linear · 4 nodes']], project.analysis.elementType || 'tet4', 'Tet10 เป็นตระกูลองค์ประกอบเดียวกับ PLAXIS 3D; ยังไม่ใช่การยืนยันผลเทียบซอฟต์แวร์จริง'));
    html += section('ความละเอียดเมช', [['coarse', 'Coarse', 'สำรวจพฤติกรรมอย่างรวดเร็ว'], ['standard', 'Standard', 'ขนาดเริ่มต้นสำหรับเปรียบเทียบ'], ['fine', 'Fine', 'ตรวจความไวของผลต่อเมช']].map(([id, title, desc]) => `<label class="mesh-choice ${project.analysis.mesh === id ? 'selected' : ''}"><span><input type="radio" name="mesh-level" data-group="analysis" data-key="mesh" value="${id}" ${project.analysis.mesh === id ? 'checked' : ''}> ${title}<small>${desc}</small></span><b>${elementLabel()}</b></label>`).join('') + '<p class="inspector-note">เมชแบ่งตามระดับรอยต่อชั้นดิน เปลี่ยนความละเอียดแล้วต้องคำนวณใหม่</p>');
    html += section('แสดงองค์ประกอบสามมิติ', `<label class="checkbox-field"><input id="volume-wireframe" type="checkbox" ${volumeWireframe ? 'checked' : ''}> Wireframe ภายในปริมาตร</label><button class="button full-width" data-action="section">${icon('layers')}เปิดรูปตัดเมช</button><p class="inspector-note">รอยตัดแสดงหน้าตัดจริงของเมชที่ปลายช่วง Z</p>`);
    html += section('ขอบเขตการเคลื่อนตัว', '<div class="mesh-bounds">ฐานล่าง: ux = uy = uz = 0<br>ขอบ X: ux = 0<br>ขอบ Z: uz = 0<br>ผิวบน: รับแรงน้ำ หิน และโหลด</div><p class="inspector-note">ขอบเขตเป็น roller/fixed ตามรูปทรงโดเมน ควรเปรียบเทียบผลเมื่อขยายโดเมน</p>');
    html += section('Solver controls', numberField('Relative tolerance', 'analysis', 'tolerance', project.analysis.tolerance, '', { min: 1e-10, max: 1e-5 }) + numberField('Maximum iterations', 'analysis', 'maxIterations', project.analysis.maxIterations, '', { step: 1, min: 1, max: 10000 }) + '<p class="inspector-note">PCG / sparse stiffness · ไม่แสดงผลสำเร็จเมื่อ residual เกินเกณฑ์</p>');
  } else if (mode === 'phases') {
    const p = phase(), index = project.phases.indexOf(p);
    html += section('เฟสที่เลือก', phaseSelector() + textField('ชื่อเฟส', p.label, `data-phase="${esc(p.id)}" data-key="label"`) + `<label class="checkbox-field"><input type="checkbox" data-phase="${esc(p.id)}" data-key="enabled" ${p.enabled ? 'checked' : ''}>เปิดเฟสนี้ในการคำนวณ</label>` + selectField('เฟสแม่สำหรับเปรียบเทียบ Δu', `data-phase="${esc(p.id)}" data-key="parentId"`, [['', 'Reference · ตลิ่งเดิม'], ...project.phases.slice(0, index).map(x => [x.id, x.label])], p.parentId || '', 'เฟสแม่ต้องเปิดอยู่ ไม่ใช่การถ่ายประวัติพลาสติก'));
    html += section('น้ำและตัวคูณแรง', numberField('ระดับน้ำภายนอก Hr', 'phase', 'riverLevel', p.riverLevel, 'm', { attributes: `data-phase="${esc(p.id)}" data-key="riverLevel"` }) + numberField('ระดับน้ำภายใน Hi', 'phase', 'groundwaterLevel', p.groundwaterLevel, 'm', { attributes: `data-phase="${esc(p.id)}" data-key="groundwaterLevel"` }) + `<div class="two-fields">${numberField('ตัวคูณ q', 'phase', 'surchargeFactor', p.surchargeFactor, '×', { attributes: `data-phase="${esc(p.id)}" data-key="surchargeFactor"`, min: 0, max: 10 })}${numberField('ตัวคูณหิน', 'phase', 'rockFactor', p.rockFactor, '×', { attributes: `data-phase="${esc(p.id)}" data-key="rockFactor"`, min: 0, max: 2 })}</div><p class="phase-detail-line">q ในเฟส = ${fmt(project.loads.surcharge * p.surchargeFactor, 3)} kPa<br>น้ำภายใน ${p.groundwaterLevel > p.riverLevel ? 'สูงกว่าน้ำภายนอก' : 'ไม่สูงกว่าน้ำภายนอก'}</p>`);
    html += section('การจัดเฟส', '<div class="parameter-status">แต่ละเฟสแก้สมดุล elastic แยกกัน ไม่ใช่ staged plastic analysis; การเพิ่มหินคือการเพิ่มแรงผิว</div><div class="row-actions"><button class="button small" data-action="add-phase">เพิ่มเฟส</button><button class="button small" data-action="remove-phase">ลบเฟสนี้</button></div>');
  } else {
    const data = currentResult();
    html += section('ชุดผลที่แสดง', phaseSelector() + selectField('Contour field', 'data-view-field', ADVANCED_FIELDS.map(f => [f.id, f.label]), selectedField) + `<label class="field"><span class="field-head">ขยายการเคลื่อนตัว <b id="deform-factor-label">×${deformationScale}</b></span><input id="deform-scale" type="range" min="1" max="200" value="${deformationScale}" step="1" aria-label="ตัวคูณรูปเคลื่อนตัว"></label><label class="checkbox-field"><input id="output-deform" type="checkbox" ${$('toggle-deform').checked ? 'checked' : ''}>แสดงรูปเคลื่อนตัว</label><p class="inspector-note">รูปขยายเพื่อมองเห็นการเปลี่ยนแปลง ตัวเลขผลไม่ถูกคูณตามภาพ</p>
        <label class="field">Deformation basis<select id="view-basis">${[['reference','Total vs reference'],['increment','Increment vs parent'],['absolute','Absolute vs stress-free']].map(([id,name])=>`<option value="${id}" ${id===displacementBasis?'selected':''}>${name}</option>`).join('')}</select></label>
        <label class="checkbox-field"><input id="toggle-vectors" type="checkbox" ${vectors?'checked':''}>Surface vectors</label>
        <button class="button small" data-action="actual">Actual ×1</button>
        <button class="button small" id="phase-play" data-action="play" ${result?'':'disabled'}>${phaseTimer?'Pause':'Play cases'}</button>
        <p class="field-note">Independent equilibrium cases. Contours and probes retain the indicated field basis. Absolute geometry includes the stress-free reference response.</p>`);
    html += section('Result probe', '<div id="probe-content"></div><button class="button full-width small" data-action="max-node" ' + (!data ? 'disabled' : '') + '>' + icon('point') + 'เลือกจุด |Δu| สูงสุด</button>');
    html += section('การลู่เข้าและขอบเขต', data ? `<div class="mini-kpis"><div><small>Iterations</small><strong>${data.solver.iterations}</strong></div><div><small>Residual</small><strong>${data.solver.relativeResidual.toExponential(2)}</strong></div></div><p class="inspector-note">แรงดึง ${data.summary.tensionElements.toLocaleString('en-US')} elements · excluded ${data.summary.excludedElements.toLocaleString('en-US')} elements<br>อัตรากำลังใช้ค่าสูงสุดที่จุด Gauss ใน element ยังไม่มี global FS</p><div class="hash-long">SHA256<br>${esc(result.projectHash)}</div>` : '<p class="inspector-note">ยังไม่มีผลตรงกับข้อมูลปัจจุบัน กดคำนวณทุกเฟสเพื่อเริ่ม</p>');
  }
  $('inspector-content').innerHTML = html;
  if (mode === 'output') renderProbe();
}
function renderProbe() {
  const container = $('probe-content'); if (!container) return;
  if (!probe) { container.innerHTML = '<p class="probe-empty">คลิกผิวโมเดลเพื่อเลือก element และโหนดใกล้ที่สุด หรือเลือกจุดเคลื่อนตัวสูงสุด</p><div class="field-separator"></div>'; return; }
  container.innerHTML = `<dl class="probe-grid"><dt>Node / Element</dt><dd>${probe.nodeIndex + 1} / ${probe.elementIndex + 1}</dd><dt>วัสดุ</dt><dd class="name">${esc(material(probe.materialId)?.name || probe.materialId)}</dd><dt>X / Y / Z (m)</dt><dd>${probe.coordinates.map(v => fmt(v, 2)).join(' / ')}</dd><dt>Δux / Δuy / Δuz</dt><dd>${probe.displacement ? probe.displacement.map(v => fmt(v * 1000, 3)).join(' / ') : '—'} mm</dd><dt>|Δu| (mm)</dt><dd>${fmt(probe.magnitudeMm, 3)}</dd><dt>u (kPa)</dt><dd>${fmt(probe.porePressure, 3)}</dd><dt>σ′yy · อัดบวก (kPa)</dt><dd>${fmt(probe.effectiveStress ? -probe.effectiveStress[1] : null, 3)}</dd><dt>σyy รวม (kPa)</dt><dd>${fmt(probe.totalStress ? -probe.totalStress[1] : null, 3)}</dd><dt>c′–φ′ ratio</dt><dd>${fmt(probe.utilization, 3)}</dd><dt>τmax / su</dt><dd>${fmt(probe.suRatio, 3)}</dd></dl><p class="field-note">Stress / u เฉลี่ยใน element; Δu อ่านจาก node; ดัชนีกำลังใช้ค่าสูงสุดที่จุด Gauss · — = ไม่ใช้เกณฑ์/ไม่อยู่ในช่วงแรงอัด</p>`;
}

async function runAnalysis() {
  errors = validateAdvancedProject(project); renderStatus();
  if (errors.length) { toast('แก้ข้อมูลที่ระบุก่อนคำนวณ'); return; }
  clearResults(null); rebuildMesh();
  if (errors.length || !mesh) { renderStatus(); return; }
  const token = ++generation, snapshot = normalizeAdvancedProject(project), key = advancedProjectKey(snapshot), started = performance.now();
  running = true; $('progress-wrap').hidden = false; $('analysis-progress').value = 0; $('progress-value').textContent = '0%'; $('run-analysis').hidden = true; $('cancel-analysis').hidden = false;
  renderStatus(); renderViewer(); renderStats(); renderDock();
  try {
    const answer = await controller.run(snapshot);
    if (token !== generation || advancedProjectKey(project) !== key) return;
    notify('Solved',answer.projectHash);
    result = answer; elapsed = (performance.now() - started) / 1000; running = false;
    if (!answer.cases.some(c => c.id === selectedPhase)) selectedPhase = answer.cases[0].id;
    mesh = answer.mesh || mesh; $('elapsed').textContent = `${elapsed.toFixed(2)} s · ${answer.cases.length} phases`;
    setStatus(`คำนวณครบ ${answer.cases.length} เฟส — ผลผูกกับข้อมูลปัจจุบัน`);
    setMode('output'); toast('คำนวณสำเร็จ เลือกเฟสและชนิดผลเพื่อสำรวจโมเดล');
  } catch (error) {
    if (token !== generation) return;
    notify('Solver failed',error.message);
    result = null; running = false;
    setStatus(error.name === 'AbortError' ? 'ยกเลิกแล้ว — ไม่มีผลค้างจากการคำนวณนี้' : `คำนวณไม่สำเร็จ: ${error.message}`);
    if (error.name !== 'AbortError') toast(error.message);
  } finally {
    if (token === generation) { running = false; $('progress-wrap').hidden = true; $('run-analysis').hidden = false; $('cancel-analysis').hidden = true; renderStatus(); renderTree(); renderStats(); renderDock(); renderInspector(); renderViewer(); }
  }
}
function download(content, name, type = 'application/json') {
  notify('Export',name);
  const url = URL.createObjectURL(new Blob([content], { type })), link = document.createElement('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function splitLayer() {
  const l = layer(), i = project.layers.indexOf(l), top = i ? project.layers[i - 1].bottomElevation : project.geometry.crestElevation;
  if (project.layers.length >= 8 || !finite(top) || !finite(l.bottomElevation) || top - l.bottomElevation < .5) { toast('แบ่งได้เมื่อหนารวมอย่างน้อย 0.50 m และไม่เกิน 8 ชั้น'); return; }
  const oldBottom = l.bottomElevation, id = `layer-${Date.now().toString(36)}`;
  l.bottomElevation = (top + oldBottom) / 2;
  project.layers.splice(i + 1, 0, { ...l, id, name: `${l.name} · ส่วนล่าง`.slice(0, 120), bottomElevation: oldBottom });
  project.basis.layering = 'user-specified-horizontal'; projectChanged({ rebuild: true, full: true });
}
function removeLayer() {
  if (project.layers.length <= 1) return;
  const i = project.layers.findIndex(l => l.id === selectedLayer);
  if (i < 0) return;
  if (i > 0) { project.layers[i - 1].bottomElevation = project.layers[i].bottomElevation; project.layers.splice(i, 1); selectedLayer = project.layers[i - 1].id; }
  else { project.layers.splice(0, 1); selectedLayer = project.layers[0].id; }
  selectedMaterial = layer().materialId; project.basis.layering = 'user-specified-horizontal'; projectChanged({ rebuild: true, full: true });
}
function addPhase() {
  if (project.phases.length >= 12) { toast('รองรับไม่เกิน 12 เฟส'); return; }
  const p = phase(), copy = { ...p, id: `phase-${Date.now().toString(36)}`, label: `Trial ${project.phases.length + 1} · กรณีทดลอง`, parentId: p.enabled ? p.id : null, enabled: true };
  project.phases.push(copy); selectedPhase = copy.id; projectChanged({ full: true }); setMode('phases');
}
function removePhase() {
  if (project.phases.length <= 1) { toast('ต้องเหลืออย่างน้อยหนึ่งเฟส'); return; }
  const p = phase(), children = project.phases.filter(x => x.parentId === p.id);
  if (children.length) { toast(`ยังมีเฟสอ้างอิง ${p.id}: เปลี่ยนเฟสแม่ของ ${children.map(c => c.id).join(', ')} ก่อน`); return; }
  project.phases = project.phases.filter(x => x.id !== p.id); selectedPhase = project.phases[0].id; projectChanged({ full: true });
}
function selectLayer(id) { selectedLayer = id; selectedMaterial = layer().materialId; if (!['soil', 'mesh'].includes(mode)) setMode('soil'); else { renderTree(); renderDock(); renderInspector(); } }
function selectPhase(id) { selectedPhase = id; probe = null; if (!['output', 'loads', 'phases'].includes(mode)) setMode('phases'); else { renderTree(); renderStats(); renderDock(); renderInspector(); renderViewer(); } }
function viewMode(which) {
  if (which!=='3d') {
    $('projection').value='ortho'; viewer.setOptions({perspective:false});
  }
  document.querySelectorAll('.view-buttons .tool-button').forEach(b => b.classList.toggle('selected', b.id === `view-${which}`));
  if (which === 'section') viewer.crossSection(); else if (which === 'top') viewer.topView(); else viewer.reset();
}
document.addEventListener('click', event => {
  const modeButton = event.target.closest('[data-mode]'); if (modeButton) { setMode(modeButton.dataset.mode); return; }
  const layerButton = event.target.closest('[data-select-layer]'); if (layerButton) { selectLayer(layerButton.dataset.selectLayer); return; }
  const phaseButton = event.target.closest('[data-select-phase]'); if (phaseButton) { selectPhase(phaseButton.dataset.selectPhase); return; }
  const materialButton = event.target.closest('[data-select-material]'); if (materialButton) { selectedMaterial = materialButton.dataset.selectMaterial; setMode('materials'); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'actual') {
    deformationScale=1; $('toggle-deform').checked=true; renderViewer(); renderInspector();
  }
  if (action === 'play' && result) {
    if (phaseTimer) stopPlayback();
    else {
      phaseTimer=setInterval(()=>{
        const i=result.cases.findIndex(c=>c.id===selectedPhase);
        selectPhase(result.cases[(i+1)%result.cases.length].id);
      },1250);
      $('phase-play').textContent='Pause';
    }
  }
  if (action === 'run') runAnalysis();
  if (action === 'material') { selectedMaterial = layer().materialId; setMode('materials'); }
  if (action === 'split-layer') splitLayer();
  if (action === 'remove-layer') removeLayer();
  if (action === 'add-phase') addPhase();
  if (action === 'remove-phase') removePhase();
  if (action === 'section') viewMode('section');
  if (action === 'reset') $('reset-dialog').showModal();
  if (action === 'max-node') { const values = currentResult()?.magnitude; if (values?.length) viewer.selectNode(values.reduce((best, value, i) => value > values[best] ? i : best, 0)); }
});
function updateField(target) {
  const key = target.dataset.key;
  if (!key || !(target.dataset.group || target.dataset.material || target.dataset.layer || target.dataset.phase)) return false;
  let value = target.type === 'checkbox' ? target.checked : target.type === 'number' ? target.value.trim() === '' ? NaN : Number(target.value) : target.value;
  if (target.dataset.material) {
    const i = project.materials.findIndex(m => m.id === target.dataset.material);
    if (i < 0) return false;
    project.materials[i] = markMaterialFieldEdited(project.materials[i], key, value);
    const head = target.closest('.field')?.querySelector('.field-head');
    if (head && materialFieldUsage(project.materials[i], key) !== 'stored') { const old = head.querySelector('.badge'); if (old) old.outerHTML = provenanceBadge(project.materials[i], key); }
  } else if (target.dataset.layer) {
    const l = project.layers.find(x => x.id === target.dataset.layer); if (!l) return false; l[key] = value; selectedMaterial = l.materialId; project.basis.layering = 'user-specified-horizontal';
  } else if (target.dataset.phase) {
    const p = project.phases.find(x => x.id === target.dataset.phase); if (!p) return false; if (key === 'parentId' && value === '') value = null; p[key] = value;
  } else {
    const group = target.dataset.group; project[group][key] = value;
    const sourceLabel = group === 'geometry' && ['crestElevation', 'toeElevation'].includes(key) ? 'SD-02' : group === 'loads' && key === 'surcharge' ? '1 tf/m² = 9.80665' : '';
    const oldBadge = target.closest('.field')?.querySelector('.field-head .badge'); if (sourceLabel && oldBadge) oldBadge.outerHTML = sourceBadge(group, key, sourceLabel);
    if (group === 'geometry' && ['toeElevation', 'foundationDepth'].includes(key)) project.layers[project.layers.length - 1].bottomElevation = project.geometry.toeElevation - project.geometry.foundationDepth;
  }
  projectChanged({ rebuild: !!target.dataset.layer || target.dataset.group === 'geometry' || target.dataset.group === 'analysis', full: target.tagName === 'SELECT' || target.type === 'radio' });
  return true;
}
document.addEventListener('input', event => {
  const target = event.target;
  if (target.type === 'number' || target.type === 'text') updateField(target);
  if (target.id === 'deform-scale') { deformationScale = Number(target.value); viewer.setOptions({ exaggeration: deformationScale }); updateScale(); $('deform-factor-label').textContent = `×${target.value}`; }
});
document.addEventListener('change', event => {
  const target = event.target;
  if (target.type !== 'number' && target.type !== 'text') updateField(target);
  if (target.hasAttribute('data-view-phase')) selectPhase(target.value);
  if (target.hasAttribute('data-view-layer')) selectLayer(target.value);
  if (target.hasAttribute('data-view-material')) { selectedMaterial = target.value; renderMaterialTable(); renderInspector(); }
  if (target.hasAttribute('data-view-field')) { selectedField = target.value; renderViewer(); }
  if (['toggle-mesh', 'toggle-water', 'toggle-deform'].includes(target.id)) { renderViewer(); if (mode === 'output') renderInspector(); }
  if (target.id === 'view-basis') { displacementBasis=target.value; renderViewer(); }
  if (target.id === 'toggle-vectors') { vectors=target.checked; renderViewer(); }
  if (target.id === 'projection') { viewer.setOptions({perspective:target.value==='perspective'}); viewMode('3d'); }
  if (target.id === 'section-z') { viewer.setOptions({sectionZ:Number(target.value)}); viewMode('section'); }
  if (target.id === 'output-deform') { $('toggle-deform').checked = target.checked; viewer.setOptions({ deform: target.checked }); updateScale(); }
  if (target.id === 'volume-wireframe') { volumeWireframe = target.checked; viewer.setOptions({ xray: target.checked, mesh: true }); }
});
$('save-png').onclick=()=>{
  const link=document.createElement('a');
  link.download='GeoFlow-view.png'; link.href=viewer.snapshot(); link.click(); notify('Export',link.download);
};
$('save-section').onclick=()=>{
  const data=currentResult();
  if (!data || !mesh) return;
  const z=Number($('section-z').value);
  const rows=['node_1based,element_1based,x_m,y_m,z_m,reference_dx_m,reference_dy_m,reference_dz_m,increment_dx_m,increment_dy_m,increment_dz_m,element_u_kPa,element_effective_yy_tension_kPa,project_sha256,phase'];
  for (const f of sectionFaces(mesh,z)) for (const i of f.quadraticNodes||f.nodes)
    rows.push([i+1,f.element+1,...mesh.nodes[i],...data.displacements[i],...data.phaseDisplacements[i],data.porePressure[f.element],data.effectiveStress[f.element][1],result.projectHash,data.id].join(','));
  download(rows.join('\r\n'),'GeoFlow-Z'+z+'.csv','text/csv');
};
$('export-english').onclick=()=>{
  try {
    const html=buildEnglishReport({project,result,verification:runVerificationBenchmarks()});
    download(html,'GeoFlow-calculation-EN.html','text/html;charset=utf-8');
  } catch(error) {toast(error.message);}
};
$('run-analysis').addEventListener('click', runAnalysis);
$('cancel-analysis').addEventListener('click', () => { notify('Cancelled','Studio'); clearResults('ยกเลิกแล้ว — ไม่มีผลจากการคำนวณที่ยกเลิก'); renderStatus(); renderTree(); renderStats(); renderDock(); renderViewer(); renderInspector(); });
$('view-3d').addEventListener('click', () => viewMode('3d')); $('view-section').addEventListener('click', () => viewMode('section')); $('view-top').addEventListener('click', () => viewMode('top')); $('fit-view').addEventListener('click', () => viewMode('3d'));
$('add-layer').addEventListener('click', splitLayer); $('add-phase').addEventListener('click', addPhase);
$('save-project').addEventListener('click', () => { try { const p = normalizeAdvancedProject(project); download(JSON.stringify({ format: 'riverbank-geotechnical-project', createdAt: new Date().toISOString(), project: p }, null, 2), 'S6006-Geotechnical-Project.json'); toast('บันทึกพารามิเตอร์ ชั้นดิน และเฟสเป็น JSON แล้ว'); } catch (error) { toast(error.message); } });
$('import-project').addEventListener('click', () => $('project-file').click());
$('project-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('ไฟล์โครงการต้องไม่เกิน 5 MB');
    const next = normalizeAdvancedProject(await file.text());
    clearResults('นำเข้าโครงการแล้ว — พร้อมคำนวณใหม่'); project = next; selectedLayer = project.layers[0].id; selectedMaterial = layer().materialId; selectedPhase = project.phases.find(p => p.enabled)?.id || project.phases[0].id; meshKey = ''; rebuildMesh(); setMode('soil'); renderStatus(); toast('นำเข้าข้อมูลแล้ว และตรวจที่มาพารามิเตอร์กับชุดอ้างอิงใหม่');
  } catch (error) { toast(`เปิดโครงการไม่สำเร็จ: ${error.message}`); }
  finally { event.target.value = ''; }
});
$('export-report').addEventListener('click', () => { try { const html = buildAdvancedReport({ project: normalizeAdvancedProject(project), result, screenshot: mode === 'materials' ? null : viewer.snapshot(), view: { phaseId: selectedPhase, field: mode === 'output' ? selectedField : 'material', deformed: $('toggle-deform').checked && !!currentResult(), deformationScale } }); download(html, 'S6006-Geotechnical-Report.html', 'text/html;charset=utf-8'); toast('ดาวน์โหลดรายงานพร้อมพารามิเตอร์และฐานการคำนวณแล้ว'); } catch (error) { toast(error.message); } });
$('export-csv').addEventListener('click', () => { if (!result) return; try { download(advancedResultsCsv({ project: normalizeAdvancedProject(project), result }), 'S6006-Geotechnical-Results.csv', 'text/csv;charset=utf-8'); toast('ดาวน์โหลดผลตัวเลข CSV แล้ว'); } catch (error) { toast(error.message); } });
$('export-json').addEventListener('click', () => { if (!result) return; download(JSON.stringify(result), 'S6006-Geotechnical-Full-Results.json'); toast('ดาวน์โหลดพารามิเตอร์ เมช และผลทุกโหนด/องค์ประกอบเป็น JSON แล้ว'); });
$('reset-project').addEventListener('click', () => $('reset-dialog').showModal()); $('cancel-reset').addEventListener('click', () => $('reset-dialog').close());
$('confirm-reset').addEventListener('click', () => { $('reset-dialog').close(); clearResults('คืนค่าตั้งต้น S6006 แล้ว'); project = createAdvancedProject(); selectedLayer = project.layers[0].id; selectedMaterial = layer().materialId; selectedPhase = 'service'; meshKey = ''; rebuildMesh(); setMode('soil'); renderStatus(); });
$('show-assumptions').addEventListener('click', () => {
  $('assumptions-content').innerHTML = `<p>โปรแกรมเตรียมข้อมูลและแก้สมการ FEM หลายวัสดุได้ โดยใช้ค่าจากเอกสารร่วมกับสมมติฐานที่แสดงกำกับ</p><h3>วิธีวิเคราะห์ที่ใช้จริง</h3><ul>${advancedWarnings(project).map(w => `<li>${esc(w)}</li>`).join('')}</ul><h3>พารามิเตอร์ที่ส่งผลในรุ่นนี้</h3><p><b>E′, ν′, γunsat, γsat</b> ใช้ประกอบสมดุลแต่ละ element; <b>c′/φ′</b> ใช้ดัชนี Mohr–Coulomb เฉพาะวัสดุ effective; <b>su</b> ใช้ดัชนี τmax/su แยกต่างหากหลังแก้ elastic ไม่ใช่ Undrained A/B/C</p><h3>ทะเบียนที่เตรียมไว้สำหรับต่อยอด</h3><p>kx, ky, kz, K₀ และ ψ บันทึกและส่งออกได้ แต่ยังไม่ใช้ในสมการของรุ่นนี้ ไม่มี Hardening Soil, plasticity, strength reduction, consolidation หรือ global FS</p><h3>ต้นฉบับ S6006</h3><p><a href="https://drive.google.com/file/d/1rPYcaPaZLdxwgJ9XuI808WJnzTBlBTnh/view" target="_blank" rel="noopener">รายการคำนวณ · ตารางดินหน้า 16</a><br><a href="https://drive.google.com/file/d/1_4xSWK7Z0dGNkIuleaWB-cOOiFb7Hngc/view" target="_blank" rel="noopener">แบบ · SD-02 หน้า 36</a></p>`;
  $('assumptions-dialog').showModal();
});
$('close-assumptions').addEventListener('click', () => $('assumptions-dialog').close());
$('verify-fem').addEventListener('click', () => {
  try {
  const checks = runVerificationBenchmarks();
  $('verification-content').innerHTML = `<div class="parameter-status"><b>${checks.passed ? 'ผ่านการทดสอบสมการอ้างอิง' : 'พบรายการที่ไม่ผ่านเกณฑ์'}</b><br>${esc(VALIDATION_NOTE)}</div><h3>คำนวณทดสอบจริงในเบราว์เซอร์นี้</h3><div class="table-scroll"><table><thead><tr><th>การทดสอบ</th><th>FEM</th><th>คำตอบอ้างอิง</th><th>ผล</th></tr></thead><tbody>${checks.checks.map(c => `<tr><td>${esc(c.title)}<div class="field-note">${esc(c.note)}</div></td><td class="num">${compact(c.actual)} ${esc(c.unit)}</td><td class="num">${compact(c.expected)} ${esc(c.unit)}</td><td>${badge(c.passed ? 'document' : 'assumed', c.passed ? 'ผ่าน' : 'ไม่ผ่าน')}<div class="field-note">error ${finite(c.error) ? c.error.toExponential(2) : '—'}</div></td></tr>`).join('')}</tbody></table></div><h3>เมื่อเทียบกับ PLAXIS 3D</h3><div class="table-scroll"><table><thead><tr><th>หัวข้อ</th><th>โปรแกรมนี้</th><th>PLAXIS</th></tr></thead><tbody>${PLAXIS_COMPARISON.map(c => `<tr><td>${esc(c.topic)}</td><td>${esc(c.ours)}</td><td>${esc(c.plaxis)}</td></tr>`).join('')}</tbody></table></div><p class="inspector-note">ยังไม่ได้เทียบผลกับโมเดลที่รันใน PLAXIS จริง การผ่านสมการตัวอย่างยืนยันขอบเขตที่ทดสอบ และไม่ยืนยันว่าเทียบเท่า PLAXIS หรือรับรองแบบ S6006</p>`;
  $('verification-dialog').showModal();
  } catch (error) { toast(`ตรวจสมการไม่สำเร็จ: ${error.message}`); }
});
$('close-verification').addEventListener('click', () => $('verification-dialog').close());
$('version').textContent = `v${ADVANCED_VERSION}`;
if (typeof globalThis.__GEOTECH_REVIEW_HTML__ === 'string') $('review-link').addEventListener('click', event => { event.preventDefault(); download(globalThis.__GEOTECH_REVIEW_HTML__, 'S6006-Design-Review.html', 'text/html;charset=utf-8'); });
errors = validateAdvancedProject(project); rebuildMesh(); setMode(location.hash.slice(1) in modes ? location.hash.slice(1) : 'soil'); renderStatus();
