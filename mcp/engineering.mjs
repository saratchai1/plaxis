import {z} from 'zod';
import {templates,readRecords} from '../teamg/templates.mjs';
import {makeSlices,bishop} from '../web/soil3d/stability-kernel.mjs';
import {solveSpencer} from '../web/soil3d/spencer-screen.mjs';
import {parseProblem} from '../workflows/planner.mjs';
import {define,solve,solveModel,reject,hash,execute} from './bridge.mjs';

const num=z.number(), positive=num.positive(), index=z.int().nonnegative(), obj=z.record(z.string(),z.unknown());
const face=z.enum(['left','right','top','bottom','front','back']);
const vector=z.array(num).min(2).max(3);
const tools=[solveModel];
const add=(...args)=>tools.push(define(...args));
const ensure=(ok,message)=>{if(!ok)reject('INVALID_INPUT',message);};
const schema=z.strictObject;
function requireMesh(model) {
  ensure(['elastic','seepage','dynamic','consolidation'].includes(model.analysis),'Expected a general Q4/H8 solid or hydraulic model');
}
function rectangular(model) {
  requireMesh(model);
  const g=model.geometry;
  ensure(g?.cells?.length===2&&g.size?.length===2&&g.cells.every(n=>Number.isInteger(n)&&n>0&&n<=5000)
    &&g.cells[0]*g.cells[1]<=10000&&!g.top,'Expected rectangular structured Q4 grid');
  return g;
}
function modelEdit(name,description,fields,edit){
  add(name,description+' Stateless. Returns edited model and fresh solver output. Use data.model for the next call.',
    {model:obj,...fields},async(a,signal)=>{
      const m=structuredClone(a.model);
      const details=edit(m,a);
      const result=await solve(m,signal);
      return {model:m,result,details:details??null};
    });
}
const row=z.array(index).min(1).max(10000);
modelEdit('create_volume','Set rectangular H8 volume in m. Model must specify mode=3d.',
  {size_m:z.tuple([positive,positive,positive]),cells:z.tuple([index.positive(),index.positive(),index.positive()])},(m,a)=>{
    requireMesh(m);
    ensure(m.mode==='3d','Only H8 mode=3d');
    m.geometry={size:a.size_m,cells:a.cells};
  });
modelEdit('create_surface','Set top elevations (m) at successive x nodes. Layer rows follow terrain.',
  {top_m:z.array(num).min(2).max(5001)},(m,a)=>{
    requireMesh(m);
    ensure(m.geometry?.cells?.[0]+1===a.top_m.length,'Supply nx+1 top elevations');
    m.geometry.top=a.top_m;
  });
modelEdit('create_embankment','Raise a Q4 terrain with trapezoidal profile in m. Existing material rows stretch with terrain. No staged fill or implicit gravity.',
  {baseLeft_m:num,crestLeft_m:num,crestRight_m:num,baseRight_m:num,height_m:positive},(m,a)=>{
    const g=rectangular(m);
    const [x0,y0]=g.origin??[0,0],dx=g.size[0]/g.cells[0];
    const {baseLeft_m:l,crestLeft_m:b,crestRight_m:c,baseRight_m:r}=a;
    ensure(x0<=l&&l<b&&b<c&&c<r&&r<=x0+g.size[0],'Invalid embankment limits');
    ensure([l,b,c,r].every(x=>Math.abs((x-x0)/dx-Math.round((x-x0)/dx))<1e-8),'Align toes and crests with mesh nodes');
    g.top=Array.from({length:g.cells[0]+1},(_,i)=>{
      const x=x0+dx*i;
      return y0+g.size[1]+a.height_m*Math.max(0,Math.min((x-l)/(b-l),1,(r-x)/(r-c)));
    });
  });
