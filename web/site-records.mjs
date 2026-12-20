import {normalizeAdvancedProject, advancedProjectKey,sha256Text} from './soil3d/advanced-project.mjs';

const units = {m:1,mm:.001,ft:.3048};
export const boreHeader = 'case_id,source_id,crs,vertical_datum,borehole_id,easting_m,northing_m,ground_m,top_depth_m,base_depth_m,soil_code';
const numberPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
function numeric(input,factor=1) {
  const value = Number(input)*factor;
  if (!numberPattern.test(String(input)) || !Number.isFinite(value)) throw Error('Invalid numeric field: '+input);
  return value;
}
function token(input) {
  if (typeof input!=='string'||!/^([\p{L}\p{M}\d][\p{L}\p{M}\d .:/_%-]{0,89})$/u.test(input))
    throw Error('Missing or invalid identifier: '+input);
  return input;
}

/** Simple CSV without quoting, compatible with the TEAMG borelog template.
 * Headers explicitly determine every length unit. Never infer a vertical datum.
 */
export function boreholes(csv) {
  const [header,...rows] = csv.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);
  const keys = boreHeader.split(',');
  const labels = header.split(',');
  if (!rows.length || rows.length>2000 || labels.length!==keys.length)
    throw Error('Expected the borelog header and 1–2000 intervals.');
  const scales = keys.map((key,i)=>{
    if (key===labels[i]) return key.endsWith('_m') ? 1 : null;
    for (const [unit,scale] of Object.entries(units))
      if (key.endsWith('_m') && labels[i]===key.slice(0,-1)+unit) return scale;
    throw Error('Wrong column or unit for '+key);
  });
  const groups = new Map();
  rows.forEach((row,i)=>{
    const fields=row.split(',').map(v=>v.trim());
    if (fields.length!==keys.length) throw Error('Wrong column count on line '+(i+2));
    const obj=Object.fromEntries(keys.map((key,j)=>[key,scales[j]?numeric(fields[j],scales[j]):token(fields[j])]));
    if (obj.top_depth_m<0 || obj.base_depth_m<=obj.top_depth_m || !Number.isFinite(obj.ground_m-obj.base_depth_m))
      throw Error('Depth must increase downward on line '+(i+2));
    const id=obj.case_id+' / '+obj.borehole_id;
    const hole=groups.get(id)||[];
    if (hole.length && keys.slice(0,8).some(k=>hole[0][k]!==obj[k])) throw Error('Inconsistent source, position or datum at '+id);
    hole.push({...obj,top_m:obj.ground_m-obj.top_depth_m,base_m:obj.ground_m-obj.base_depth_m});
    groups.set(id,hole);
  });
  for (const [id,hole] of groups) {
    hole.sort((a,b)=>a.top_depth_m-b.top_depth_m);
    for (let i=0;i<hole.length;i++) {
      const prior=i ? hole[i-1].base_depth_m : 0;
      if (Math.abs(hole[i].top_depth_m-prior)>1e-8)
        throw Error('Depth gap or overlap in '+id+' at '+prior+' m. Start at ground level.');
    }
  }
  return groups;
}

/** Build a separate project. A point log cannot define lateral soil variation. */
export function profileProject(project, hole, assignments, datum) {
  const p=normalizeAdvancedProject(project);
  const {toeElevation,foundationDepth,crestElevation}=p.geometry;
  const base=toeElevation-foundationDepth;
  if (hole[0].vertical_datum!==datum || !datum) throw Error('Confirm matching model vertical datum before mapping.');
  if (Math.abs(hole[0].ground_m-crestElevation)>1e-8 || Math.abs(hole.at(-1).base_m-base)>1e-8)
    throw Error('A model profile must span the crest '+crestElevation+' m to the base '+base+' m exactly. No automatic extrapolation.');
  p.layers=hole.map((row,i)=>({
    id:'logged-'+(i+1), name:row.soil_code, materialId:assignments[i],
    bottomElevation:i===hole.length-1?base:row.base_m,
  }));
  p.basis.layering='user-specified-horizontal';
  p.basis.notes='Unverified single borehole extended horizontally. No lateral interpolation. Retain original CSV. Log in metres: '+JSON.stringify(hole);
  p.name=(hole[0].case_id+' / '+hole[0].borehole_id+' · Trial horizontal interpretation').slice(0,160);
  return normalizeAdvancedProject(p);
}

export const structureHeader = 'id,type,source_id,start_phase,end_phase,x1_m,y1_m,z1_m,x2_m,y2_m,z2_m,E_GPa,width_mm,depth_mm';
export function sectionRegister(project,csv) {
  const [header,...rows]=csv.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);
  if (header!==structureHeader||!rows.length||rows.length>500) throw Error('Use the exact structural header and 1–500 members.');
  const active=project.phases.filter(p=>p.enabled).map(p=>p.id);
  const ids=new Set();
  const members=rows.map(row=>{
    const fields=row.split(',').map(x=>x.trim());
    if (fields.length!==14) throw Error('Invalid member column count');
    const [id,type,source,start,end]=fields.slice(0,5).map(token);
    if (!['beam','strut','wall-strip','pile'].includes(type)||ids.has(id)) throw Error('Member type unsupported or ID repeated: '+id);
    ids.add(id);
    const a=active.indexOf(start), b=active.indexOf(end);
    if (a<0||b<a) throw Error('Start/end must reference enabled phases in ascending order.');
    const [x,y,z,X,Y,Z,modulus,width,depth]=fields.slice(5).map(value=>numeric(value));
    const length=Math.hypot(x-X,y-Y,z-Z), E=modulus*1e9, w=width/1000, h=depth/1000;
    if (type==='pile'&&width!==depth) throw Error('Circular pile requires identical width and depth (diameter).');
    const area=type==='pile'?Math.PI*w**2/4:w*h;
    const inertia=type==='pile'?Math.PI*w**4/64:w*h**3/12;
    if (![length,E,w,h,area,inertia,E*area,E*inertia].every(v=>v>0&&Number.isFinite(v))) throw Error('Invalid geometry or modulus for '+id);
    return {id,type,source,start_m:[x,y,z],end_m:[X,Y,Z],activePhases:active.slice(a,b+1),length_m:length,
      E_Pa:E,width_m:w,depth_m:h,A_m2:area,I_m4:inertia,EA_N:E*area,EI_Nm2:E*inertia};
  });
  return {schema:'geoflow-member-register/1',analysis:'Inventory only. No soil coupling or element assembly.',
    axes:'X cross-bank, Y elevation, Z along-bank. Local section bends through depth.',
    input:csv, projectSHA256:sha256Text(advancedProjectKey(project)), members};
}
