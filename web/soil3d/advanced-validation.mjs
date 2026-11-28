import { elevateTet10Mesh, createTet10System, solveTet10System, tet10Shape } from './tet10.mjs';
import { assembleTet10Forces } from './tet10-loads.mjs';

export const VALIDATION_NOTE = 'ทดสอบตัวคำนวณ Tet10 จริงกับสมการที่รู้คำตอบ ใช้คนละเกณฑ์กับการลู่เข้าของ PCG การผ่านรายการนี้ยังไม่ใช่ผลเทียบกับ PLAXIS ที่รันโมเดลเดียวกัน';
export const PLAXIS_COMPARISON = Object.freeze([
  { topic: '3D soil element', ours: 'Tet10 · 10 โหนด · quadratic · 4 Gauss points; เลือก Tet4 เพื่อเปรียบเทียบได้', plaxis: '10-node quadratic tetrahedron', status: 'same-element-family' },
  { topic: 'Elasticity / soil layers', ours: 'E′, ν′, γ ของแต่ละชั้นเข้าสมการ FEM จริง; รอยต่อชั้นเป็นแนวนอน', plaxis: 'Linear elastic และ geometry / soil layering ทั่วไป', status: 'implemented-subset' },
  { topic: 'Mohr–Coulomb / Hardening Soil', ours: 'ยังไม่ทำ plastic return mapping หรือ HS; c′/φ′/su ใช้ตรวจดัชนีเฉพาะจุด', plaxis: 'แบบจำลอง constitutive nonlinear และ plasticity', status: 'not-equivalent' },
  { topic: 'Initial stress', ours: 'Gravity equilibrium จากสภาวะยืดหยุ่นสมมติ; K₀ เก็บในทะเบียน', plaxis: 'K₀ procedure / gravity loading ตามการตั้งค่า', status: 'partial' },
  { topic: 'Water / consolidation', ours: 'Prescribed hydrostatic head; k เก็บไว้แต่ยังไม่มี flow solver', plaxis: 'Groundwater flow / consolidation ตามความสามารถของรุ่น', status: 'partial' },
  { topic: 'Phases', ours: 'สมดุล elastic แยกตามน้ำ/โหลด; parent ใช้เปรียบเทียบ Δu', plaxis: 'Staged construction พร้อมประวัติความเค้นและวัสดุ', status: 'partial' },
  { topic: 'Global factor of safety', ours: 'ยังไม่มี strength reduction; ไม่สร้าง FS จาก local ratio', plaxis: 'Safety analysis / strength reduction', status: 'not-implemented' },
  { topic: 'Numerical comparison', ours: 'มี analytic benchmarks และตัวตรวจ BᵀDB / sparse solve อิสระ', plaxis: 'ยังไม่มี native run ของโมเดลเดียวกันให้เทียบ', status: 'native-comparison-pending' },
]);

function column() {
  const nodes=[];
  for(let y=0;y<=2;y++)for(let z=0;z<=1;z++)for(let x=0;x<=1;x++)nodes.push([x,y,z]);
  const elements=[];
  for(let j=0;j<2;j++){
    const a=j*4,b=a+1,c=a+5,d=a+4,e=a+2,f=a+3,h=a+6,q=a+7;
    elements.push(...[[a,b,c,q],[a,c,d,q],[a,d,h,q],[a,h,e,q],[a,e,f,q],[a,f,b,q]]);
  }
  return elevateTet10Mesh({nodes,elements,surface:[{nodes:[8,11,9],kind:'top',element:6},{nodes:[8,10,11],kind:'top',element:6}],bounds:{min:[0,0,0],max:[1,2,1]}});
}

function parameters(material) {
  return {geometry:{toeElevation:2,crestElevation:2,slopeHV:1,segmentLength:1,rockThickness:0},material,
    loads:{surcharge:10,surchargeWidth:1,surchargeOffset:0,surchargeLength:1,rockUnitWeight:22},water:{gammaW:9.81}};
}

