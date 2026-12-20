// Numeric presets used by both the form and the local server. Units live in the
// labels. The only UI-to-SI conversion takes place here, ahead of general.solve.
const days = ['Duration','ระยะเวลา','d',30,1,365,true];
const steps = ['Steps','จำนวนขั้น','',24,2,90,true];
const segments = ['Elements','จำนวนเอลิเมนต์','',20,4,80,true];
const length = ['Thickness','ความหนา','m',10,1,80];
const soil = ['Shaft springs','สปริงด้านข้าง','MN/m²',10,.01,1000];
const E = ['Modulus E','มอดุลัส E','GPa',30,1,300];
export const demos = {
  clay: {
    title:['Bangkok soft clay consolidation','การทรุดตัวของดินเหนียวอ่อนกรุงเทพฯ'],
    method:'Q4 · Biot',
    scope:['Synthetic plane strain. Uniform step surcharge, saturated elastic soil, confined sides, roller base and top drainage. Settlement at the top centre, excess pressure at the base.',
      'แบบจำลองสังเคราะห์ความเครียดระนาบ เพิ่มน้ำหนักทันที ดินอิ่มน้ำยืดหยุ่น ยึดด้านข้างแนวราบและฐานแนวดิ่ง ระบายน้ำด้านบน วัดการทรุดที่กึ่งกลางผิวดินและแรงดันน้ำส่วนเกินที่ฐาน'],
    fields:{length,width:['Width','ความกว้าง','m',4,1,100],segments:['Vertical rows','จำนวนชั้นเมช','',16,4,40,true],
      modulus:['Modulus E','มอดุลัส E','MPa',10,.2,1000],nu:['Poisson ν','ปัวซอง ν','',.3,.02,.45],
      k:['Permeability','การซึมผ่าน','m/s',1e-8,1e-12,1e-3],
      alpha:['Biot α','ไบโอต α','',.9,.1,1],storage:['Storage','การกักเก็บ','1/Pa',2e-8,1e-11,1e-4],
      load:['Surcharge','น้ำหนักบรรทุก','kPa',50,1,500],days,steps}
  },
  wall: {
    title:['Excavation with retaining wall','งานขุดลึกและกำแพงกันดิน'],
    method:'Beam · Winkler',
    scope:['Synthetic 1 m wall strip on springs. Prescribed lateral line load on the full wall. Half cut and load, then final cut with one support. Head movement positive right. Soil pressures are prescribed.',
      'แถบกำแพงจำลองกว้าง 1 ม. บนสปริง กำหนดแรงกระจายตลอดความลึก ขุดและให้แรงครึ่งหนึ่งก่อนขุดเต็มระยะและเพิ่มจุดยึด วัดการเคลื่อนตัวที่หัวกำแพง บวกไปทางขวา'],
    fields:{length:['Wall depth','ความลึกผนัง','m',12,3,50],thickness:['Thickness','ความหนา','m',.5,.1,2],
      segments:['Elements','จำนวนเอลิเมนต์','',24,4,80,true],E,soil,cut:['Final cut','ความลึกขุด','m',6,.5,40],load:['Line load','แรงกระจาย','kN/m',35,1,400],
      support:['Anchor depth','ระดับสมอ','m',2,.5,25],spring:['Stiffness','สติฟเนส','MN/m',20,.1,1000]}
  },
  drains:{
    title:['Embankment with PVD and vacuum','คันดินพร้อมแผ่นระบายน้ำและสุญญากาศ'],
    method:'1D · PVD',
    scope:['Synthetic soft-soil column. Vertical consolidation and equivalent radial drainage. Half load and vacuum for ten days, then full values for the specified hold. Settlement at surface, excess pressure at base.',
      'ชั้นดินอ่อนสังเคราะห์หนึ่งมิติ ระบายน้ำแนวดิ่งและรัศมีเทียบเท่า ลงน้ำหนักและสุญญากาศครึ่งหนึ่งสิบวัน จากนั้นเพิ่มเต็มค่าตามเวลาที่กำหนด วัดการทรุดที่ผิวและแรงดันน้ำส่วนเกินที่ฐาน'],
    fields:{length,segments,stress:['Initial σ′','ความเค้นต้น','kPa',50,5,500],ocr:['OCR','OCR','',1.2,1,10],
      lambda:['Compression λ*','การอัดตัว λ*','',.15,.02,.4],kappa:['Swelling κ*','การบวม κ*','',.025,.001,.1],
      kv:['Vertical k','k แนวดิ่ง','m/s',1e-9,1e-12,1e-5],kh:['Horizontal k','k แนวราบ','m/s',2e-9,1e-12,1e-5],
      spacing:['Drain spacing','ระยะห่าง','m',1.2,.5,5],radius:['Drain radius','รัศมี','mm',35,10,100],
      load:['Fill pressure','แรงดันดินถม','kPa',50,1,500],vacuum:['Vacuum','สุญญากาศ','kPa',60,0,90],
      days:['Hold','ระยะคงแรง','d',100,1,730,true],steps}
  },
  bank:{
    title:['S6006 rapid drawdown','การลดระดับน้ำรวดเร็ว S6006'],
    method:'3D · Tet10 / Tet4',
    scope:['S6006 trial section, 354 elements. Coupled unsaturated elastic soil. Fixed inland head at initial level, linear river drop, then hold. Peak nodal movement from the initial state and pressure at the probe. Datum unresolved. No safe rate inferred.',
      'หน้าตัดทดลอง S6006 จำนวน 354 เอลิเมนต์ ดินยืดหยุ่นไม่อิ่มน้ำ วิเคราะห์แบบควบคู่ คงระดับน้ำฝั่งบก ลดระดับแม่น้ำเชิงเส้นแล้วคงที่ วัดระยะเคลื่อนสูงสุดเทียบสภาวะต้นและแรงดันน้ำที่จุดสังเกต ยังไม่ยืนยันหมุดระดับ ห้ามใช้กำหนดอัตราปลอดภัย'],
    fields:{start:['Initial level','ระดับเริ่มต้น','m',99.1,92,100],end:['Final level','ระดับสุดท้าย','m',87.4,83,99],
      days:['Drawdown','ระยะลดน้ำ','d',1,1,60,true],hold:['Post hold','คงระดับ','d',0,0,30,true],
      scale:['Permeability','การซึมผ่าน','×',1,.01,100],substeps:['Min. steps','จำนวนขั้นขั้นต่ำ','',4,4,16,true]}
  },
  pile:{
    title:['Pile foundation and soil interaction','ฐานรากเสาเข็มและปฏิสัมพันธ์กับดิน'],
    method:'Axial bar · Winkler',
    scope:['Synthetic circular elastic pile on axial shaft springs with a tip spring. Two compression stages at half and full load. Settlement at head, positive down. No capacity assessment.',
      'เสาเข็มกลมยืดหยุ่นสังเคราะห์ มีสปริงตามแนวแกนที่ผิวและปลายเข็ม ทดสอบแรงกดครึ่งหนึ่งและเต็มค่า วัดการทรุดที่หัวเข็ม บวกลง ไม่ประเมินกำลังรับน้ำหนัก'],
    fields:{length:['Pile depth','ความลึกเข็ม','m',20,2,80],diameter:['Diameter','เส้นผ่านศูนย์กลาง','m',.6,.1,3],segments,E,soil,
      tip:['Tip spring','สปริงปลาย','MN/m',100,1,2000],load:['Head load','แรงหัวเข็ม','kN',500,1,10000]}
  }
};