modelEdit('create_borehole','Project one borelog through rectangular Q4 domain. Bases measured down from top must coincide with row boundaries.',
  {boreholeId:z.string().trim().min(1).max(64),layers:z.array(schema({baseDepth_m:positive,material:index})).min(1).max(5000)},(m,a)=>{
    const g=rectangular(m),h=g.size[1]/g.cells[1];
    const rows=[];
    for(const layer of a.layers) {
      const n=layer.baseDepth_m/h;
      ensure(layer.material<m.materials.length&&Math.abs(n-Math.round(n))<1e-8&&Math.round(n)>rows.length&&Math.round(n)<=g.cells[1],
        'Invalid borelog, materials or unaligned interfaces');
      while(rows.length<Math.round(n))rows.push(layer.material);
    }
    ensure(rows.length===g.cells[1],'Borelog must cover full thickness');
    g.layerIds=rows.reverse();
    return {boreholeId:a.boreholeId,layers:a.layers};
  });

function elasticStage(m,i) {
  ensure(m.analysis==='elastic','Only independent static elastic equilibria support changing active cells');
  const stage=(m.stages??=[{}])[i];
  ensure(stage,'Unknown stage');
  return stage;
}
for(const name of ['activate_element','deactivate_element']) {
  modelEdit(name,'Toggle zero-based cell IDs in one independent elastic equilibrium. No history transfer.',
    {stage:index,elements:row},(m,a)=>{
      const stage=elasticStage(m,a.stage),off=new Set(stage.inactive??[]);
      for(const e of a.elements) {
        ensure(off.has(e)===(name==='activate_element'),'Element already in requested state');
        if(name==='activate_element')off.delete(e);else off.add(e);
      }
      stage.inactive=[...off];
    });
}
for(const tunnel of [false,true]) {
  modelEdit(tunnel?'create_tunnel':'create_excavation',
    'Remove Q4 cells by centroid for one independent elastic equilibrium. Stair-step opening (m), no lining or automatic load redistribution.',
    {stage:index,...(tunnel?{centre_m:z.tuple([num,num]),radius_m:positive}:{left_m:num,right_m:num,depth_m:positive})},(m,a)=>{
      const g=rectangular(m),stage=elasticStage(m,a.stage),[nx,ny]=g.cells;
      const [x0,y0]=g.origin??[0,0],[w,h]=g.size;
      if(tunnel) {
        const [x,y]=a.centre_m;
        ensure(Math.min(x-x0,x0+w-x,y-y0,y0+h-y)>a.radius_m,'Tunnel must be internal');
      }else ensure(a.left_m>=x0&&a.left_m<a.right_m&&a.right_m<=x0+w&&a.depth_m<h,'Invalid excavation');
      const off=new Set(stage.inactive??[]),removed=[];
      for(let i=0;i<nx*ny;i++) {
        const x=x0+(i%nx+.5)*w/nx,y=y0+(Math.floor(i/nx)+.5)*h/ny;
        if(tunnel?Math.hypot(x-a.centre_m[0],y-a.centre_m[1])<=a.radius_m:
          x>=a.left_m&&x<=a.right_m&&y>=y0+h-a.depth_m) {
          if(tunnel)ensure(i%nx>0&&i%nx<nx-1&&i>=nx&&i<nx*(ny-1),'Refine mesh for internal tunnel');
          if(!off.has(i))removed.push(i);
          off.add(i);
        }
      }
      ensure(removed.length,'No new cells selected');
      stage.inactive=[...off];
      return {removed};
    });
}
modelEdit('set_permeability','Set hydraulic conductivity in m/s for one zero-based material across all flow stages.',
  {materialIndex:index,conductivity_m_s:z.union([positive,z.array(positive).min(2).max(3)])},(m,a)=>{
    ensure(['seepage','consolidation'].includes(m.analysis)&&m.materials?.[a.materialIndex],'Expected hydraulic material');
    m.materials[a.materialIndex].k=a.conductivity_m_s;
  });
modelEdit('change_material','Replace one zero-based material definition throughout the model. All stages rerun.',
  {materialIndex:index,material:obj},(m,a)=>{
    requireMesh(m);
    ensure(m.materials[a.materialIndex],'Unknown material');
    m.materials[a.materialIndex]=a.material;
  });