/** Small deterministic tests are run afresh when requested; no canned pass badge. */
export function runVerificationBenchmarks() {
  const checks=[];
  function add(id,title,actual,expected,unit,note,tolerance=1e-8){const error=Math.abs(actual-expected)/Math.max(1,Math.abs(expected));checks.push({id,title,actual,expected,unit,error,tolerance,passed:Number.isFinite(actual)&&error<=tolerance,note});}
  try {
    const mesh=column(),fixed=mesh.nodes.flatMap((p,i)=>p[1]===0?[3*i,3*i+1,3*i+2]:[3*i,3*i+2]);
    const materials=mesh.elements.map((_,e)=>({E:e<6?1000:2000,nu:0,gammaDry:0,gammaSat:0}));
    const system=createTet10System(mesh,materials,{fixedDofs:fixed});
    const force=assembleTet10Forces(parameters(materials[0]),mesh,{riverLevel:-1,groundwaterLevel:-1},system.tetrahedra);
    const solution=solveTet10System(system,force,{tolerance:1e-12,maxIterations:4000});
    const uy=solution.displacements[8*3+1]*1000;
    add('layered-column','อัดแท่งดินสองชั้น · Tet10',uy,-15,'mm','q=10 kPa, h₁=h₂=1 m, E₁=1,000/E₂=2,000 kPa, ν=0; uᵧ=−qΣ(h/E)');
    add('compression-stress','ความเค้นอัดจากสมดุล',solution.effectiveStress[0][1],-10,'kPa','ความเค้นแนวดิ่งของแท่งอนุกรมเท่ากับ −q ในทุกชั้น');

    const shearMaterial={E:2000,nu:.25,gammaDry:0,gammaSat:0};
    const shearFixed=mesh.nodes.flatMap((p,i)=>p[1]===0?[3*i,3*i+1,3*i+2]:[3*i+1,3*i+2]);
    const shearSystem=createTet10System(mesh,shearMaterial,{fixedDofs:shearFixed}),shearForce=new Float64Array(mesh.nodes.length*3);
    for(const face of mesh.surface)for(const n of face.quadraticNodes.slice(3))shearForce[n*3]+=10*.5/3;
    const shear=solveTet10System(shearSystem,shearForce,{tolerance:1e-12,maxIterations:4000});
    add('simple-shear','Simple shear · quadratic mesh',shear.displacements[8*3]*1000,25,'mm','τ=10 kPa, H=2 m, G=E/[2(1+ν)]=800 kPa; uₓ=τH/G');

    const waterMaterial={E:1000,nu:.2,gammaDry:9.81,gammaSat:9.81},waterSystem=createTet10System(mesh,waterMaterial,{fixedDofs:fixed});
    const wp=parameters(waterMaterial);wp.loads.surcharge=0;
    const waterForces=assembleTet10Forces(wp,mesh,{riverLevel:3,groundwaterLevel:3},waterSystem.tetrahedra);
    const water=solveTet10System(waterSystem,waterForces,{tolerance:1e-12,maxIterations:4000});
    add('hydrostatic','สมดุลน้ำกับวัสดุ γ=γw',Math.max(...water.integrationPointStress.flat(2).map(Math.abs)),0,'kPa','วัสดุมีน้ำหนักจำเพาะเท่าน้ำและจมทั้งหมด ความเค้นประสิทธิผลต้องเป็นศูนย์ รวมแรงปริมาตรและแรงผิว');

    const L=[.4,.2,.3,.1],tetNodes=[[0,0,0],[1,0,0],[0,1,0],[0,0,1],[.5,0,0],[.5,.5,0],[0,.5,0],[0,0,.5],[.5,0,.5],[0,.5,.5]];
    const quadratic=tet10Shape(L).reduce((s,N,i)=>s+N*tetNodes[i][0]**2,0);
    add('quadratic-field','สร้างสนามการกระจัดลำดับสอง',quadratic,.04,'m²','ตรวจการแทนพหุนาม x² ที่ x=0.2 ด้วย shape functions 10 โหนด; Tet4 ไม่แทนพหุนามนี้ได้ตรง');
  } catch(error) { checks.push({id:'execution',title:'การเรียกตัวคำนวณ',actual:null,expected:null,unit:'',error:null,tolerance:0,passed:false,note:error instanceof Error?error.message:'การทดสอบไม่สำเร็จ'}); }
  return {checks,passed:checks.length===5&&checks.every(c=>c.passed),plaxisValidated:false,elementType:'tet10'};
}
