/**
 * S6006 evidence, manually checked against original PDF images on 2026-11-28.
 * Source facts remain separate from derived calculations and solver assumptions.
 * Null means not stated; parenthesized source values retain estimated status.
 * Page numbers are PDF pages (1-based), not drawing sheet numbers.
 */
export const DOCUMENTS = [
  {
    "id": "calculations",
    "title": "S6006.pdf · รายการคำนวณ บ้านแดนเมือง",
    "url": "https://drive.google.com/file/d/1rPYcaPaZLdxwgJ9XuI808WJnzTBlBTnh/view",
    "pages": 18,
    "sha256": "5fe3eaf702d24d090fc51a502d19378b2c60584dde1e0e13669590340a1462f3",
    "reviewedPages": [
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
      9,
      10,
      11,
      12,
      13,
      14,
      15,
      16,
      17,
      18
    ],
    "reviewMethod": "อ่านข้อความและตรวจภาพครบทั้ง 18 หน้า; ภาพหน้าตัดและตารางสำคัญขยายตรวจเพิ่มเติม"
  },
  {
    "id": "drawings",
    "title": "_S6006.pdf · แบบก่อสร้าง",
    "url": "https://drive.google.com/file/d/1_4xSWK7Z0dGNkIuleaWB-cOOiFb7Hngc/view",
    "pages": 46,
    "sha256": "e2a2c992ffd965c9d15ac5cd553191202c5b2fc855b14f6ab33577e9271b3c8e",
    "reviewedPages": [
      5,
      36
    ],
    "reviewMethod": "ตรวจภาพ ST-01 และ SD-02 สำหรับทะเบียนนี้; ไม่อ้างว่าถอดรูปตัดและชั้นดินครบโครงการ"
  }
];