modelEdit('set_phase_duration','Set transient stage duration (s) and steps.',
  {stage:index,duration_s:positive,steps:index.positive().max(2000)},(m,a)=>{
    requireMesh(m);
    ensure(m.analysis!=='elastic'&&m.stages?.[a.stage],'Select an existing transient stage');
    Object.assign(m.stages[a.stage],{duration:a.duration_s,steps:a.steps});
  });

function modify(m,key,change) {
  requireMesh(m);
  const original=m[key]??[];
  if(!m.stages||m.stages.some(s=>!(key in s)))m[key]=change(original);
  for(const stage of m.stages??[]) if(key in stage) stage[key]=change(stage[key]);
}
const load=(m,value)=>modify(m,'loads',list=>[...list,value]);
const replace=(list,c)=>[...list.filter(b=>!(b.axis===c.axis&&b.face===c.face)),c];
const constrain=(m,c)=>modify(m,'constraints',list=>replace(list,c));
modelEdit('set_displacement_boundary','Replace prescribed face component (m) across stages.',
  {face,axis:z.enum(['x','y','z']),value_m:num},(m,a)=>constrain(m,{face:a.face,axis:a.axis,value:a.value_m}));
modelEdit('set_stress_boundary','Append face traction vector (Pa) across stages.',
  {face,traction_Pa:vector},(m,a)=>load(m,{face:a.face,traction:a.traction_Pa}));
modelEdit('apply_point_load','Append force (N) at zero-based node across stages. Axisymmetric models use total ring force.',
  {node:index,force_N:vector},(m,a)=>load(m,{node:a.node,force:a.force_N}));
modelEdit('apply_line_load','Append edge load (N/m) on plane section with 1 m out-of-plane thickness across stages.',
  {face,force_N_m:z.tuple([num,num])},(m,a)=>{
    ensure(['plane_stress','plane_strain'].includes(m.mode),'Requires unit thickness plane model');
    load(m,{face:a.face,traction:a.force_N_m});
  });
modelEdit('apply_gravity','Append body acceleration (m/s²) across stages. Requires density kg/m³.',
  {acceleration_m_s2:vector},(m,a)=>load(m,{gravity:a.acceleration_m_s2}));
modelEdit('set_flow_boundary','Append face inward Darcy flux (m/s) across stages. Do not also prescribe head there.',
  {face,fluxIn_m_s:num},(m,a)=>{
    for(const stage of m.stages??[{}])
      ensure(!(stage.constraints??m.constraints??[]).some(c=>c.face===a.face&&c.axis==='p'),'Head already prescribed');
    load(m,{face:a.face,fluxIn:a.fluxIn_m_s});
  });
modelEdit('set_drainage_condition','Consolidation. Prescribe zero excess pressure on a face across stages.',
  {face},(m,a)=>{
    ensure(m.analysis==='consolidation','Requires consolidation');
    constrain(m,{face:a.face,axis:'p',value:0});
  });
modelEdit('set_phreatic_surface','Seepage. Prescribe constant total head (m) along one face. No free-surface search or unsaturated flow.',
  {face,head_m:num},(m,a)=>{
    ensure(m.analysis==='seepage','Requires saturated seepage');
    constrain(m,{face:a.face,axis:'p',value:9810*a.head_m});
  });
modelEdit('set_water_level_history','Seepage. Replace total head (m) at one face in each existing timed stage. Step changes only.',
  {face,heads_m:z.array(num).min(1).max(100)},(m,a)=>{
    ensure(m.analysis==='seepage'&&m.stages?.length===a.heads_m.length&&m.stages.every(s=>s.duration>0),
      'Specify one head per positive-duration seepage stage');
    m.stages.forEach((s,i)=>s.constraints=replace(s.constraints??m.constraints??[],{face:a.face,axis:'p',value:9810*a.heads_m[i]}));
  });

