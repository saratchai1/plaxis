// Each string is selected locally. Server and file content never become translated HTML.
const strings = {
  title: ['Layered consolidation', 'การอัดตัวคายน้ำของดินหลายชั้น'],
  back: ['← Workbench', '← หน้าการคำนวณ'],
  synthetic: ['Synthetic inputs', 'ตัวอย่างสังเคราะห์'],
  imported: ['Imported · unverified', 'นำเข้า · ยังไม่ยืนยัน'],
  edited: ['Trial inputs', 'พารามิเตอร์ทดลอง'],
  open: ['Open JSON', 'เปิด JSON'], save: ['Save inputs', 'บันทึกข้อมูล'],
  resultJSON: ['Results JSON', 'ผล JSON'], print: ['Print / PDF', 'พิมพ์ / PDF'],
  run: ['Run study', 'คำนวณ'], running: ['Solving…', 'กำลังคำนวณ…'],
  ready: ['Ready to calculate', 'พร้อมคำนวณ'],
  busy: ['Solving three FEM models', 'กำลังคำนวณ FEM สามแบบจำลอง'],
  solved: ['Calculation complete', 'คำนวณสำเร็จ'],
  invalid: ['Check numeric inputs and units.', 'ตรวจสอบตัวเลขและหน่วย'],
  rejected: ['Calculation rejected', 'ไม่สามารถคำนวณได้'],
  schema: ['Choose a valid SI site model in JSON format.', 'โปรดเลือกแบบจำลอง site ในหน่วย SI แบบ JSON'],
  overflow: ['Reduce mesh or steps to fit both refinements.', 'ลดจำนวนช่องหรือช่วงเวลาเพื่อคำนวณแบบละเอียดได้ทั้งสองกรณี'],
  badResult: ['Incomplete or invalid solution.', 'ผลลัพธ์ไม่ครบหรือไม่ถูกต้อง'],
  geometry: ['Model geometry', 'ขนาดแบบจำลอง'],
  plane_strain: ['2D · Plane strain', '2 มิติ · ระนาบความเครียด'],
  '3d': ['3D · Solid', '3 มิติ · ปริมาตร'],
  width: ['Width (m)', 'กว้าง (ม.)'], depth: ['Depth z (m)', 'ลึก z (ม.)'],
  nx: ['Cells x', 'ช่อง x'], nz: ['Cells z', 'ช่อง z'],
  soil: ['Soil layers', 'ชั้นดิน'], addLayer: ['Add layer', 'เพิ่มชั้น'],
  soilNote: ['Start at the base and add layers above it.', 'เรียงจากฐานขึ้นสู่ผิวดิน เพิ่มชั้นใหม่ที่ด้านบน'],
  layer: ['Layer', 'ชั้น'], base: ['base', 'ฐาน'], surface: ['surface', 'ผิวดิน'],
  thickness: ['Height (m)', 'หนา (ม.)'], cells: ['Cells y', 'ช่อง y'],
  E: ['E (MPa)', 'E (MPa)'], nu: ['Poisson ν', 'ปัวซอง ν'], alpha: ['Biot α', 'บิโอต์ α'],
  k: ['k (m/s)', 'k (ม./วินาที)'], storage: ['Storage (1/Pa)', 'การกักเก็บ (1/Pa)'],
  loading: ['Loading stages', 'ขั้นตอนการลงน้ำหนัก'],
  stageNote: ['Set the total surcharge at the start of each stage.', 'ระบุน้ำหนักบรรทุกรวมเมื่อเริ่มแต่ละขั้น'],
  addStage: ['Add stage', 'เพิ่มขั้น'], stage: ['Stage', 'ขั้นที่'], remove: ['Remove', 'ลบ'],
  duration: ['Days', 'วัน'], steps: ['Steps', 'ช่วงเวลา'], surcharge: ['q (kPa)', 'q (kPa)'],
  section: ['Soil cross-section', 'หน้าตัดชั้นดิน'], mesh: ['Show mesh', 'แสดงตาข่าย'],
  scale: ['Vertical section · x–y', 'หน้าตัดแนวดิ่ง · x–y'],
  drained: ['Drained', 'ระบายน้ำ'],
  nodes: ['nodes', 'จุดต่อ'], elements: ['elements', 'องค์ประกอบ'],
  day: ['Day', 'วันที่'], days: ['days', 'วัน'], stagePreview: ['Load preview', 'ตัวอย่างน้ำหนัก'],
  scope: ['Model assumptions', 'สมมติฐานของแบบจำลอง'],
  scopeNote: [
    'Saturated, linear elastic soil with zero initial displacement and excess pressure. Sides resist normal movement, the base is fixed vertically and only the top drains. Settlement is positive down. Plane strain uses a 1 m strip.',
    'ดินอิ่มน้ำแบบยืดหยุ่นเชิงเส้น เริ่มต้นที่การเคลื่อนตัวและแรงดันน้ำส่วนเกินเป็นศูนย์ ยึดด้านข้างในแนวตั้งฉาก ฐานยึดแนวดิ่ง ระบายน้ำเฉพาะด้านบน การทรุดตัวเป็นบวกเมื่อเคลื่อนลง ระนาบความเครียดใช้ความหนา 1 ม.'
  ],
  studyNote: [
    'The study solves one base mesh, then doubles vertical cells and time steps in separate runs. Compare final values and check balances before interpreting the history.',
    'คำนวณแบบตั้งต้น จากนั้นเพิ่มจำนวนช่องแนวดิ่งและจำนวนช่วงเวลาเป็นสองเท่าแยกกัน ตรวจผลสุดท้ายและค่าความไม่สมดุลก่อนแปลผลตามเวลา'
  ],
  results: ['Solved history', 'ผลคำนวณตามเวลา'],
  settlement: ['Surface settlement', 'การทรุดตัวที่ผิวดิน'],
  pressure: ['Base excess pressure', 'แรงดันน้ำส่วนเกินที่ฐาน'],
  checks: ['End-of-study checks', 'ตรวจผลเมื่อจบการคำนวณ'],
  case: ['Model', 'แบบจำลอง'], original: ['Original', 'ตั้งต้น'],
  refined: ['2× vertical cells', 'ช่องแนวดิ่ง 2 เท่า'], timed: ['2× time steps', 'ช่วงเวลา 2 เท่า'],
  force: ['Max force imbalance', 'ความไม่สมดุลแรงสูงสุด'], water: ['Max water imbalance', 'ความไม่สมดุลน้ำสูงสุด'],
  residual: ['Max relative residual', 'ค่าส่วนเหลือสัมพัทธ์สูงสุด'],
  warning: ['Review required', 'โปรดตรวจสอบ'],
  strainWarning: ['Vertical strain above 5%. Review the small-strain assumption.', 'ความเครียดแนวดิ่งเกิน 5% โปรดตรวจสมมติฐานความเครียดน้อย'],
  pressureWarning: ['Negative excess pressure while loading. Check mesh and time steps.', 'แรงดันน้ำส่วนเกินติดลบขณะเพิ่มน้ำหนัก โปรดตรวจตาข่ายและช่วงเวลา'],
  outflow: ['Net outflow', 'ปริมาตรน้ำไหลออกสุทธิ'],
  disclaimer: [
    'Research preview · Trial calculations require independent engineering review. No design approval.',
    'รุ่นทดลองเพื่อการวิจัย · ผลคำนวณต้องผ่านการตรวจสอบอิสระทางวิศวกรรม ยังไม่มีการอนุมัติแบบ'
  ]
};