export const EVIDENCE = [
  {
    "id": "drawing-section",
    "topic": "รูปตัด",
    "title": "รูปตัดลาดเรียงหิน SD-02",
    "documentId": "drawings",
    "pages": [
      36
    ],
    "summary": "โครงสร้างเป็นลาดเรียงหินบนทรายถมอัดแน่นและแผ่นใยสังเคราะห์ มีตีนหินทิ้งและทางเดินบนสัน รูปตัดทั่วไปกำหนดสัน +101.00 และสันตีนหิน +88.00 เมตรในระดับสมมติของแบบ",
    "values": [
      {
        "label": "ระดับสันทั่วไป",
        "value": 101,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ระดับสันตีนหิน",
        "value": 88,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ความลาด H:V",
        "value": "2.5:1",
        "unit": "",
        "status": "documented"
      },
      {
        "label": "ระยะแนวราบหน้าลาด",
        "value": 32.5,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "หินเรียงหนาตามแนวตั้งฉากลาด",
        "value": 0.5,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ขนาดหินเรียงโดยประมาณ",
        "value": "0.20–0.50",
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ทรายถมหนาไม่น้อยกว่า",
        "value": 1,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ความกว้างทางเดิน",
        "value": 2.95,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ความกว้างสันตีนหิน",
        "value": 1.5,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ความลาดข้างตีน H:V",
        "value": "1.5:1",
        "unit": "",
        "status": "documented"
      },
      {
        "label": "ระยะ H ตีนหินขั้นต่ำ",
        "value": 2,
        "unit": "m",
        "status": "documented"
      }
    ],
    "caveats": [
      "ความหนาทราย 1.00 m เป็นค่าขั้นต่ำ ไม่ใช่ปริมาณทรายทั้งหมดโดยไม่คำนึงถึงระดับดินเดิม",
      "หมายเหตุให้ดูระยะ H และรูปตัดรายสถานีจาก ST-06 ถึง ST-30; ตีนหินฐานราบและ H เท่ากันทุกสถานีเป็นเพียงสมมติฐาน",
      "ความกว้างโดเมน 3D หลังสัน 14 m และความยาวจำลอง 20 m เป็นสมมติฐาน ไม่ใช่ทางเดิน 2.95 m หรือความยาวโครงการ"
    ],
    "imageUrl": "./evidence/drawing-p36.jpg",
    "imageCaption": "ภาพจาก PDF หน้า 36 · S6006-SD-02 · แผ่น 35/45",
    "sheet": "S6006-SD-02"
  },
  {
    "id": "drawing-water",
    "topic": "น้ำและระดับ",
    "title": "ระดับน้ำในแบบสำรวจ ST-01 / SD-02",
    "documentId": "drawings",
    "pages": [
      5,
      36
    ],
    "summary": "แบบแสดงระดับน้ำสูงสุดเฉลี่ย น้ำขณะสำรวจ และน้ำต่ำสุดเฉลี่ยในคอลัมน์ระดับสมมติ ตัวเลขน้ำสำรวจลงวันที่ 1 พฤศจิกายน 2560",
    "values": [
      {
        "label": "น้ำสูงสุดเฉลี่ย",
        "value": 99.1,
        "unit": "m ระดับสมมติ",
        "status": "documented"
      },
      {
        "label": "น้ำขณะสำรวจ",
        "value": 97.3,
        "unit": "m ระดับสมมติ",
        "status": "documented"
      },
      {
        "label": "น้ำต่ำสุดเฉลี่ย",
        "value": 87.4,
        "unit": "m ระดับสมมติ",
        "status": "documented"
      },
      {
        "label": "วันที่สำรวจน้ำ",
        "value": "1 พฤศจิกายน 2560",
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "ค่าทั้งสามเป็นระดับน้ำแม่น้ำในเอกสาร ไม่ใช่ระดับ piezometer ภายในตลิ่ง",
      "การกำหนด groundwater เท่ากับแม่น้ำ หรือค้างระดับเดิมหลังลดน้ำ เป็นสมมติฐานวิเคราะห์เพิ่มเติม",
      "หน้าตัดสำรวจที่แทรกในรายการคำนวณหน้า 16 มีตัวเลขระดับน้ำอีกชุด ต้องให้ผู้ออกแบบยืนยันความเชื่อมโยง"
    ],
    "imageUrl": "./evidence/drawing-p5.jpg",
    "imageCaption": "ภาพจาก PDF หน้า 5 · S6006-ST-01 · ตารางระดับด้านขวา",
    "sheet": "S6006-ST-01 / SD-02"
  },
  {
    "id": "drawing-datum",
    "topic": "น้ำและระดับ",
    "title": "ค่าระดับและค่าระดับสมมติแยกกัน",
    "documentId": "drawings",
    "pages": [
      5
    ],
    "summary": "ST-01 มีคอลัมน์ค่าระดับและค่าระดับสมมติแยกชัดเจน BM1 และ BM2 ให้ผลต่าง 64.050 m แต่ระดับน้ำที่พิมพ์มีความละเอียดและผลต่างอีกแบบ จึงยังไม่สร้างสูตรแปลงอัตโนมัติ",
    "values": [
      {
        "label": "BM1 ค่าระดับ",
        "value": 164.06,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "BM1 ระดับสมมติ",
        "value": 100.01,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "BM2 ค่าระดับ",
        "value": 164.05,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "BM2 ระดับสมมติ",
        "value": 100,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "น้ำสูง ค่าระดับ",
        "value": 163.2,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "น้ำสูง ระดับสมมติ",
        "value": 99.1,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "น้ำสำรวจ ค่าระดับ",
        "value": 161.3,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "น้ำสำรวจ ระดับสมมติ",
        "value": 97.3,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "น้ำต่ำ ค่าระดับ",
        "value": 151.5,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "น้ำต่ำ ระดับสมมติ",
        "value": 87.4,
        "unit": "m",
        "status": "documented"
      }
    ],
    "caveats": [
      "ไม่เรียกระดับ +101.00 m ว่า รทก. โดยไม่มีเอกสารอ้างอิง datum",
      "ระดับปากหลุมเจาะต้องเชื่อมเข้ากับ datum นี้ก่อนแปลง W.L. เป็น elevation"
    ],
    "imageUrl": "./evidence/drawing-p5.jpg",
    "imageCaption": "ภาพจาก PDF หน้า 5 · ตารางระดับสำรวจและหมุดอ้างอิง",
    "sheet": "S6006-ST-01"
  },
  {
    "id": "drawing-extent",
    "topic": "รูปตัด",
    "title": "ขอบเขตแนวสันในแบบ",
    "documentId": "drawings",
    "pages": [
      5
    ],
    "summary": "แปลน ST-01 ระบุเริ่มโครงการ กม.0+000 สิ้นสุด กม.1+195 และข้อความความยาววัดตามแนวสันเขื่อน 1,195 m",
    "values": [
      {
        "label": "ความยาววัดตามแนวสัน",
        "value": 1195,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "เริ่ม",
        "value": "0+000",
        "unit": "STA",
        "status": "documented"
      },
      {
        "label": "สิ้นสุด",
        "value": "1+195",
        "unit": "STA",
        "status": "documented"
      }
    ],
    "caveats": [
      "ช่วงจำลอง 20 m ใน Riverbank 3D เป็นตัวแทนเฉพาะส่วน ไม่ได้แทนทุกสถานีตลอด 1,195 m",
      "ปริมาณและความยาวใน BOQ หรือ spreadsheet ต้องเทียบขอบเขตและฉบับเอกสารก่อนนำมารวมกัน"
    ],
    "imageUrl": "./evidence/drawing-p5.jpg",
    "imageCaption": "ภาพจาก PDF หน้า 5 · แนวโครงการ 0+000 ถึง 1+195",
    "sheet": "S6006-ST-01"
  },
  {
    "id": "calc-standards",
    "topic": "มาตรฐานและโหลด",
    "title": "มาตรฐานที่รายการคำนวณเดิมระบุ",
    "documentId": "calculations",
    "pages": [
      1,
      2
    ],
    "summary": "เอกสารเดิมระบุ ACI 318-02/318R-02, PCI Design Handbook ฉบับที่ 5 ปี 1999 และ Manual of Steel Construction ASD ฉบับที่ 9; งานคอนกรีตระบุวิธี Ultimate Strength Design",
    "values": [
      {
        "label": "ACI ที่ระบุ",
        "value": "318-02 / 318R-02",
        "unit": "",
        "status": "documented"
      },
      {
        "label": "PCI",
        "value": "5th Edition, 1999",
        "unit": "",
        "status": "documented"
      },
      {
        "label": "Steel manual",
        "value": "ASD, 9th Edition",
        "unit": "",
        "status": "documented"
      },
      {
        "label": "φ กำลังดัด",
        "value": 0.9,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "φ กำลังเฉือน",
        "value": 0.85,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "φ แรงอัดปลอกเกลียว",
        "value": 0.75,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "φ แรงอัดปลอกเดี่ยว",
        "value": 0.7,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "φ bearing บนคอนกรีต",
        "value": 0.7,
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "เป็นการบันทึกฐานมาตรฐานที่เอกสารเดิมใช้ ไม่ใช่การยืนยันว่าตรงกับมาตรฐานปัจจุบันหรือขอบเขตงานแก้แบบ",
      "ไฟล์ 18 หน้านี้ไม่มีรายการแรงภายใน Mu/Vu และการตรวจเหล็กเสริม BF1 ที่นำมาคำนวณยืนยันได้"
    ],
    "imageUrl": "./evidence/calc-p2.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 2 · ตัวคูณลดกำลังและเกณฑ์เสถียรภาพ"
  },
  {
    "id": "calc-loads",
    "topic": "มาตรฐานและโหลด",
    "title": "น้ำหนักวัสดุและ surcharge ที่รายงานระบุ",
    "documentId": "calculations",
    "pages": [
      1
    ],
    "summary": "รายการคำนวณกำหนด surcharge 1.0 ตัน/ม² สำหรับน้ำหนักรถบรรทุกส่วนเพิ่มบนโครงสร้างที่คาดว่าจะสร้างถนนในอนาคต พร้อมน้ำหนักวัสดุในหน่วยตัน/ม³",
    "values": [
      {
        "label": "surcharge",
        "value": 1,
        "unit": "ตัน/ม² ตามต้นฉบับ",
        "status": "documented"
      },
      {
        "label": "คอนกรีตเสริมเหล็ก",
        "value": 2.4,
        "unit": "ตัน/ม³ ตามต้นฉบับ",
        "status": "documented"
      },
      {
        "label": "หินเรียง/หินทิ้ง",
        "value": 2.2,
        "unit": "ตัน/ม³ ตามต้นฉบับ",
        "status": "documented"
      },
      {
        "label": "ทรายถม",
        "value": 2,
        "unit": "ตัน/ม³ ตามต้นฉบับ",
        "status": "documented"
      },
      {
        "label": "ดินถม",
        "value": 1.8,
        "unit": "ตัน/ม³ ตามต้นฉบับ",
        "status": "documented"
      }
    ],
    "caveats": [
      "การแปลงหน่วยแรงตันเป็น kN ต้องประกาศ g ที่ใช้; ห้ามถือว่า 1 ตันแรง/ม² เท่ากับ 10 kPa แบบ exact",
      "หน้า 16 ระบุ γ ของทราย 20 และหิน 22 kN/m³ โดยตรง: อาจเป็นการใช้ค่าปัดหรือฐานออกแบบอีกชุด ต้องยืนยัน ไม่แก้ตัวเลขอัตโนมัติ",
      "รายงานหน้านี้ไม่ได้กำหนดความกว้าง ความยาว และตำแหน่ง patch load สำหรับแบบจำลอง 3D"
    ],
    "imageUrl": "./evidence/calc-p1.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 1 · ตารางน้ำหนักและบรรทุกจร"
  },
  {
    "id": "calc-criteria",
    "topic": "เสถียรภาพ",
    "title": "เกณฑ์ FS ที่เอกสารโครงการใช้",
    "documentId": "calculations",
    "pages": [
      2
    ],
    "summary": "เอกสารกำหนดการวิเคราะห์การพังทลายแบบโค้งวงกลม และแยกเกณฑ์ FS สำหรับตลิ่งเดิม รูปแบบเขื่อน และกรณีลดน้ำเร็ว",
    "values": [
      {
        "label": "ตลิ่งเดิม FS ขั้นต่ำ",
        "value": 1.3,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "รูปแบบเขื่อน FS ขั้นต่ำ",
        "value": 1.5,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "ลดน้ำเร็ว FS ขั้นต่ำ",
        "value": 1.3,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "รูปแบบ failure ที่ระบุ",
        "value": "Circular failure",
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "เกณฑ์นี้เป็นฐานในเอกสารเดิม ไม่ใช่การยอมรับผลทุกชนิดของ solver ใหม่",
      "ห้ามใช้ local Mohr–Coulomb utilization หรือ displacement จาก elastic FEM มาเทียบกับเกณฑ์ FS นี้โดยตรง"
    ],
    "imageUrl": "./evidence/calc-p2.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 2 · ตารางอัตราส่วนปลอดภัย"
  },
  {
    "id": "calc-material-strengths",
    "topic": "มาตรฐานและโหลด",
    "title": "กำลังคอนกรีตและเหล็กตามเอกสาร",
    "documentId": "calculations",
    "pages": [
      3
    ],
    "summary": "เอกสารระบุกำลังคอนกรีตทรงกระบอกอายุ 28 วัน และกำลังครากเหล็กหลายชนิด เป็นฐานข้อมูลวัสดุ ไม่ใช่ผลตรวจหน้าตัดสำเร็จ",
    "values": [
      {
        "label": "คอนกรีตเสาเข็ม f′c",
        "value": 240,
        "unit": "KSC",
        "status": "documented"
      },
      {
        "label": "คอนกรีตทั่วไป f′c",
        "value": 210,
        "unit": "KSC",
        "status": "documented"
      },
      {
        "label": "คอนกรีตอัดแรง f′c",
        "value": 350,
        "unit": "KSC",
        "status": "documented"
      },
      {
        "label": "SD-40 fy",
        "value": 4000,
        "unit": "kg/cm² ตามต้นฉบับ",
        "status": "documented"
      },
      {
        "label": "SR-24 fy",
        "value": 2400,
        "unit": "kg/cm² ตามต้นฉบับ",
        "status": "documented"
      },
      {
        "label": "ลวดแรงดึงสูง fy ที่พิมพ์",
        "value": 5500,
        "unit": "kg/cm² ตามต้นฉบับ",
        "status": "documented"
      }
    ],
    "caveats": [
      "ต้องทราบหน้าตัด เหล็ก ระยะหุ้ม ช่วงพาด และแรงออกแบบก่อนตรวจ flexure/shear",
      "ไม่เติมรายการคำนวณ BF1 จากตัวอย่างอื่นแล้วเรียกว่าเป็นการคำนวณต้นฉบับ S6006"
    ],
    "imageUrl": "./evidence/calc-p3.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 3 · ข้อกำหนดวัสดุ"
  },
  {
    "id": "hydraulic-formulas",
    "topic": "ชลศาสตร์",
    "title": "สมการกระแสน้ำและคลื่นในเอกสาร",
    "documentId": "calculations",
    "pages": [
      2,
      3
    ],
    "summary": "รายงานแสดงสมการชั้นป้องกันจากกระแสน้ำ ΔmD = 0.035(φ/ψ)(KTKh/Ks)(ucr²/2g) และสมการคลื่น Hs/(ΔmD) = φ cosα/√ζz แต่ไม่พบชุดค่าทดแทนและผล D ของ S6006 ในไฟล์ 18 หน้านี้",
    "values": [
      {
        "label": "D จากการแทนค่ากระแสน้ำ",
        "value": null,
        "unit": "m",
        "status": "unknown"
      },
      {
        "label": "ความเร็ว ucr ที่ใช้จริง",
        "value": null,
        "unit": "m/s",
        "status": "unknown"
      },
      {
        "label": "Hs ที่ใช้จริง",
        "value": null,
        "unit": "m",
        "status": "unknown"
      },
      {
        "label": "KT สำหรับแม่น้ำตามคำอธิบาย",
        "value": 1,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "KT การไหลสม่ำเสมอ/ปั่นป่วนต่ำ",
        "value": 0.67,
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "ความหนาเรียงหิน 0.50 m เป็นค่าจากแบบ ยังไม่ใช่ผลยืนยันชลศาสตร์จากสมการนี้",
      "ต้องยืนยัน ucr, ψ, KT, Kh, Ks, Δm, สภาพลาด และคลื่น/คาบคลื่นก่อนคำนวณ",
      "คำอธิบาย Tz ในต้นฉบับใช้คำว่า ความยาวคลื่น แต่หน่วยเป็นวินาที ต้องยืนยันความหมายก่อนนำมาใช้"
    ],
    "imageUrl": "./evidence/calc-p2.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 2 · สมการกระแสน้ำ; สมการคลื่นต่อหน้า 3"
  },
  {
    "id": "calc-boreholes",
    "topic": "ดินและการสำรวจ",
    "title": "หลุมเจาะ BH-1 ถึง BH-8",
    "documentId": "calculations",
    "pages": [
      4,
      5,
      6,
      7,
      8,
      9,
      10,
      11
    ],
    "summary": "มี boring logs 8 หลุม: BH-1 ถึง BH-6 บนบก และ BH-7/BH-8 ในแม่น้ำ หลุมบกมี W.L. บันทึกหลังเจาะ 24 ชั่วโมง ขณะที่ช่อง W.L. ของหลุมแม่น้ำว่าง",
    "values": [
      {
        "label": "จำนวนหลุมบก",
        "value": 6,
        "unit": "หลุม",
        "status": "documented"
      },
      {
        "label": "จำนวนหลุมแม่น้ำ",
        "value": 2,
        "unit": "หลุม",
        "status": "documented"
      },
      {
        "label": "BH1 W.L.",
        "value": -7,
        "unit": "m จากปากหลุมตาม log",
        "status": "documented"
      },
      {
        "label": "BH2 W.L.",
        "value": -6.4,
        "unit": "m จากปากหลุมตาม log",
        "status": "documented"
      },
      {
        "label": "BH3 W.L.",
        "value": -8,
        "unit": "m จากปากหลุมตาม log",
        "status": "documented"
      },
      {
        "label": "BH4 W.L.",
        "value": -7.3,
        "unit": "m จากปากหลุมตาม log",
        "status": "documented"
      },
      {
        "label": "BH5 W.L.",
        "value": -8,
        "unit": "m จากปากหลุมตาม log",
        "status": "documented"
      },
      {
        "label": "BH6 W.L.",
        "value": -6.9,
        "unit": "m จากปากหลุมตาม log",
        "status": "documented"
      },
      {
        "label": "BH7/BH8 W.L.",
        "value": null,
        "unit": "m",
        "status": "unknown"
      }
    ],
    "caveats": [
      "ความลึกใต้ปากหลุมไม่ใช่ elevation ใน datum ของแบบ",
      "การเชื่อมชั้นดิน 3D ต้องจับคู่พิกัด ระดับปากหลุม และสถานี; ไม่ใช่เรียงหลุมตามเลขแล้ว interpolate โดยอัตโนมัติ",
      "W.L. หลังเจาะ 24 ชั่วโมงไม่เท่ากับประวัติแรงดันน้ำในดินสำหรับ rapid drawdown"
    ],
    "imageUrl": "./evidence/calc-p4.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 4 · Boring log BH1 บนบก; ชุด BH1–BH8 อยู่หน้า 4–11"
  },
  {
    "id": "calc-labs",
    "topic": "ดินและการสำรวจ",
    "title": "ผลทดสอบดินและเครื่องหมายค่ากะประมาณ",
    "documentId": "calculations",
    "pages": [
      12,
      13,
      14,
      15
    ],
    "summary": "ตารางผลทดสอบรวม BH1–BH8 ลงวันที่ 12/2/2561 แยก water content, Atterberg limits, wet unit weight, soil classification, unconfined shear, pocket penetration และ SPT; หมายเหตุระบุว่าตัวเลขในวงเล็บเป็นค่ากะประมาณ",
    "values": [
      {
        "label": "วันที่ในตารางผล",
        "value": "12/2/2561",
        "unit": "",
        "status": "documented"
      },
      {
        "label": "สถานะตัวเลขในวงเล็บ",
        "value": "ค่ากะประมาณ",
        "unit": "",
        "status": "documented"
      },
      {
        "label": "หัวตารางกำลังเฉือน",
        "value": "UNDRAINED SHEAR STRENGTH, t/m²",
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "คอลัมน์ Qu/2, pocket 1/2Qp, UU Su และ SPT เป็นคนละรายการทดสอบ ห้ามรวมเป็นค่า c′",
      "ค่าทดสอบบางช่องว่าง ไม่ได้แปลว่าเป็นศูนย์",
      "SPT ที่เขียน 50/3 นิ้ว หรือ 85/11 นิ้ว ต้องเก็บจำนวนครั้งและระยะ penetration เดิม ไม่อ่านเป็น N60 โดยอัตโนมัติ"
    ],
    "imageUrl": "./evidence/calc-p12.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 12 · ตารางผลทดสอบ BH1/BH2"
  },
  {
    "id": "calc-lab-bh8",
    "topic": "ดินและการสำรวจ",
    "title": "BH8 ST-01: แยกค่าทดสอบจากพารามิเตอร์ออกแบบ",
    "documentId": "calculations",
    "pages": [
      15
    ],
    "summary": "BH8 (RIVER) ST-01 ที่ความลึก 0.00–0.50 m ระบุ CL, water content 40.4%, wet unit weight 1.81 t/m³ และ Qu/2 = 2.30 t/m² ในคอลัมน์ unconfined shear; ช่อง LL/PL/PI แถวนี้อยู่ในวงเล็บ",
    "values": [
      {
        "label": "ความลึกจาก",
        "value": 0,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "ความลึกถึง",
        "value": 0.5,
        "unit": "m",
        "status": "documented"
      },
      {
        "label": "Qu/2",
        "value": 2.3,
        "unit": "t/m²",
        "status": "documented"
      },
      {
        "label": "water content",
        "value": 40.4,
        "unit": "%",
        "status": "documented"
      },
      {
        "label": "wet unit weight",
        "value": 1.81,
        "unit": "t/m³",
        "status": "documented"
      },
      {
        "label": "LL",
        "value": 44,
        "unit": "%",
        "status": "estimated"
      },
      {
        "label": "PL",
        "value": 24,
        "unit": "%",
        "status": "estimated"
      },
      {
        "label": "PI",
        "value": 20,
        "unit": "%",
        "status": "estimated"
      },
      {
        "label": "classification",
        "value": "CL",
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "Qu/2 นี้อยู่ใต้หัวตาราง UNDRAINED SHEAR STRENGTH และไม่ใช่ effective cohesion c′ ที่ยืนยันแล้ว",
      "การแปลงหน่วยเพียงอย่างเดียวไม่ทำให้เป็นพารามิเตอร์ของทุกชั้นดินหรือทุกสถานี",
      "สถานะค่าประมาณของ LL/PL/PI ต้องเก็บไว้ แม้ตัวเลขนำไปตรวจ PI=LL−PL ได้"
    ],
    "imageUrl": "./evidence/calc-bh8-lab.jpg",
    "imageCaption": "ภาพขยายจากรายการคำนวณหน้า 15 · ตาราง BH8 แถว ST-01"
  },
  {
    "id": "calc-soils",
    "topic": "ดินและการสำรวจ",
    "title": "คุณสมบัติที่ตาราง Slope/W ระบุ",
    "documentId": "calculations",
    "pages": [
      16
    ],
    "summary": "ตารางหน้า 16 ระบุวัสดุ 5 กลุ่มและใช้เครื่องหมายขีดในบางช่อง โดยไม่ประกาศ drainage/stress basis หรือ E และ ν ของการวิเคราะห์ FEM",
    "values": [
      {
        "label": "CL Medium γ",
        "value": 20,
        "unit": "kN/m³",
        "status": "documented"
      },
      {
        "label": "CL Medium c",
        "value": 30,
        "unit": "kPa",
        "status": "documented"
      },
      {
        "label": "CL Medium φ",
        "value": null,
        "unit": "°",
        "status": "unknown"
      },
      {
        "label": "CL Very stiff γ",
        "value": 21,
        "unit": "kN/m³",
        "status": "documented"
      },
      {
        "label": "CL Very stiff c",
        "value": 90,
        "unit": "kPa",
        "status": "documented"
      },
      {
        "label": "CL Very stiff φ",
        "value": null,
        "unit": "°",
        "status": "unknown"
      },
      {
        "label": "CL Hard γ",
        "value": 22,
        "unit": "kN/m³",
        "status": "documented"
      },
      {
        "label": "CL Hard c",
        "value": 500,
        "unit": "kPa",
        "status": "documented"
      },
      {
        "label": "CL Hard φ",
        "value": null,
        "unit": "°",
        "status": "unknown"
      },
      {
        "label": "Sand Filled γ",
        "value": 20,
        "unit": "kN/m³",
        "status": "documented"
      },
      {
        "label": "Sand Filled c",
        "value": null,
        "unit": "kPa",
        "status": "unknown"
      },
      {
        "label": "Sand Filled φ",
        "value": 32,
        "unit": "°",
        "status": "documented"
      },
      {
        "label": "Rip-rap γ",
        "value": 22,
        "unit": "kN/m³",
        "status": "documented"
      },
      {
        "label": "Rip-rap c",
        "value": null,
        "unit": "kPa",
        "status": "unknown"
      },
      {
        "label": "Rip-rap φ",
        "value": 36,
        "unit": "°",
        "status": "documented"
      }
    ],
    "caveats": [
      "เครื่องหมายขีดถูกเก็บเป็นข้อมูลไม่ระบุ ไม่แทนด้วยศูนย์โดยอัตโนมัติ",
      "ยังไม่ยืนยันว่าค่า c ดินเหนียวคือ c′; ผล unconfined/undrained ในหน้าก่อนหน้าไม่ได้พิสูจน์การแปลงนี้",
      "E, ν, γdry/γsat แยกกัน, K0/OCR, permeability และการจัดชั้น 3D ต้องมีฐานอ้างอิงเพิ่มเติม"
    ],
    "imageUrl": "./evidence/calc-p16.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 16 · ตาราง Soil properties"
  },
  {
    "id": "calc-fs-existing",
    "topic": "เสถียรภาพ",
    "title": "FS ตลิ่งเดิมที่เอกสารรายงาน",
    "documentId": "calculations",
    "pages": [
      16
    ],
    "summary": "ต้นฉบับรายงานผล Slope/W ตลิ่งเดิม FS = 3.378 เทียบเกณฑ์ 1.3 และพิมพ์ O.K.",
    "values": [
      {
        "label": "FS รายงาน",
        "value": 3.378,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "เกณฑ์เอกสาร",
        "value": 1.3,
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "เป็นผลที่ต้นฉบับรายงาน ไม่ใช่ผลที่ Riverbank 3D คำนวณซ้ำ",
      "ยังไม่มี native model และรายละเอียดการค้นหาผิววิกฤตเพียงพอสำหรับ independent reproduction"
    ],
    "imageUrl": "./evidence/calc-p16.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 16 · ผลเสถียรภาพตลิ่งเดิม"
  },
  {
    "id": "calc-fs-revetment",
    "topic": "เสถียรภาพ",
    "title": "FS รูปแบบเขื่อนที่เอกสารรายงาน",
    "documentId": "calculations",
    "pages": [
      16,
      17
    ],
    "summary": "ต้นฉบับรายงานรูปแบบเขื่อนป้องกันตลิ่งแบบลาดคันหินมีทางเท้า FS = 2.588 เทียบเกณฑ์ 1.5; ตัวเลขอยู่หน้า 16 และภาพผลต่อหน้า 17",
    "values": [
      {
        "label": "FS รายงาน",
        "value": 2.588,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "เกณฑ์เอกสาร",
        "value": 1.5,
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "ภาพผลและตัวเลขยืนยันว่าเอกสารรายงานอะไร แต่ไม่เพียงพอให้สรุปว่ารันซ้ำตรงกัน",
      "ต้องยืนยัน geometry, stratigraphy, pore pressure, loads และวิธีคำนวณจาก model ต้นทาง"
    ],
    "imageUrl": "./evidence/calc-p17.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 17 · รูปด้านบน FS 2.588"
  },
  {
    "id": "calc-fs-drawdown",
    "topic": "เสถียรภาพ",
    "title": "FS ลดน้ำเร็วที่เอกสารรายงาน",
    "documentId": "calculations",
    "pages": [
      17
    ],
    "summary": "ต้นฉบับรายงาน Rapid Drawdown FS = 2.164 เทียบเกณฑ์ 1.3 และพิมพ์ O.K.",
    "values": [
      {
        "label": "FS รายงาน",
        "value": 2.164,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "เกณฑ์เอกสาร",
        "value": 1.3,
        "unit": "",
        "status": "documented"
      }
    ],
    "caveats": [
      "การถือ groundwater สูงขณะลดน้ำแม่น้ำในโปรแกรมใหม่เป็น prescribed-head case ไม่ใช่ transient seepage และยังไม่จำลองวิธี Slope/W นี้ซ้ำ",
      "ค่า FS สูงกว่าเกณฑ์ในต้นฉบับไม่ยืนยันความปลอดภัยของทุก STA ทุกเหตุการณ์ หรือสภาพปัจจุบัน"
    ],
    "imageUrl": "./evidence/calc-p17.jpg",
    "imageCaption": "ภาพจากรายการคำนวณหน้า 17 · รูปด้านล่าง FS 2.164"
  },
  {
    "id": "calc-survey-section",
    "topic": "ประเด็นต้องยืนยัน",
    "title": "หน้าตัดหน้า 16 ใช้ระดับน้ำอีกชุด",
    "documentId": "calculations",
    "pages": [
      16
    ],
    "summary": "รูปหน้าตัดสำรวจด้านบนระบุ รูปตัด 8 (STA.0+175.00) พร้อมน้ำสูง 128.16 น้ำสำรวจ 124.01 และน้ำต่ำ 122.01 m ตัวเลขนี้ต่างจากแบบ ST-01/SD-02 และผลต่างแต่ละระดับไม่เท่ากัน",
    "values": [
      {
        "label": "สถานีในภาพ",
        "value": "0+175.00",
        "unit": "STA",
        "status": "documented"
      },
      {
        "label": "เลขรูปตัด",
        "value": 8,
        "unit": "",
        "status": "documented"
      },
      {
        "label": "น้ำสูงในภาพ",
        "value": 128.16,
        "unit": "m ตามภาพ",
        "status": "documented"
      },
      {
        "label": "น้ำสำรวจในภาพ",
        "value": 124.01,
        "unit": "m ตามภาพ",
        "status": "documented"
      },
      {
        "label": "น้ำต่ำในภาพ",
        "value": 122.01,
        "unit": "m ตามภาพ",
        "status": "documented"
      },
      {
        "label": "ระดับฐานในภาพ",
        "value": 110,
        "unit": "m ตามภาพ",
        "status": "documented"
      }
    ],
    "caveats": [
      "ยังไม่ยืนยันว่าภาพนี้อ้างสถานี ฉบับสำรวจ หรือ datum ใดเทียบกับแบบก่อสร้าง; ไม่สรุปว่าแบบผิด",
      "ผลต่างจากระดับน้ำแบบเท่ากับ 29.06 / 26.71 / 34.61 m ตามลำดับ จึงอธิบายด้วย offset คงที่หนึ่งค่าไม่ได้",
      "ห้ามปะปนตัวเลขชุดนี้ในโมเดลที่ใช้ +101/+88 และ +99.10/+97.30/+87.40 ก่อน reconcile แหล่งข้อมูล"
    ],
    "imageUrl": "./evidence/calc16-section.jpg",
    "imageCaption": "ภาพขยายจริงจากรายการคำนวณหน้า 16 · รูปตัด 8 STA.0+175.00"
  },
  {
    "id": "calc-scope",
    "topic": "ขอบเขตหลักฐาน",
    "title": "สิ่งที่มีและยังไม่มีในรายการ 18 หน้า",
    "documentId": "calculations",
    "pages": [
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
      9,
      10,
      11,
      12,
      13,
      14,
      15,
      16,
      17,
      18
    ],
    "summary": "ตรวจภาพครบทั้ง 18 หน้า: หน้า 1–3 เป็นฐานออกแบบและสมการทั่วไป; 4–11 เป็น boring logs; 12–15 เป็นผลทดสอบ; 16–17 เป็น Slope/W; หน้า 18 เป็นหน้าชื่อหมวดแปลนและมาตรฐานโครงสร้าง",
    "values": [
      {
        "label": "หน้าที่ตรวจภาพ",
        "value": 18,
        "unit": "หน้า",
        "status": "documented"
      },
      {
        "label": "ผล FS ที่รายงาน",
        "value": 3,
        "unit": "กรณี",
        "status": "documented"
      },
      {
        "label": "รายการ Mu/Vu หรือ BF1 ที่คำนวณยืนยันได้จากไฟล์นี้",
        "value": null,
        "unit": "",
        "status": "unknown"
      },
      {
        "label": "native Slope/W model ใน PDF",
        "value": null,
        "unit": "",
        "status": "unknown"
      }
    ],
    "caveats": [
      "ไม่พบรายการคำนวณเหล็กเสริมคาน BF1 ในไฟล์นี้ จึงไม่อ้างว่าได้ทำซ้ำการออกแบบ BF1",
      "ไม่พบผลแทนค่าชลศาสตร์สำหรับ D และไม่พบ validation ของ FEM 3D ในเอกสาร",
      "การตรวจเอกสารครบ 18 หน้าไม่เท่ากับยืนยันความถูกต้องของการออกแบบทุกระบบ"
    ],
    "imageUrl": "./evidence/calc-p16.jpg",
    "imageCaption": "ตัวอย่างหน้าคำนวณหลัก · รายการภาพทุกหน้าอยู่ในทะเบียนหลักฐาน"
  }
];

export const SOURCE_QUESTIONS = [
  {
    "id": "type",
    "question": "โครงการนี้เป็นกำแพงกันดินคอนกรีตหรือเขื่อนชนิดไหน?",
    "keywords": [
      "ชนิด",
      "รูปแบบ",
      "กำแพง",
      "คอนกรีต",
      "เขื่อน",
      "ลาดเรียงหิน",
      "revetment"
    ],
    "answer": "แบบ SD-02 แสดงลาดเรียงหินหนา 0.50 m บนทรายถมอัดแน่นและแผ่นใยสังเคราะห์ มีตีนหินทิ้งกับทางเดินบนสัน โครงสร้างหลักของหน้าตัดนี้จึงเป็นลาดป้องกันการกัดเซาะ การตรวจแรงเลื่อน/พลิกคว่ำของกำแพงคอนกรีตแบบฐานแผ่ไม่ใช่รายการตรวจที่แทนระบบนี้ได้",
    "sourceIds": [
      "drawing-section"
    ],
    "status": "documented"
  },
  {
    "id": "geometry",
    "question": "ความสูงและความลาดที่ใช้มาจากไหน?",
    "keywords": [
      "ความสูง",
      "ลาด",
      "101",
      "88",
      "2.5",
      "32.5",
      "geometry"
    ],
    "answer": "SD-02 ระบุสันทั่วไป +101.00 และสันตีนหิน +88.00 m ความต่างระดับจึง 13.00 m พร้อมความลาด 2.5H:1V และระยะราบ 32.50 m เป็นรูปตัดทั่วไป ต้องแทนด้วยระดับจริงของ STA ที่กำลังออกแบบก่อนใช้กับแต่ละช่วง",
    "sourceIds": [
      "drawing-section"
    ],
    "status": "qualified"
  },
  {
    "id": "sand",
    "question": "ทรายหนา 1 เมตรแปลว่าปริมาณทรายเท่ากันทั้งโครงการไหม?",
    "keywords": [
      "ทราย",
      "1 เมตร",
      "ความหนา",
      "sand",
      "ปริมาณ"
    ],
    "answer": "ไม่ใช่ครับ แบบกำหนดทรายถมแน่นหนาไม่น้อยกว่า 1.00 m แต่ปริมาตรทั้งหมดขึ้นกับพื้นที่ระหว่างผิวออกแบบกับระดับดินเดิมรายสถานี ต้องใช้หน้าตัดจริงและระยะช่วง ไม่ใช้ความหนาขั้นต่ำคูณพื้นที่ลาดแทนปริมาณถมทั้งหมด",
    "sourceIds": [
      "drawing-section"
    ],
    "status": "qualified"
  },
  {
    "id": "toe",
    "question": "ตีนหินลึก 2 เมตรเท่ากันทุกสถานีหรือไม่?",
    "keywords": [
      "ตีน",
      "toe",
      "ฝัง",
      "2 เมตร",
      "สถานี"
    ],
    "answer": "SD-02 ระบุ H ไม่น้อยกว่า 2.00 m และให้ดู H กับรูปตัดแต่ละ SECTION ใน ST-06 ถึง ST-30 รวมทั้งตรวจชั้นดินจริง ตีนทรง trapezoid ฐานราบที่ H=2 m ทุกตำแหน่งใช้ได้เพียงแบบจำลองสมมติ",
    "sourceIds": [
      "drawing-section"
    ],
    "status": "qualified"
  },
  {
    "id": "water",
    "question": "น้ำสูง น้ำสำรวจ และน้ำต่ำของแบบเท่าไร?",
    "keywords": [
      "น้ำสูง",
      "น้ำต่ำ",
      "น้ำสำรวจ",
      "99.10",
      "97.30",
      "87.40",
      "water"
    ],
    "answer": "ST-01 และ SD-02 ระบุระดับสมมติของน้ำสูงสุดเฉลี่ย +99.10 m น้ำขณะสำรวจ +97.30 m และน้ำต่ำสุดเฉลี่ย +87.40 m โดยวันที่สำรวจน้ำเป็น 1 พฤศจิกายน 2560 ค่านี้เป็นน้ำแม่น้ำ ไม่ยืนยันระดับน้ำในดิน",
    "sourceIds": [
      "drawing-water"
    ],
    "status": "qualified"
  },
  {
    "id": "datum",
    "question": "ระดับ +101 เป็น รทก. หรือระดับสมมติ?",
    "keywords": [
      "datum",
      "รทก",
      "ระดับสมมติ",
      "bm",
      "หมุด"
    ],
    "answer": "SD-02 ระบุว่าเป็นระดับสมมติ ST-01 แยกคอลัมน์ค่าระดับกับค่าระดับสมมติ เช่น BM2 164.050/100.000 m ต้องรักษาระบบระดับนี้และยืนยันการเชื่อม datum ก่อนแปลง ตัวเลขระดับน้ำสองคอลัมน์มีผลต่างไม่เท่ากันทุกค่า จึงไม่บวก 64.050 m อัตโนมัติ",
    "sourceIds": [
      "drawing-datum"
    ],
    "status": "qualified"
  },
  {
    "id": "section-mismatch",
    "question": "ทำไมระดับน้ำในรายการคำนวณหน้า 16 ไม่ตรงกับแบบ?",
    "keywords": [
      "หน้า 16",
      "128.16",
      "124.01",
      "122.01",
      "ไม่ตรง",
      "ต่าง",
      "0+175",
      "หน้าตัด",
      "datum mismatch"
    ],
    "answer": "ภาพหน้าตัดสำรวจหน้า 16 ระบุรูปตัด 8 STA.0+175.00 และระดับน้ำ 128.16/124.01/122.01 m ส่วนแบบ ST-01/SD-02 ระบุ 99.10/97.30/87.40 m ผลต่าง 29.06/26.71/34.61 m ไม่เท่ากัน จึงยังอธิบายด้วย datum offset คงที่หนึ่งค่าไม่ได้ ต้องให้ผู้ออกแบบยืนยันสถานี ฉบับสำรวจ และการอ้างอิงภาพก่อนรวมข้อมูล; ยังไม่สรุปว่าแบบหรือผลคำนวณผิด",
    "sourceIds": [
      "calc-survey-section",
      "drawing-water"
    ],
    "status": "unresolved",
    "nextStep": "ยืนยันไฟล์สำรวจต้นทางและ model Slope/W ที่ใช้กับสถานีวิเคราะห์ พร้อมตารางเทียบ datum"
  },
  {
    "id": "extent",
    "question": "โมเดล 3D จำลองครบทั้งโครงการ 1,195 เมตรหรือยัง?",
    "keywords": [
      "1195",
      "1,195",
      "ความยาว",
      "ครบโครงการ",
      "20 เมตร",
      "3d"
    ],
    "answer": "แบบ ST-01 ระบุแนวสัน 1,195 m ส่วนโปรแกรม 3D เริ่มต้นเป็นช่วงตัวแทนยาว 20 m ที่ extrude รูปตัดทั่วไป ยังไม่ใช่ผิวดิน ชั้นดิน และเรขาคณิตรายสถานีตลอดโครงการ",
    "sourceIds": [
      "drawing-extent",
      "drawing-section"
    ],
    "status": "qualified"
  },
  {
    "id": "surcharge",
    "question": "รายงานเดิมใช้ surcharge เท่าไร?",
    "keywords": [
      "surcharge",
      "โหลด",
      "บรรทุก",
      "1 ตัน",
      "10 kpa",
      "ถนน"
    ],
    "answer": "หน้า 1 กำหนดบรรทุกจร 1.0 ตัน/ม² สำหรับส่วนเพิ่มจากรถบรรทุกโดยคาดว่าจะมีถนนในอนาคต หน้า Review นี้ตีความหน่วยเป็นตันแรงและใช้ gₙ=9.80665 m/s² จึงเริ่มที่ 9.80665 kPa พร้อมส่งค่านี้เข้า FEM ส่วนพื้นที่โหลด 6×8 m ระยะร่นและขอบเขต 3D ยังเป็นสมมติฐานเพิ่มเติม ค่า 10 kPa เป็นค่าเริ่มต้นของพื้นที่ทำงาน 3D รุ่นเดิม ไม่ใช่ค่าเริ่มต้นในหน้า Review นี้ หากแก้ช่องบรรทุก โปรแกรมจะใช้ค่าที่แก้แล้วในการคำนวณ",
    "sourceIds": [
      "calc-loads"
    ],
    "status": "qualified"
  },
  {
    "id": "unit-weight",
    "question": "ทำไม 2.2 ตัน/ม³ กับ 22 kN/m³ ไม่เท่ากันพอดี?",
    "keywords": [
      "หน่วย",
      "2.2",
      "22",
      "gamma",
      "น้ำหนักจำเพาะ",
      "หน่วยแรง",
      "ตัน"
    ],
    "answer": "หน้า 1 พิมพ์หิน 2.2 ตัน/ม³ ส่วนตารางหน้า 16 พิมพ์ 22 kN/m³ โดยตรง หากใช้ g=9.80665 การแปลงได้ 21.57463 kN/m³ การต่างนี้อาจเป็นการปัด g≈10 หรือฐานกำหนดวัสดุอีกชุด แต่ยังยืนยันไม่ได้ จึงแสดงทั้งสองแหล่งและไม่แก้ค่าต้นฉบับอัตโนมัติ",
    "sourceIds": [
      "calc-loads",
      "calc-soils"
    ],
    "status": "qualified",
    "nextStep": "ให้ผู้ออกแบบยืนยันระบบหน่วยและค่าที่ model ต้นทางใช้จริง"
  },
  {
    "id": "soil-table",
    "question": "ค่าดินที่ใช้ใน Slope/W เดิมมีอะไรบ้าง?",
    "keywords": [
      "ดิน",
      "soil",
      "cohesion",
      "30",
      "90",
      "500",
      "32",
      "36",
      "phi"
    ],
    "answer": "หน้า 16 ระบุ CL Medium γ=20 c=30, CL Very stiff γ=21 c=90, CL Hard γ=22 c=500 โดยหน่วย γ เป็น kN/m³ และ c เป็น kPa; แถวทรายถม γ=20 φ=32° และหิน γ=22 φ=36° ช่อง φ ของดินเหนียวกับ c ของทราย/หินเป็นขีดในต้นฉบับ ต้องเก็บสถานะไม่ระบุไว้",
    "sourceIds": [
      "calc-soils"
    ],
    "status": "qualified"
  },
  {
    "id": "drainage",
    "question": "ใช้ c=30,90,500 เป็น effective cohesion c′ ได้เลยไหม?",
    "keywords": [
      "effective",
      "c′",
      "c prime",
      "drained",
      "undrained",
      "drainage",
      "su",
      "ความเชื่อมแน่น"
    ],
    "answer": "ยังไม่ได้ ตารางหน้า 16 ไม่ระบุ stress/drainage basis ส่วนตารางทดสอบหน้า 12–15 มีหัว UNDRAINED SHEAR STRENGTH และคอลัมน์หลายวิธี ต้องจับคู่ตัวอย่าง ชั้นดิน และขั้นตอนแปลงพารามิเตอร์กับวิธีวิเคราะห์ก่อนใช้ค่าเหล่านี้เป็น c′",
    "sourceIds": [
      "calc-soils",
      "calc-labs"
    ],
    "status": "unresolved",
    "nextStep": "ขอ basis sheet ที่ระบุ drained/undrained และ effective/total stress สำหรับทุก material ใน model เดิม"
  },
  {
    "id": "blank",
    "question": "เครื่องหมายขีดในตารางดินแทนศูนย์หรือเปล่า?",
    "keywords": [
      "ขีด",
      "ศูนย์",
      "ช่องว่าง",
      "dash",
      "null"
    ],
    "answer": "ทะเบียนหลักฐานเก็บขีดเป็นไม่ระบุ ไม่แทนด้วยศูนย์เอง ค่า φ=0 ใน total-stress clay หรือ c′=0 ในทรายอาจเป็นสมมติฐานวิเคราะห์ที่ใช้กันในบางกรณี แต่ต้องได้รับการยืนยันสำหรับ model S6006 นี้ก่อน",
    "sourceIds": [
      "calc-soils"
    ],
    "status": "qualified"
  },
  {
    "id": "logs",
    "question": "มีข้อมูลเจาะดินกี่หลุม และระดับน้ำในดินจากไหน?",
    "keywords": [
      "หลุม",
      "borehole",
      "boring",
      "bh1",
      "bh8",
      "w.l.",
      "piezometer"
    ],
    "answer": "มี logs 8 หลุมในหน้า 4–11: BH1–BH6 บนบก และ BH7/BH8 ในแม่น้ำ หลุมบกมี W.L. หลังเจาะ 24 ชั่วโมง -7.00,-6.40,-8.00,-7.30,-8.00,-6.90 m ตามลำดับ; หลุมแม่น้ำเว้นว่าง ตัวเลขเป็นความลึกอ้างปากหลุม ต้องผูกระดับปากหลุมและ datum ก่อนเป็น elevation และยังไม่แทนประวัติ piezometer",
    "sourceIds": [
      "calc-boreholes"
    ],
    "status": "qualified"
  },
  {
    "id": "lab-example",
    "question": "BH8 ST-01 ให้ค่าแรงเฉือนเท่าไร และอ่านอย่างไร?",
    "keywords": [
      "bh8",
      "st-01",
      "2.30",
      "qu/2",
      "unconfined",
      "ตัวอย่าง"
    ],
    "answer": "ตารางหน้า 15 ระบุ BH8 ST-01 ลึก 0.00–0.50 m เป็น CL และ Qu/2=2.30 t/m² ในช่อง unconfined shear ของหัวข้อ undrained shear strength พร้อม wet unit weight1.81 t/m³ ค่าแปลงหน่วยนี้ยังไม่ใช่ c′ ของชั้นดินทุกแห่ง ต้องคงชนิดทดสอบและระดับตัวอย่างไว้",
    "sourceIds": [
      "calc-lab-bh8"
    ],
    "status": "qualified"
  },
  {
    "id": "estimated",
    "question": "ตัวเลขในวงเล็บกับ SPT 50/3 นิ้วอ่านอย่างไร?",
    "keywords": [
      "วงเล็บ",
      "ประมาณ",
      "spt",
      "n60",
      "50/3",
      "lab",
      "ทดสอบ"
    ],
    "answer": "หมายเหตุหน้า 12–15 ระบุว่าตัวเลขในวงเล็บเป็นค่ากะประมาณ ต้องเก็บสถานะนี้ไว้ ส่วน SPT เช่น 50/3 นิ้วคือบันทึกจำนวนครั้งและระยะ penetration ตามต้นฉบับ ไม่ยกระดับเป็น N60 หรือค่ามาตรฐานที่แก้ไขแล้วโดยอัตโนมัติ",
    "sourceIds": [
      "calc-labs"
    ],
    "status": "qualified"
  },
  {
    "id": "fs-values",
    "question": "รายการคำนวณเดิมรายงาน FS เท่าไร?",
    "keywords": [
      "fs",
      "factor",
      "ปลอดภัย",
      "3.378",
      "2.588",
      "2.164",
      "slope/w"
    ],
    "answer": "หน้า 16–17 รายงาน FS ตลิ่งเดิม3.378 เทียบเกณฑ์1.3, รูปแบบเขื่อน2.588 เทียบ1.5, และลดน้ำเร็ว2.164 เทียบ1.3 โปรแกรมแสดงและตรวจเลขเปรียบเทียบจากเอกสารได้ แต่ยังไม่ได้ reproduce การวิเคราะห์ Slope/W ทั้งสามกรณี",
    "sourceIds": [
      "calc-criteria",
      "calc-fs-existing",
      "calc-fs-revetment",
      "calc-fs-drawdown"
    ],
    "status": "qualified"
  },
  {
    "id": "fs-reproduce",
    "question": "ทำไมยังบอกไม่ได้ว่า AI คำนวณ FS ได้ตรงกับผู้ออกแบบ?",
    "keywords": [
      "คำนวณซ้ำ",
      "reproduce",
      "ตรง",
      "validation",
      "ยืนยัน",
      "model",
      "native"
    ],
    "answer": "ตัวเลขและภาพใน PDF บอกผลที่รายงาน แต่การยืนยันคำนวณซ้ำต้องมี model ต้นทางหรือข้อมูลครบเรื่องรูปตัด ชั้นดิน material/drainage, pore pressure, load, method และ critical-slip-surface search อีกทั้งหน้าตัดสำรวจหน้า16ยังต้อง reconcile กับแบบ จึงยังไม่อ้างว่า 3D elastic solver ให้ FS เท่ากัน",
    "sourceIds": [
      "calc-fs-existing",
      "calc-fs-revetment",
      "calc-fs-drawdown",
      "calc-survey-section"
    ],
    "status": "unresolved",
    "nextStep": "นำ native Slope/W model และ calculation basis มาเทียบอิสระพร้อมกรณี benchmark"
  },
  {
    "id": "criteria",
    "question": "เกณฑ์ FS ที่ต้องใช้คือ 1.3 หรือ 1.5?",
    "keywords": [
      "เกณฑ์",
      "1.3",
      "1.5",
      "criteria",
      "circular"
    ],
    "answer": "หน้า 2 แยกเกณฑ์ FS 1.3 สำหรับตลิ่งเดิม, 1.5 สำหรับรูปแบบเขื่อน, และ1.3สำหรับลดน้ำเร็ว โดยกล่าวถึง circular failure ต้องเลือกเกณฑ์ตามกรณี และไม่นำค่า utilization เฉพาะจุดจาก elastic FEM มาเทียบแทน FS นี้",
    "sourceIds": [
      "calc-criteria"
    ],
    "status": "qualified"
  },
  {
    "id": "drawdown",
    "question": "โมเดลกรณีลดน้ำเร็วเหมือนรายการ Slope/W เดิมหรือยัง?",
    "keywords": [
      "ลดน้ำเร็ว",
      "rapid",
      "drawdown",
      "seepage",
      "เวลา",
      "น้ำในดิน"
    ],
    "answer": "ยังไม่เหมือนการทำซ้ำ model เดิม กรณีใหม่กำหนดระดับน้ำภายนอกและ groundwater ตามสมมติฐานคงที่เพื่อดูการตอบสนอง elastic ส่วนผล FS2.164 เป็นค่าที่เอกสารรายงาน ต้องทราบวิธี drainage และประวัติ pore pressure/เวลาในต้นแบบก่อนเปรียบเทียบ rapid drawdown เชิงออกแบบ",
    "sourceIds": [
      "calc-fs-drawdown",
      "drawing-water"
    ],
    "status": "qualified"
  },
  {
    "id": "hydraulic",
    "question": "หินเรียงหนา 0.50 เมตรผ่านแรงกระแสน้ำและคลื่นหรือยัง?",
    "keywords": [
      "หิน",
      "0.50",
      "คลื่น",
      "กระแส",
      "ความเร็ว",
      "ucr",
      "hs",
      "scour",
      "กัดเซาะ"
    ],
    "answer": "แบบระบุหนา0.50m และรายการหน้า2–3ให้สมการกระแสน้ำกับคลื่น แต่ไม่พบ ucr,Hs และชุดค่าทดแทนเพื่อยืนยัน D ในไฟล์18หน้านี้ จึงยังยืนยันว่าผ่านไม่ได้ ต้องมีฐานชลศาสตร์และการกัดเซาะที่ตีนร่วมด้วย",
    "sourceIds": [
      "drawing-section",
      "hydraulic-formulas"
    ],
    "status": "unresolved",
    "nextStep": "ยืนยัน design velocity, wave height/period, coefficients และ scour level จากรายงานชลศาสตร์"
  },
  {
    "id": "structural",
    "question": "ตอบรายการคำนวณคาน BF1 หรือเหล็กเสริมได้หรือยัง?",
    "keywords": [
      "bf1",
      "คาน",
      "เหล็ก",
      "mu",
      "vu",
      "กำลังดัด",
      "กำลังเฉือน",
      "โครงสร้าง"
    ],
    "answer": "ไฟล์18หน้านี้มีฐานมาตรฐาน กำลังวัสดุ และตัวคูณลดกำลัง แต่ไม่มีรายการ Mu/Vu การออกแบบหน้าตัดหรือ BF1 จึงยังไม่อ้างว่าตรวจ BF1 ต้นฉบับได้ครบ ต้องใช้หน้าตัด เหล็ก รายละเอียดรองรับ โหลด และรายการแรงภายในของโครงสร้างนั้นก่อน",
    "sourceIds": [
      "calc-scope",
      "calc-material-strengths",
      "calc-standards"
    ],
    "status": "unresolved",
    "nextStep": "เชื่อมรายการคำนวณโครงสร้างและแบบรายละเอียดของชิ้นส่วนที่ต้องการตรวจ"
  },
  {
    "id": "code",
    "question": "มาตรฐานคอนกรีตและกำลังวัสดุในเอกสารคืออะไร?",
    "keywords": [
      "aci",
      "มาตรฐาน",
      "fc",
      "fy",
      "210",
      "240",
      "4000",
      "sd40"
    ],
    "answer": "เอกสารระบุ ACI318-02/318R-02 และ Ultimate Strength Design; คอนกรีตเสาเข็ม240KSC ทั่วไป210KSC อัดแรง350KSC; SD-40 fy4000kg/cm² และSR-24 fy2400kg/cm² นี่เป็นฐานที่รายงานเดิมพิมพ์ ไม่ใช่การรับรองมาตรฐานปัจจุบันสำหรับการแก้แบบ",
    "sourceIds": [
      "calc-standards",
      "calc-material-strengths"
    ],
    "status": "qualified"
  },
  {
    "id": "stiffness",
    "question": "ใช้ E และ ν ของดินจริงเพื่อคำนวณการทรุดได้หรือยัง?",
    "keywords": [
      "ค่า E",
      "Young",
      "Poisson",
      "nu",
      "ν",
      "stiffness",
      "ทรุด",
      "settlement",
      "deformation",
      "20000"
    ],
    "answer": "ในไฟล์18หน้าที่ตรวจยังไม่มีค่า E และνที่จับคู่กับ materialและstress pathสำหรับโมเดล3D ค่าเริ่มต้นของ solver จึงเป็นชุดทดลอง แม้มีผลกำลังเฉือนและSPTอยู่แล้วก็ยังไม่ทำให้การทรุดตัวได้รับการสอบเทียบ ต้องเลือกและยืนยัน stiffness, initial stress และdrainageก่อน",
    "sourceIds": [
      "calc-soils",
      "calc-labs"
    ],
    "status": "unresolved",
    "nextStep": "ให้ผู้ออกแบบระบุ constitutive model และ stiffness basis; ตรวจผลกับกรณี benchmark/ข้อมูลตรวจวัด"
  },
  {
    "id": "presentation",
    "question": "ประโยชน์ของ AI ที่แสดงกับวิศวกรได้อย่างตรวจสอบได้คืออะไร?",
    "keywords": [
      "ai",
      "พรีเซนต์",
      "ประโยชน์",
      "อัตโนมัติ",
      "เร็ว",
      "ช่วย",
      "ตรวจสอบ"
    ],
    "answer": "นำเสนอสิ่งที่เห็นและตรวจย้อนกลับได้: ค้นคำถามแล้วเปิดหน้าต้นฉบับ, ตรวจเลขและแปลงหน่วยโดยแสดงสมการ, แยกค่ารายงานจากค่าคำนวณใหม่, ชี้จุดระดับน้ำหน้า16ที่ต้องยืนยัน, และทดลองหลายกรณี3Dพร้อมบันทึกสมมติฐาน ส่วนเวลาที่ประหยัดจริงต้องวัดเทียบงานวิศวกรก่อนกล่าวอ้างเป็นเปอร์เซ็นต์",
    "sourceIds": [
      "calc-scope",
      "calc-survey-section",
      "calc-loads"
    ],
    "status": "qualified"
  }
];
