import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { diagnosePressureMesh } from '../web/soil3d/riverbank-gradient-review.mjs';
import { tetraGeometry } from '../web/soil3d/fem.mjs';
import { bishop, makeSlices } from '../web/soil3d/stability-kernel.mjs';
import { solveSpencer } from '../web/soil3d/spencer-screen.mjs';
import { sha256Text } from '../web/soil3d/advanced-project.mjs';
import { bankInputs, bankPath, scenarios } from './drawdown.mjs';

export function sampler(mesh, pressure) {
  const elements = mesh.pressureElements.map(ids => {
    const points = ids.map(i => mesh.pressureNodes[i]);
    return { ids, origin: points[0], gradients: tetraGeometry(points).gradients };
  });
  return ([x,y,z]) => {
    for (const { ids, origin, gradients } of elements) {
      const [a,b,c] = origin;
      let p = 0, inside = true;
      for (let i = 0; i < 4; i++) {
        const [dx,dy,dz] = gradients[i];
        const weight = Number(i === 0) + dx*(x-a) + dy*(y-b) + dz*(z-c);
        if (weight < -1e-9) { inside = false; break; }
        p += pressure[ids[i]] * weight;
      }
      if (inside) return p;
    }
    return null; // No extrapolation beyond the FE mesh.
  };
}

// Supplemental LEM, not a FEM strength-reduction result.
export function stability(result, snapshot) {
  const cfg = result.inputs.flow, { geometry:g, loads, layers, water } = cfg.mechanical.project;
  const section = { toe:g.toeElevation, crest:g.crestElevation, ratio:g.slopeHV,
    base:g.toeElevation-g.foundationDepth, river:snapshot.river, head:cfg.initialRiver,
    q:0, gw:water.gammaW, layers:layers.map(l => {
      const m = cfg.mechanical.materials.find(v => v.id === l.materialId);
      return { bottom:l.bottomElevation, dry:m.gammaDry, sat:m.gammaSat, c:m.c, phi:m.phi, basis:'effective' };
    }) };
  const pressure = sampler(result.mesh, snapshot.pressure);
  const run = g.slopeHV*(section.crest-section.toe);
  let tested=0, valid=0, best=null, outsideMesh=0;
  for (const x1 of [-6,0,6,12,18]) for (const x2 of [30,34,38,42,46]) for (const sag of [2,4,6,8,10]) {
    tested++;
    const circle = makeSlices(section,x1,x2,sag,48);
    if (!circle) continue;
    let covered = true;
    for (const s of circle.slices) {
      const p = pressure([s.x,s.y,g.segmentLength/2]);
      if (p === null) { covered = false; break; }
      s.u = Math.max(0,p);
      const offset = s.x-run-loads.surchargeOffset;
      const patch = offset>=0 && offset<=loads.surchargeWidth ? loads.surcharge : 0;
      const armor = s.x>0 && s.x<run ? g.rockThickness*Math.hypot(1,1/g.slopeHV)
        * (loads.rockUnitWeight - (s.z<snapshot.river ? water.gammaW : 0)) : 0;
      const extra = s.b*(patch + armor);
      s.W += extra;
      s.drive += (s.x-circle.cx)*extra/circle.R;
    }
    if (!covered) { outsideMesh++; continue; }
    const r = solveSpencer(circle.slices, { geometry:circle });
    if (!r.ok) continue;
    valid++;
    if (best === null || r.fs < best.spencer) {
      const b = bishop(circle.slices);
      best = { x1, x2, sag, spencer:r.fs, bishop:b.ok ? b.fs : null,
        forceResidual:r.forceResidual, momentResidual:r.momentResidual,
        thrustOutside_m:r.thrust.maxThrustOutside, undefinedThrust:r.thrust.undefinedPoints };
    }
  }
  return { tested, valid, outsideMesh, best, scope:'Trial endpoint LEM, limited circles, inspect thrust line before interpreting' };
}

