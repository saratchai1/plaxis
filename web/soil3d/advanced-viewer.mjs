/** Layer-aware 3D surface viewer. All contours use the actual FEM arrays. */
export const ADVANCED_FIELDS = Object.freeze([
  { id: 'material', label: 'วัสดุ / ชั้นดิน', unit: '', location: 'element' },
  { id: 'displacement', label: '|Δu| เทียบ reference', unit: 'mm', location: 'node' },
  { id: 'ux', label: 'Δux หน้าตัด', unit: 'mm', location: 'node' },
  { id: 'uy', label: 'Δuy แนวดิ่ง (+ ขึ้น)', unit: 'mm', location: 'node' },
  { id: 'uz', label: 'Δuz ตามแนว', unit: 'mm', location: 'node' },
  { id: 'phase', label: '|Δu| เทียบเฟสแม่', unit: 'mm', location: 'node' },
  { id: 'pore', label: 'แรงดันน้ำ u', unit: 'kPa', location: 'element' },
  { id: 'sxx', label: 'σ′xx · แรงอัดบวก', unit: 'kPa', location: 'element' },
  { id: 'syy', label: 'σ′yy · แรงอัดบวก', unit: 'kPa', location: 'element' },
  { id: 'szz', label: 'σ′zz · แรงอัดบวก', unit: 'kPa', location: 'element' },
  { id: 'txy', label: 'τ′xy · ตาม convention solver', unit: 'kPa', location: 'element' },
  { id: 'totalYY', label: 'σyy รวม · แรงอัดบวก', unit: 'kPa', location: 'element' },
  { id: 'mean', label: 'p′ · แรงอัดเฉลี่ย', unit: 'kPa', location: 'element' },
  { id: 'deviator', label: 'q · deviatoric stress', unit: 'kPa', location: 'element' },
  { id: 'strain', label: '‖ε‖F · strain tensor norm', unit: '', location: 'element' },
  { id: 'utilization', label: 'เกณฑ์ c′–φ′ / เฉพาะจุด', unit: 'ratio', location: 'element' },
  { id: 'suRatio', label: 'τmax / su · ดัชนีทดลอง', unit: 'ratio', location: 'element' },
]);

export function advancedFieldData(result, field) {
  const spec = ADVANCED_FIELDS.find(f => f.id === field) || ADVANCED_FIELDS[0];
  if (!result || field === 'material') return { ...spec, values: [], min: 0, max: 0 };
  let values = [];
  if (field === 'displacement') values = (result.magnitude || []).map(v => v * 1000);
  else if (['ux', 'uy', 'uz'].includes(field)) values = (result.displacements || []).map(v => v[{ ux: 0, uy: 1, uz: 2 }[field]] * 1000);
  else if (field === 'phase') values = (result.phaseMagnitude || []).map(v => v * 1000);
  else if (field === 'pore') values = result.porePressure || [];
  else if (['sxx', 'syy', 'szz'].includes(field)) values = (result.effectiveStress || []).map(v => -v[{ sxx: 0, syy: 1, szz: 2 }[field]]);
  else if (field === 'txy') values = (result.effectiveStress || []).map(v => v[3]);
  else if (field === 'totalYY') values = (result.totalStress || []).map(v => -v[1]);
  else if (field === 'mean') values = result.meanEffectiveCompression || [];
  else if (field === 'deviator') values = result.deviatorStress || [];
  else if (field === 'strain') values = (result.strain || []).map(v => Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2 + .5 * (v[3] ** 2 + v[4] ** 2 + v[5] ** 2)));
  else if (field === 'utilization') values = result.utilization || [];
  else if (field === 'suRatio') values = result.undrainedShearRatio || [];
  let min = Infinity, max = -Infinity, valid = 0;
  for (const v of values) if (typeof v === 'number' && Number.isFinite(v)) { min = Math.min(min, v); max = Math.max(max, v); valid++; }
  return { ...spec, values, min: valid ? min : 0, max: valid ? max : 0, valid, excluded: values.length - valid };
}