export function validateDemo(id, values) {
  if (typeof id!=='string' || !Object.hasOwn(demos,id) || !values || typeof values!=='object' || Array.isArray(values)) throw Error('Invalid project');
  const {fields}=demos[id];
  if (Object.keys(values).length !== Object.keys(fields).length) throw Error('Unexpected parameters');
  for (const [key,[,,unit,,min,max,integer]] of Object.entries(fields)) {
    const value = values[key];
    if (!Number.isFinite(value) || value<min || value>max || (integer && !Number.isInteger(value))) {
      throw Error(key+' ∈ [' + min + ', ' + max + '] '+unit);
    }
  }
  if (id==='bank' && values.start<=values.end) throw Error('Initial level > final level');
  if (id==='wall' && !(values.support<=values.cut && values.cut<values.length)) throw Error('Anchor depth ≤ cut < wall depth');
  if (id==='drains' && values.kappa>=values.lambda) throw Error('κ* < λ*');
}

export function generalModel(id, v) {
  validateDemo(id,v);
  const {length,segments}=v;
  const load=v.load*1000;
  if (id==='clay') return {
    units:'SI', analysis:'consolidation', mode:'plane_strain',
    geometry:{size:[v.width,length],cells:[4,segments]},
    materials:[{E:v.modulus*1e6,nu:v.nu,k:v.k,storage:v.storage,alpha:v.alpha}],
    constraints:[{face:'bottom',axis:'y'},{face:'left',axis:'x'},{face:'right',axis:'x'},{face:'top',axis:'p'}],
    loads:[{face:'top',traction:[0,-load]}],
    observations:[[v.width/2,length],[v.width/2,0]],
    stages:[{duration:v.days*86400,steps:v.steps}]
  };
  if (id==='drains') return {
    units:'SI',analysis:'soft_column',length,segments,stress:v.stress*1000,ocr:v.ocr,lambda:v.lambda,kappa:v.kappa,
    kv:v.kv,kh:v.kh,spacing:v.spacing,radius:v.radius/1000,stages:[
      {load:load/2,vacuum:v.vacuum*500,seconds:864000,steps:10},
      {load,vacuum:v.vacuum*1000,seconds:v.days*86400,steps:v.steps}]
  };
  const member={units:'SI',analysis:'member',length,segments,E:v.E*1e9,soil:v.soil*1e6};
  if (id==='pile') return {...member,kind:'pile',A:Math.PI*v.diameter**2/4,tip:v.tip*1e6,
    stages:[{force:load/2},{force:load}]};
  if (id==='wall') return {...member,kind:'plate',A:v.thickness,I:v.thickness**3/12,tip:1e8,
    stages:[{force:0,load:load/2,excavation:v.cut/2},
      {force:0,load,excavation:v.cut,supports:[{depth:v.support,stiffness:v.spring*1e6,kind:'anchor'}]}]};
  throw Error('Unsupported solver');
}