export function summarize(result, id, mode, refinement) {
  const input = bankInputs(id, mode, refinement);
  if (result.inputHash !== sha256Text(JSON.stringify(input)) ||
      sha256Text(JSON.stringify(result.inputs)) !== result.inputHash ||
      result.id !== id) throw Error('Scenario mismatch for ' + id);
  const { mesh, probe, snapshots, steps, version, calculatedAt, elapsedMs, status, reason } = result;
  const days = scenarios[id];
  const common = { id, mode, refinement, days, version, calculatedAt, elapsedMs, status, reason,
    steps:steps.length, inputHash:result.inputHash, sizes:result.sizes, probe, observations:[] };
  if (status !== 'complete') return common;
  const accepted = steps.filter(s=>s.accepted);
  if (result.lastTime !== days || snapshots.length !== days+1 ||
      snapshots.some((s,i)=>Math.abs(s.time-i)>1e-9 || i && !accepted.some(v=>v.time===s.time)))
    throw Error('Missing daily solution for ' + id);
  const { geometry:g, water:{ gammaW } } = input.flow.mechanical.project;
  const run = g.slopeHV*(g.crestElevation-g.toeElevation);
  const armorNodes = mesh.surface.filter(f => f.kind==='top' && f.nodes.every(i => {
    const x = mesh.nodes[i][0];
    return x>=-1e-9 && x<=run+1e-9;
  })).flatMap(f=>f.quadraticNodes);
  const observations = snapshots.map((s, day) => {
    const audit = diagnosePressureMesh({ nodes:mesh.pressureNodes, elements:mesh.pressureElements,
      materialIds:mesh.materialIds, surface:mesh.surface, pressure:s.pressure, active:s.active, gammaW });
    const stresses = s.effectiveStress ?? s.fields.gauss.map(g=>g.effectiveStress);
    const row = { day, river_m:s.river, probePressure_kPa:s.probePressure,
      excessVsRiver_kPa:s.probePressure-gammaW*(s.river-probe.xyz[1]),
      maxDisplacement_mm:1000*s.maxDisplacement, maxGradient:audit.summary.maxGradient,
      maxArmorBaseMovement_mm:1000*Math.max(...armorNodes.map(i=>Math.hypot(...s.displacement.slice(3*i,3*i+3)))),
      maxVerticalCompression_kPa:Math.max(...stresses.map(s=>-s[1])),
      balance_m3:s.cumulativeWaterBalance };
    if (mode!=='elastic') row.plasticPoints = s.fields.plasticPointsSinceHigh;
    if (!Object.values(row).every(Number.isFinite)) throw Error('Invalid observation');
    return row;
  });
  return { ...common, observations, rejectedSteps:steps.length-accepted.length,
    maxAbsStepBalance_m3:Math.max(...accepted.map(s=>Math.abs(s.balance))),
    stability:stability(result,snapshots.at(-1)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode = 'elastic', ids = 'ABCDEF', level = '1'] = process.argv.slice(2);
  if (!/^[A-F]+$/.test(ids)) throw Error('Invalid scenario ids');
  const refinement = Number(level);
  const report = { classification:'FIELD_DATA_PENDING', designApproval:false,
    scope:'Experimental coupled FE, S6006 geometry and uncalibrated parameters. No safe drawdown rate inferred.',
    scenarios:[] };
  for (const id of ids) {
    bankInputs(id,mode,refinement);
    const raw = JSON.parse(await readFile(bankPath(id, mode, refinement),'utf8'));
    const summary = summarize(raw,id,mode,refinement);
    report.scenarios.push(summary);
    if (summary.status !== 'complete') process.exitCode = 1;
  }
  await mkdir('reports',{recursive:true});
  const suffix = (mode!=='elastic' ? '-'+mode : '') + (refinement===1 ? '' : '-x'+refinement)
    + (ids==='ABCDEF' ? '' : '-' + ids);
  await writeFile('reports/teamg-drawdown'+suffix+'.json', JSON.stringify(report,null,2)+'\n');
}