for(const kind of ['plate','beam','pile','anchor','interface','geogrid']) {
  const bending=['plate','beam'].includes(kind);
  const method=bending?'Euler–Bernoulli beam or unit plate strip':'Axial bar';
  modelEdit('create_'+kind,method+' on distributed springs. E Pa, A m², I m⁴, soil N/m², tip N/m. Stages use force N (+down/right), load N/m. No 3D continuum coupling.',
    {},m=>{
      ensure(m.units==='SI'&&m.analysis==='member'&&(!m.kind||m.kind===kind),'Expected SI member with matching or absent kind');
      m.kind=kind;
    });
}
modelEdit('initialize_stress','Initialize one material point with vertical effective compression (Pa), OCR and a zero strain step. No mesh initialization.',
  {effectiveVertical_Pa:positive,ocr:positive.min(1)},(m,a)=>{
    ensure(m.analysis==='material_point'&&!m.stages,'Supply a material_point definition without stages');
    m.vertical=a.effectiveVertical_Pa;
    m.ocr=a.ocr;
    m.stages=[{strain:[0,0,0,0,0,0]}];
  });

add('get_groundwater_flow','Solve and extract Darcy velocity (m/s) by zero-based cell, all steps. Coordinates follow the model.',
  {model:obj,element:index},async({model,element},signal)=>{
    ensure(['seepage','consolidation'].includes(model.analysis),'Flow field unavailable');
    const r=await solve(model,signal);
    ensure(r.states[0].flux[element],'Invalid element');
    return {model,element,samples:r.states.map(s=>({time_s:s.time,velocity_m_s:s.flux[element],fluidResidual:s.fluidResidual}))};
  });
add('get_factor_of_safety','Solve Spencer equilibrium on a supplied trial circle, with Bishop comparison. Screening only. Prescribed hydraulic heads. No FEM reduction or search.',
  {section:schema({toe:num,crest:num,ratio:positive,base:num,river:num,head:num,q:num.nonnegative(),gw:positive,
      layers:z.array(schema({bottom:num,dry:positive,sat:positive,c:num.nonnegative(),phi:num.min(0).lt(60),
        basis:z.enum(['total','effective'])})).min(1).max(32)}),
    x1:num,x2:num,sag:positive,slices:z.int().min(8).max(256)},a=>{
      const circle=makeSlices(a.section,a.x1,a.x2,a.sag,a.slices);
      ensure(circle,'Invalid trial circle');
      const r=solveSpencer(circle.slices,{geometry:circle});
      if(!r.ok)reject('UNCONVERGED',r.reason);
      return {model:a,method:'Spencer circular limit equilibrium, single trial surface',fs:r.fs,
        thrust:r.thrust,bishop:bishop(circle.slices),forceResidual:r.forceResidual,momentResidual:r.momentResidual};
    },'m, kN/m, kN/m³, kPa, degrees');

function summary(result) {
  return {input:result.model,hash:result.sha256,calculatedAt:result.calculatedAt,
    elements:result.mesh.elements.length,states:result.states.map(s=>({time_s:s.time,residual:s.relativeResidual,observations:s.observations}))};
}
add('check_boundary_sensitivity','Rerun general continuum analysis with replacement constraints. Compare final point values in m and Pa. No acceptance threshold.',
  {model:obj,constraints:z.array(obj).min(1)},async({model,constraints},signal)=>{
    requireMesh(model);
    ensure(model.observations?.length&&!model.stages?.some(s=>s.constraints),'Need observations and top-level constraints only');
    const initial=summary(await solve(model,signal));
    const alternate=summary(await solve({...model,constraints},signal));
    ensure(initial.hash!==alternate.hash,'Boundary conditions unchanged');
    const changes=initial.states.at(-1).observations.map((v,i)=>{
      const other=alternate.states.at(-1).observations[i];
      return {point:v.point,deltaU_m:v.u?.map((n,j)=>other.u[j]-n)??null,
        deltaPressure_Pa:v.pressure===null?null:other.pressure-v.pressure};
    });
    return {initial,alternate,changes};
  });