export function text(key) {
  return strings[key][document.documentElement.lang === 'th' ? 1 : 0];
}

const shapes = {
  open: 'M3 18V5h7l2 3h9v3M3 18l3-7h16l-3 8H3z',
  save: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  box: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
  layers: 'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  load: 'M4 3v10m-2-2 2 2 2-2M12 3v10m-2-2 2 2 2-2M20 3v10m-2-2 2 2 2-2M2 18h20M4 21h16',
  cut: 'M3 4h18v16H3zM3 10h18M3 15h18M9 4v16',
  plus: 'M5 12h14M12 5v14',
  info: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20M12 11v6M12 7v.5',
  chart: 'M3 3v17h18M6 15l5-6 4 3 6-8',
  remove: 'M5 7h14M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7',
  run: 'M6 4l13 8-13 8z',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1'
};
export function icon(key,size=17) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[key]}"/></svg>`;
}

Object.assign(strings,{
  historyPeak:['Largest differences at matching times','ผลต่างสูงสุดที่เวลาเดียวกัน'],
  deltaNote:['Percentages show changes from the original final value, normalized by its magnitude.', 'ร้อยละแสดงการเปลี่ยนแปลงจากผลตั้งต้นวันสุดท้าย หารด้วยค่าสัมบูรณ์ของผลนั้น'],
  reference:['End-state comparison','ผลเมื่อสิ้นสุดการคำนวณ'],
  refinementNote:['Check the time-step and mesh changes separately. Small balance errors alone cannot establish convergence under refinement.',
    'ตรวจผลต่างจากการลดช่วงเวลาและเพิ่มความละเอียดตาข่ายแยกกัน ค่าความไม่สมดุลต่ำเพียงอย่างเดียวไม่ยืนยันการลู่เข้าเมื่อปรับความละเอียด'],
  historyNote:['Select a computed time step below. Connecting lines are visual guides.','เลือกขั้นเวลาที่คำนวณแล้วด้านล่าง เส้นเชื่อมใช้เพื่อการแสดงผลเท่านั้น'],
  jump:['View results ↓','ดูผลลัพธ์ ↓'],
  unitWidth:['per 1 m strip','ต่อความหนา 1 ม.'],
  totalDays:['Total','รวม'],
  solveHere:['Calculate study','เริ่มคำนวณ']
});