// A section lies on an actual extrusion station. At internal planes choose
// the element on the -Z side, preserving discontinuous element averages.
export function meshStations(mesh) {
  return [...new Set(mesh.elements.flatMap(e => e.slice(0,4).map(i=>mesh.nodes[i][2])))].sort((a,b)=>a-b);
}

export function sectionFaces(mesh, z) {
  const faces = [];
  mesh.elements.forEach((e,element)=>{
    const ids = [0,1,2,3].filter(i=>mesh.nodes[e[i]][2] === z);
    if (ids.length !== 3) return;
    const other = [0,1,2,3].find(i=>!ids.includes(i));
    if (z !== mesh.bounds.min[2] && mesh.nodes[e[other]][2] > z) return;
    const nodes = ids.map(i=>e[i]);
    const edges = [[0,1],[1,2],[0,2],[0,3],[1,3],[2,3]];
    const mids = ids.map((a,i)=>e[4+edges.findIndex(pair=>pair.includes(a) && pair.includes(ids[(i+1)%3]))]);
    faces.push({element, nodes, quadraticNodes:e.length===10?[...nodes,...mids]:null});
  });
  return faces;
}

export function createAdvancedViewer(canvas, { onSelect = () => {}, onLegend = () => {} } = {}) {
  const ctx = canvas.getContext('2d');
  let perspective = false, vectors = false, sectionZ = null, basis = 'reference', reference = null;
  let project = null, mesh = null, result = null, scenario = null;
  let field = 'material', showMesh = false, deform = false, exaggeration = 50, showWater = true, xray = false;
  let yaw = -.68, pitch = .42, zoom = 1, pan = [0, 0], mode = '3d';
  let width = 700, height = 440, selectedNode = -1, selectedElement = -1, projected = [], dirty = false, hitFaces = [];
  const pointers = new Map();
  let pointerStart = null;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const palette = [[48, 88, 168], [51, 143, 190], [65, 176, 161], [189, 214, 122], [229, 171, 84], [199, 85, 78]];
  const rgb = (c, a = 1) => `rgba(${c.map(v => Math.round(v)).join(',')},${a})`;
  const parseColor = value => /^#[0-9a-f]{6}$/i.test(value || '') ? [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)) : [159, 154, 116];
  function scalarColor(v, data) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return [157, 165, 177];
    const position = clamp((v - data.min) / Math.max(data.max - data.min, 1e-15), 0, 1) * (palette.length - 1);
    const i = Math.floor(position), t = position - i;
    return palette[i].map((x, j) => x * (1 - t) + palette[Math.min(i + 1, palette.length - 1)][j] * t);
  }
  function fit() {
    const b = mesh.bounds, center = b.min.map((v, i) => (v + b.max[i]) / 2);
    const screen = [];
    for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) screen.push(projectPoint([x, y, z], center));
    const spanX = Math.max(...screen.map(p => p[0])) - Math.min(...screen.map(p => p[0]));
    const spanY = Math.max(...screen.map(p => p[1])) - Math.min(...screen.map(p => p[1]));
    return { center, scale: Math.min(Math.max(width - 85, 120) / Math.max(spanX, 1), Math.max(height - 114, 120) / Math.max(spanY, 1)) * zoom };
  }
  function projectPoint(point, center) {
    const [x, y, z] = point.map((v, i) => v - center[i]);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const depth = x * sy * cp + y * sp + z * cy * cp;
    const distance = 3 * Math.hypot(...center.map((v,i)=>v-mesh.bounds.min[i]));
    const scale = perspective && mode === '3d' ? distance / Math.max(.1*distance, distance-depth) : 1;
    return [(x * cy - z * sy)*scale, (-x * sy * sp + y * cp - z * cy * sp)*scale, depth];
  }
  function camera(point, data) {
    const p = projectPoint(point, data.center);
    return { x: width * .5 + p[0] * data.scale + pan[0], y: height * .48 - p[1] * data.scale + pan[1], depth: p[2] };
  }
  function normal(points) {
    const a = points[1].map((v, i) => v - points[0][i]), b = points[2].map((v, i) => v - points[0][i]);
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = Math.hypot(...n) || 1;
    return n.map(v => v / len);
  }
  function path(points) { ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); }
  function delta(i,k) {
    if (basis === 'increment') return result.phaseDisplacements[i][k];
    return result.displacements[i][k] + (basis === 'absolute' ? reference.displacements[i][k] : 0);
  }
  function scenes(data) {
    const contours = advancedFieldData(result, field), current = mesh.nodes.map((node, i) => node.map((v, k) => v + (deform && result ? delta(i,k) * exaggeration : 0)));
    projected = current.map(p => camera(p, data));
    const materials = new Map(project.materials.map(m => [m.id, m]));
    const faces = [];
    for (const face of mode==='section' ? sectionFaces(mesh,sectionZ??mesh.bounds.max[2]) : mesh.surface) {
      const material = materials.get(mesh.elementMaterialIds?.[face.element]);
      // Quadratic six-node faces are tessellated through their actual midside
      // nodes, preserving the solved nodal contour and deformed geometry.
      const quad = face.quadraticNodes;
      const triangles = quad?.length === 6 ? [[quad[0], quad[3], quad[5]], [quad[3], quad[1], quad[4]], [quad[5], quad[4], quad[2]], [quad[3], quad[4], quad[5]]] : [face.nodes];
      for (const ids of triangles) {
        const coords = ids.map(i => current[i]), points = ids.map(i => projected[i]);
        let color = parseColor(material?.color);
        if (result && field !== 'material') {
          const vals = contours.location === 'node' ? ids.map(n => contours.values[n]) : [contours.values[face.element]];
          const value = vals.every(v => typeof v === 'number' && Number.isFinite(v)) ? vals.reduce((sum, v) => sum + v, 0) / vals.length : null;
          color = scalarColor(value, contours);
        }
        const n = normal(coords), shade = .8 + .2 * Math.abs(n[0] * -.4 + n[1] * .8 + n[2] * .45);
        faces.push({ points, color: rgb(color.map(v => v * shade), xray && mode === '3d' ? .14 : 1), depth: points.reduce((s, p) => s + p.depth, 0) / 3, stroke: showMesh ? 'rgba(28,52,67,.26)' : null, element: face.element, nodes: ids });
      }
    }
    const add = (verts, color, stroke = null, bias = .02) => {
      const points = verts.map(p => camera(p, data));
      faces.push({ points, color, stroke, depth: points.reduce((s, p) => s + p.depth, 0) / points.length + bias });
    };
    const g = project.geometry, run = (g.crestElevation - g.toeElevation) * g.slopeHV;
    if (field === 'material' && !deform && !xray && g.rockThickness > 0 && (scenario?.rockFactor ?? 1) > 0 && mode !== 'section') {
      const count = Math.min(30, Math.max(10, Math.ceil(run / 1.6))), along = Math.min(14, Math.max(5, Math.ceil(g.segmentLength / 1.8)));
      for (let i = 0; i < count; i++) for (let k = 0; k < along; k++) {
        const x0 = run * i / count, x1 = run * (i + 1) / count, z0 = g.segmentLength * k / along, z1 = g.segmentLength * (k + 1) / along;
        const c = 110 + (i * 17 + k * 29) % 32;
        add([[x0, g.toeElevation + x0 / g.slopeHV + .025, z0], [x1, g.toeElevation + x1 / g.slopeHV + .025, z0], [x1, g.toeElevation + x1 / g.slopeHV + .025, z1], [x0, g.toeElevation + x0 / g.slopeHV + .025, z1]], rgb([c, c + 8, c + 7]), 'rgba(255,255,255,.18)');
      }
    }
    const q = project.loads.surcharge * (scenario?.surchargeFactor ?? 1);
    if (field === 'material' && q > 0 && mode !== 'section') {
      const l = project.loads, x0 = run + l.surchargeOffset, x1 = x0 + l.surchargeWidth, z0 = (g.segmentLength - l.surchargeLength) / 2, z1 = z0 + l.surchargeLength;
      add([[x0, g.crestElevation + .04, z0], [x1, g.crestElevation + .04, z0], [x1, g.crestElevation + .04, z1], [x0, g.crestElevation + .04, z1]], 'rgba(206,137,74,.55)', '#b47e49');
    }
    if (showWater && scenario && scenario.riverLevel > g.toeElevation) {
      const level = scenario.riverLevel, waterX = clamp((level - g.toeElevation) * g.slopeHV, 0, run), z = mode === 'section' ? g.segmentLength + .04 : 0;
      const vertices = mode === 'section' ? [[-g.riverBench, g.toeElevation, z], [0, g.toeElevation, z], [waterX, level, z], [-g.riverBench, level, z]] : [[-g.riverBench, level, 0], [waterX, level, 0], [waterX, level, g.segmentLength], [-g.riverBench, level, g.segmentLength]];
      add(vertices, 'rgba(80,163,190,.32)', 'rgba(73,142,166,.56)', .06);
    }
    faces.sort((a, b) => a.depth - b.depth);
    hitFaces = faces.filter(f => Number.isInteger(f.element));
    onLegend({ ...contours, materials: project.layers.map(l => materials.get(l.materialId)).filter(Boolean), hasResults: !!result });
    return faces;
  }
  function label(text, point, color = '#65828d', fontSize = 11) {
    ctx.font = `${fontSize}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(250,252,253,.94)'; ctx.fillRect(point.x - w / 2 - 5, point.y - 9, w + 10, 18);
    ctx.fillStyle = color; ctx.fillText(text, point.x, point.y);
  }
  function annotations(data) {
    const g = project.geometry, run = (g.crestElevation - g.toeElevation) * g.slopeHV, z = g.segmentLength + .1;
    const toe = camera([0, g.toeElevation, z], data), crest = camera([run, g.crestElevation, z], data);
    label(`Toe ${g.toeElevation.toFixed(2)} m`, { x: toe.x - 5, y: toe.y + 19 });
    label(`Crest ${g.crestElevation.toFixed(2)} m`, { x: crest.x, y: crest.y - 18 });
    if (showWater && scenario) {
      const p = camera([-g.riverBench * .6, scenario.riverLevel, z], data);
      label(`Hr ${scenario.riverLevel.toFixed(2)} m`, { x: p.x, y: p.y - 13 }, '#387f9a', 10);
      if (mode === 'section') {
        const h = scenario.groundwaterLevel, x0 = clamp((h - g.toeElevation) * g.slopeHV, -g.riverBench, run);
        const a = camera([x0, h, z + .02], data), b = camera([run + g.crestWidth, h, z + .02], data);
        ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = '#3a8d9f'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore();
        label(`Hi ${h.toFixed(2)} m · prescribed`, { x: (a.x + b.x) / 2, y: a.y - 12 }, '#3d8799', 10);
      }
    }
    const q = project.loads.surcharge * (scenario?.surchargeFactor ?? 1);
    if (field === 'material' && q > 0 && mode !== 'top') {
      const l = project.loads, x0 = run + l.surchargeOffset, z0 = (g.segmentLength - l.surchargeLength) / 2;
      for (const fx of [.16, .5, .84]) for (const fz of mode === 'section' ? [1] : [.16, .84]) {
        const zz = mode === 'section' ? z : z0 + l.surchargeLength * fz;
        const a = camera([x0 + l.surchargeWidth * fx, g.crestElevation + 2.2, zz], data), b = camera([x0 + l.surchargeWidth * fx, g.crestElevation + .13, zz], data);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        ctx.strokeStyle = '#b17b43'; ctx.fillStyle = '#b17b43'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - 5 * Math.cos(angle - .5), b.y - 5 * Math.sin(angle - .5)); ctx.lineTo(b.x - 5 * Math.cos(angle + .5), b.y - 5 * Math.sin(angle + .5)); ctx.closePath(); ctx.fill();
      }
      const p = camera([x0 + l.surchargeWidth / 2, g.crestElevation + 3, mode === 'section' ? z : g.segmentLength / 2], data);
      label(`q = ${q.toFixed(2)} kPa`, p, '#a77442', 10);
    }
    if (showMesh && mode === 'section') {
      ctx.fillStyle = '#7599ae';
      for (let i = 0; i < mesh.nodes.length; i++) if (mesh.nodes[i][2] === (sectionZ??g.segmentLength) && Math.abs(mesh.nodes[i][1] - mesh.bounds.min[1]) < 1e-6) {
        const p = projected[i]; ctx.beginPath(); ctx.moveTo(p.x, p.y + 1); ctx.lineTo(p.x - 4, p.y + 7); ctx.lineTo(p.x + 4, p.y + 7); ctx.closePath(); ctx.fill();
      }
    }
    const origin = { x: width - 42, y: height - 49 }, base = camera(data.center, data);
    for (const [i, color, text] of [[0, '#bb7c6c', 'X'], [1, '#6b9c7d', 'Y'], [2, '#6995ba', 'Z']]) {
      const v = [...data.center]; v[i] += 1;
      const p = camera(v, data), len = Math.hypot(p.x - base.x, p.y - base.y);
      if (len < .001) continue;
      const x = origin.x + 23 * (p.x - base.x) / len, y = origin.y + 23 * (p.y - base.y) / len;
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.font = '10px system-ui'; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(text, x + (x - origin.x) * .25, y + (y - origin.y) * .25);
    }
    if (selectedNode >= 0 && projected[selectedNode]) {
      const p = projected[selectedNode]; ctx.lineWidth = 2; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#277d9b'; ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      label(`N${selectedNode + 1}`, { x: p.x, y: p.y - 16 }, '#277d9b', 10);
    }
    if (selectedElement >= 0) for (const f of hitFaces.filter(f => f.element === selectedElement)) { path(f.points); ctx.strokeStyle = '#285b95'; ctx.lineWidth = 2; ctx.stroke(); }
  }
  function draw() {
    dirty = false;
    ctx.clearRect(0, 0, width, height);
    const gradient = ctx.createLinearGradient(0, 0, 0, height); gradient.addColorStop(0, '#f8fafc'); gradient.addColorStop(1, '#edf3f6'); ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(112,141,157,.055)'; ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
    for (let y = 0; y < height; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
    if (!mesh || !project) return;
    const data = fit();
    for (const face of scenes(data)) { path(face.points); ctx.fillStyle = face.color; ctx.fill(); if (face.stroke) { ctx.strokeStyle = face.stroke; ctx.lineWidth = .6; ctx.stroke(); } }
    if (xray && mode === '3d') {
      const edges = new Set(); ctx.strokeStyle = 'rgba(63,103,130,.19)'; ctx.lineWidth = .45; ctx.beginPath();
      for (const tet of mesh.elements) for (const [a, b, mid] of [[0, 1, 4], [1, 2, 5], [0, 2, 6], [0, 3, 7], [1, 3, 8], [2, 3, 9]]) {
        const i = Math.min(tet[a], tet[b]), j = Math.max(tet[a], tet[b]), key = `${i}:${j}`; if (edges.has(key)) continue; edges.add(key);
        const p = projected[i], q = projected[j]; ctx.moveTo(p.x, p.y);
        if (tet.length === 10 && projected[tet[mid]]) { const m = projected[tet[mid]]; ctx.lineTo(m.x, m.y); }
        ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
    }
    if (vectors && result) {
      const ids = [...new Set(hitFaces.flatMap(f=>f.nodes))];
      ctx.save();
      ctx.strokeStyle = '#13264f'; ctx.lineWidth = 1.25;
      for (let j=0;j<ids.length;j+=Math.ceil(ids.length/180)) {
        const i=ids[j], p=mesh.nodes[i], a=camera(p,data), b=camera(p.map((v,k)=>v+delta(i,k)*exaggeration),data);
        if (Math.hypot(a.x-b.x,a.y-b.y) < 2) continue;
        const angle=Math.atan2(b.y-a.y,b.x-a.x);
        ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y);
        for (const t of [-.55,.55]) {ctx.moveTo(b.x,b.y);ctx.lineTo(b.x-4*Math.cos(angle+t),b.y-4*Math.sin(angle+t));}
        ctx.stroke();
      }
      ctx.restore();
    }
    annotations(data);
    if (result) {
      const note = (deform ? basis+' ×'+exaggeration : 'Original ×0') + (vectors ? ' · vectors '+basis+' ×'+exaggeration : '');
      label(note, {x:width*.5,y:height-37},'#1a5a63');
    }
  }
  function requestDraw() { if (!dirty) { dirty = true; requestAnimationFrame(draw); } }
  function resize() {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2); width = Math.max(1, r.width); height = Math.max(1, r.height); canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); requestDraw();
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas);
  function emitSelection() {
    if (selectedNode < 0 && selectedElement < 0) { onSelect(null); return; }
    const node = selectedNode >= 0 ? selectedNode : mesh.elements[selectedElement][0];
    const element = selectedElement >= 0 ? selectedElement : mesh.elements.findIndex(e => e.includes(node));
    onSelect({ nodeIndex: node, elementIndex: element, coordinates: mesh.nodes[node], materialId: mesh.elementMaterialIds?.[element], layerId: mesh.elementLayerIds?.[element], displacement: result?.displacements?.[node] || null, phaseDisplacement: result?.phaseDisplacements?.[node] || null, magnitudeMm: result?.magnitude?.[node] === undefined ? null : result.magnitude[node] * 1000, effectiveStress: result?.effectiveStress?.[element] || null, totalStress: result?.totalStress?.[element] || null, strain: result?.strain?.[element] || null, porePressure: result?.porePressure?.[element] ?? null, utilization: result?.utilization?.[element] ?? null, suRatio: result?.undrainedShearRatio?.[element] ?? null });
  }
  function pointInside(p, tri) {
    const [a, b, c] = tri, sign = (q, r, s) => (q.x - s.x) * (r.y - s.y) - (r.x - s.x) * (q.y - s.y);
    const d1 = sign(p, a, b), d2 = sign(p, b, c), d3 = sign(p, c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  }
  function select(x, y) {
    selectedNode = -1; selectedElement = -1;
    const hit = [...hitFaces].reverse().find(f => pointInside({ x, y }, f.points));
    if (hit) {
      selectedElement = hit.element;
      selectedNode = hit.nodes.reduce((best, n) => Math.hypot(x - projected[n].x, y - projected[n].y) < Math.hypot(x - projected[best].x, y - projected[best].y) ? n : best, hit.nodes[0]);
    }
    emitSelection(); requestDraw();
  }
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); pointerStart = { x: e.clientX, y: e.clientY, moved: false }; });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const previous = pointers.get(e.pointerId), dx = e.clientX - previous[0], dy = e.clientY - previous[1];
    if (pointerStart && Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) > 4) pointerStart.moved = true;
    if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) { const old = Math.hypot(previous[0] - other[0], previous[1] - other[1]), now = Math.hypot(e.clientX - other[0], e.clientY - other[1]); if (old > 2) zoom = clamp(zoom * now / old, .35, 4); pan[0] += dx / 2; pan[1] += dy / 2; }
    } else if (e.shiftKey || e.buttons === 2 || mode !== '3d') { pan[0] += dx; pan[1] += dy; }
    else { yaw += dx * .007; pitch = clamp(pitch + dy * .005, -.22, 1.25); }
    pointers.set(e.pointerId, [e.clientX, e.clientY]); requestDraw();
  });
  canvas.addEventListener('pointerup', e => { if (pointerStart && !pointerStart.moved && pointers.size === 1) { const r = canvas.getBoundingClientRect(); select(e.clientX - r.left, e.clientY - r.top); } pointers.delete(e.pointerId); pointerStart = null; });
  canvas.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); pointerStart = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom = clamp(zoom * Math.exp(-e.deltaY * .0011), .35, 4); requestDraw(); }, { passive: false });
  canvas.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '0'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'ArrowLeft') yaw -= .13; if (e.key === 'ArrowRight') yaw += .13;
    if (e.key === 'ArrowUp') pitch = clamp(pitch + .1, -.22, 1.25); if (e.key === 'ArrowDown') pitch = clamp(pitch - .1, -.22, 1.25);
    if (e.key === '+' || e.key === '=') zoom = clamp(zoom * 1.1, .35, 4); if (e.key === '-') zoom = clamp(zoom / 1.1, .35, 4);
    if (e.key === '0') { yaw = -.68; pitch = .42; zoom = 1; pan = [0, 0]; mode = '3d'; }
    requestDraw();
  });
  return {
    setData(data) { reference = data.reference; project = data.project; mesh = data.mesh; result = data.result || null; scenario = data.scenario || null; selectedNode = selectedElement = -1; onSelect(null); requestDraw(); },
    setOptions(options) {
      if (options.basis) basis=options.basis;
      if (typeof options.perspective==='boolean') perspective=options.perspective;
      if (typeof options.vectors==='boolean') vectors=options.vectors;
      if (Number.isFinite(options.sectionZ)) sectionZ=options.sectionZ;
      if (options.field) field = options.field; if (typeof options.mesh === 'boolean') showMesh = options.mesh; if (typeof options.deform === 'boolean') deform = options.deform; if (typeof options.water === 'boolean') showWater = options.water; if (typeof options.xray === 'boolean') xray = options.xray; if (Number.isFinite(options.exaggeration)) exaggeration = options.exaggeration; requestDraw(); },
    reset() { yaw = -.68; pitch = .42; zoom = 1; pan = [0, 0]; mode = '3d'; requestDraw(); },
    crossSection() { mode = 'section'; yaw = 0; pitch = 0; zoom = 1; pan = [0, 0]; requestDraw(); },
    topView() { mode = 'top'; yaw = 0; pitch = Math.PI / 2; zoom = 1; pan = [0, 0]; requestDraw(); },
    selectNode(index) { if (mesh && Number.isInteger(index) && mesh.nodes[index]) { selectedNode = index; selectedElement = mesh.elements.findIndex(e => e.includes(index)); emitSelection(); requestDraw(); } },
    snapshot() {
      draw();
      const spec = advancedFieldData(result,field);
      ctx.save(); ctx.font='12px system-ui'; ctx.textAlign='left'; ctx.fillStyle='#123943';
      const range = spec.valid ? '  '+spec.min.toPrecision(4)+' … '+spec.max.toPrecision(4)+' '+spec.unit : '';
      ctx.fillText((scenario?.id??'')+' · '+spec.label+range,10,18,width-20);
      const position = mode==='section' ? 'Z = '+sectionZ+' m' : mode==='top' ? 'Top' : perspective ? 'Perspective' : 'Orthographic';
      ctx.fillText(position,10,38);
      if (spec.valid) {
        const gradient=ctx.createLinearGradient(110,0,220,0);
        palette.forEach((c,i)=>gradient.addColorStop(i/(palette.length-1),rgb(c)));
        ctx.fillStyle=gradient; ctx.fillRect(110,29,110,9);
      }
      ctx.restore();
      const url=canvas.toDataURL('image/png'); requestDraw(); return url;
    },
    destroy() { observer.disconnect(); },
  };
}