add('export_visualization','Solve and return ASCII legacy VTK 3.0 mesh of last general continuum state with nodal displacement (m) or pressure potential (Pa).',
  {model:obj},async({model},signal)=>{
    requireMesh(model);
    const r=await solve(model,signal),{nodes,elements}=r.mesh,s=r.states.at(-1),quad=nodes[0].length===2;
    const vec=v=>[v[0],v[1],v[2]??0].join(' ');
    const rows=['# vtk DataFile Version 3.0','GeoFlow '+r.sha256,'ASCII','DATASET UNSTRUCTURED_GRID','POINTS '+nodes.length+' double',
      ...nodes.map(vec),'CELLS '+elements.length+' '+elements.length*(quad?5:9),
      ...elements.map(e=>e.length+' '+e.join(' ')),'CELL_TYPES '+elements.length,...elements.map(()=>quad?9:12)];
    const inactive=new Set(model.stages?.at(-1)?.inactive??[]);
    rows.push('CELL_DATA '+elements.length,'SCALARS active int','LOOKUP_TABLE default',...elements.map((_,i)=>inactive.has(i)?0:1));
    rows.push('POINT_DATA '+nodes.length);
    if(s.u)rows.push('VECTORS displacement_m double',...s.u.map(vec));
    if(s.pressure)rows.push('SCALARS '+(model.analysis==='seepage'?'head_times_gamma_Pa':'excess_Pa')+' double','LOOKUP_TABLE default',...s.pressure);
    return {vtk:rows.join('\n')+'\n',time_s:s.time,solverHash:r.sha256,calculatedAt:r.calculatedAt};
  });

add('import_records','Validate a GeoFlow TEAMG header CSV or plain Excel .xlsx (base64, explicit sheet). Does not infer soil properties or authenticate measurements.',
  {kind:z.enum(Object.keys(templates)),csv:z.string().max(1000000).optional(),xlsx:z.string().max(1400000).optional(),sheet:z.string().min(1).max(31).optional()},
  async({kind,csv,xlsx,sheet},signal)=>{
    ensure((csv&&xlsx===undefined&&sheet===undefined)||(csv===undefined&&xlsx&&sheet),'Specify csv or xlsx plus sheet');
    const text=csv??await execute(['workflows/workbook.py'],{xlsx,sheet},signal);
    const records=readRecords(kind,text.replace(/^\uFEFF/,''));
    ensure(records.length>0&&records.length<=5000,'Use 1–5000 records');
    return {records,kind,sourceHash:hash(csv??xlsx),header:templates[kind],classification:'USER_SUPPLIED_UNVERIFIED'};
  },'Explicit per template header or laboratory unit column');

add('analyze_problem','Thai/English controlled language. Example elastic W=8m H=4m E=10MPa nu=.3 q=50kPa. Also seepage and consolidation. Returns missing inputs or a calculation report with independent mesh rerun.',
  {problem:z.string().trim().min(1).max(8000),nx:z.int().min(2).max(12).optional(),ny:z.int().min(2).max(12).optional(),
    steps:z.int().min(2).max(12).optional(),
    layers:z.array(schema({baseDepth_m:positive,material:obj})).min(1).max(12).optional(),
    stages:z.array(schema({duration_s:positive,surcharge_Pa:num.nonnegative()})).min(1).max(8).optional()},async(args,signal)=>{
    const plan=parseProblem(args.problem,args);
    if(!plan.model)return plan;
    const model=plan.model,refined=structuredClone(model);
    refined.geometry.cells=refined.geometry.cells.map(n=>2*n);
    if(refined.geometry.layerIds)refined.geometry.layerIds=refined.geometry.layerIds.flatMap(i=>[i,i]);
    const coarse=summary(await solve(model,signal)),fine=summary(await solve(refined,signal));
    const values=v=>v.states.at(-1).observations[0];
    const quantity=model.analysis==='seepage'?'potential_Pa':'displacementY_m';
    const extract=result=>values(result).u?.[1]??values(result).pressure;
    const sensitivity={quantity,coarse:extract(coarse),fine:extract(fine),change:extract(fine)-extract(coarse)};
    return {...plan,instruction:args,status:'REVIEW_REQUIRED',designApproved:false,
      report:{coarse,fine,sensitivity,extraction:'Last state, first observation. Positive y up. No acceptance threshold.'}};
  });
export const engineeringTools=tools;
