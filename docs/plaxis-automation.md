# Optional PLAXIS automation — GeoFlow — PLAXIS Automation

เครื่องมือช่วยวิศวกรเตรียมและรันชุดวิเคราะห์ **PLAXIS 2D จากโมเดลมาตรฐานที่ตรวจไว้แล้ว** กรอกค่าดินหลายกรณีในหน้าเดียว ส่งออกชุดคำสั่ง Python แล้วรวบรวมผลกลับมาเปรียบเทียบและจัดทำรายงาน

GeoFlow ทำหน้าที่จัดข้อมูลและควบคุมงานอัตโนมัติ ตัวคำนวณ finite element คือ PLAXIS ที่ติดตั้งบนเครื่องวิศวกร ผ่าน Remote Scripting API ของผู้ผลิต [1]

## สิ่งที่ทำได้ในรุ่นแรก

- จัดการชื่อโครงการ ผู้จัดทำ revision และกรณีวิเคราะห์สูงสุด 30 กรณี
- ปรับค่าของ material ที่ระบุหนึ่งรายการ: stiffness, cohesion, friction angle, Poisson's ratio และ unit weights
- สร้าง parameter sweep จากกรณีฐานสำหรับ `E_ref`, `c_ref` หรือ `phi`
- ตรวจหน่วย ช่วงค่า ชื่อกรณีซ้ำ และการตั้งค่าแม่แบบก่อนส่งออก
- ดาวน์โหลด manifest JSON และ Python runner ที่บรรจุข้อมูลกรณีไว้ในไฟล์เดียว
- ให้ runner เปิดแม่แบบ บันทึกสำเนาแยกต่อกรณี ปรับพารามิเตอร์ สั่ง PLAXIS คำนวณ และอ่านผล
- นำเข้าผล JSON กลับสู่เว็บ เปรียบเทียบกรณี ส่งออก CSV และพิมพ์รายงาน
- ตรวจ SHA-256 ของ manifest เพื่อป้องกันการนำผลของข้อมูลชุดเก่ามาปะปนกับค่าที่เพิ่งแก้

**สถานะการตรวจสอบ:** พัฒนาและตรวจ logic ของข้อมูลกับ API จำลองในสภาพแวดล้อมที่ไม่มี PLAXIS ติดตั้ง การเชื่อมต่อและผล solver จริงยังต้องตรวจบนเครื่องที่มี PLAXIS รุ่นที่ทีมใช้งาน หน้าเว็บเริ่มต้นด้วยสถานะรอผลจริง และไม่สร้างค่าการทรุดตัวหรือ SRF ขึ้นเอง

## การทำงานของระบบ

| ขั้นตอน | ทำที่ไหน | สิ่งที่ได้ |
| --- | --- | --- |
| เตรียมโครงการและกรณีวิเคราะห์ | GeoFlow ในเบราว์เซอร์ | manifest และ standalone Python runner |
| เปิดโมเดลแม่แบบและคำนวณ | เครื่อง Windows ที่มี PLAXIS | สำเนา `.p2dx` แยกกรณี พร้อมผลจาก solver |
| เปรียบเทียบและรายงาน | GeoFlow หรือรายงาน HTML จาก runner | ตารางผล, CSV และรายงานสำหรับตรวจทาน |

ปุ่มส่งออกในเว็บเตรียมชุดรันสำหรับเครื่องวิศวกร การคำนวณจริงเริ่มเมื่อเรียก runner ด้วย `--run` เท่านั้น

## เริ่มใช้หน้าเว็บ

ต้องมี Node.js 22 ขึ้นไปและ Python 3.10 ขึ้นไปสำหรับคำสั่งพัฒนาและทดสอบ ใช้คำสั่งจากโฟลเดอร์ repository:

```sh
npm run build
npm run dev
```

เปิด URL ที่คำสั่ง `dev` แสดงใน terminal ไม่ต้องติดตั้ง npm packages เพิ่มสำหรับหน้าเว็บรุ่นนี้ ใช้ HTTP server แทนการเปิด HTML แบบ `file://` เพื่อให้การโหลด runner และการคำนวณ hash ทำงานครบ

1. ตั้งชื่อโครงการ ผู้จัดทำ และ revision
2. ระบุ `Identification` ของ material, Service phase และ Safety phase ให้ตรงกับแม่แบบ
3. เพิ่มหรือแก้กรณีวิเคราะห์ ตรวจข้อความที่ระบุตำแหน่งข้อมูลผิด
4. ดาวน์โหลด JSON และ Python runner
5. นำ runner ไปรันกับ PLAXIS ตามหัวข้อถัดไป
6. นำเข้า `results.json` ที่ได้กลับมาในหน้าเว็บ

ข้อมูลตัวอย่างใช้สาธิตการกรอกแบบฟอร์ม ต้องแทนที่ด้วยพารามิเตอร์ที่วิศวกรเลือกสำหรับโครงการก่อนวิเคราะห์

## เตรียมแม่แบบ PLAXIS บน Windows

### สิ่งที่ต้องมี

- PLAXIS **2D** ที่เปิดใช้งานได้ และรุ่น/สิทธิ์ใช้งานที่รองรับ Remote Scripting
- Python environment ที่ import `plxscripting.easy` ได้ แนะนำใช้ Python environment ที่ PLAXIS ติดตั้งหรือจัดเตรียมให้ และตรวจตามเอกสารของรุ่นที่ใช้งาน
- โมเดล `.p2dx` ที่วิศวกรตรวจ geometry, mesh, boundary conditions, groundwater, loads, interfaces และลำดับการก่อสร้างแล้ว
- เปิด Remote Scripting server ใน PLAXIS Input ตามเมนู `Expert > Configure remote scripting server` ตั้ง port และ password ตามเอกสารของรุ่นนั้น [1]

runner เชื่อมต่อเฉพาะ `localhost` ของเครื่องที่รัน ไม่ต้องส่งรหัสผ่าน PLAXIS มาในหน้าเว็บหรือเก็บไว้ใน repository

**บันทึกงานที่เปิดอยู่ใน PLAXIS ก่อนใช้ `--inspect` หรือ `--run`** เพราะคำสั่งเหล่านี้เปิดโมเดลแม่แบบใน PLAXIS Input session ปัจจุบัน

### ตั้งค่าแม่แบบให้ตรงกับ manifest

| รายการ | ข้อตกลงของรุ่นแรก |
| --- | --- |
| หน่วย | ความยาว m, แรง kN, stress kPa = kN/m², มุมเป็นองศา |
| Material ที่ปรับ | ใช้ `Identification` ที่ไม่ซ้ำ เช่น `Foundation` |
| Soil model ของ material ที่ปรับ | Mohr-Coulomb |
| Drainage ของ material ที่ปรับ | Drained; `c_ref` และ `phi` เป็น effective-stress parameters |
| Service phase | `Identification` ไม่ซ้ำ เช่น `Service`; เป็น Plastic, Consolidation หรือ Fully coupled flow-deformation; ไม่ใช่ InitialPhase, Safety หรือ Dynamics |
| Safety phase | `Identification` ไม่ซ้ำ เช่น `Safety`; มี calculation type เป็น Safety |
| ความสัมพันธ์ phase | Safety เริ่มจาก Service ที่เลือกโดยตรง |

ใช้ชื่อ `Identification` ตามที่ตั้งในโมเดล ไม่ต้องอ้างลำดับ `SoilMat_1` หรือ `Phase_3` ซึ่งอาจเปลี่ยนเมื่อแก้โมเดล คำสั่ง `--inspect` ช่วยอ่านชื่อที่มีจริง

ค่าที่ runner เปลี่ยนมีเพียงหกรายการต่อ material ที่เลือก:

| Manifest | PLAXIS property | หน่วย |
| --- | --- | --- |
| `E_ref` | `ERef` | kPa |
| `c_ref` | `cRef` | kPa |
| `phi` | `phi` | ° |
| `nu` | `nu` | ไม่มีหน่วย |
| `gamma_unsat` | `gammaUnsat` | kN/m³ |
| `gamma_sat` | `gammaSat` | kN/m³ |

ค่าอื่น เช่น dilatancy `psi`, interfaces, stiffness variation with depth และ groundwater ยังคงมาจากแม่แบบ จึงต้องตรวจความเหมาะสมเมื่อเปลี่ยนค่าดินด้วย ตัว runner ตรวจความเข้ากันได้ของ material และเรียก native validation; ข้อกำหนดเชิงวิศวกรรมยังอยู่ที่โมเดลแม่แบบ [2]

### คำสั่งบน Windows PowerShell

ให้ใช้ Python executable ที่เข้าถึง `plxscripting.easy` ได้ หากเครื่องมี Python หลายตัว ให้แทน `python` ด้วย path ของ interpreter ที่ทีมใช้กับ PLAXIS

**ตรวจ manifest โดยยังไม่เชื่อม PLAXIS:**

```powershell
python .\runner\geoflow_runner.py --manifest .\examples\embankment-study.json --dry-run
```

**อ่านแม่แบบและชื่อที่ใช้จับคู่:**

```powershell
python .\runner\geoflow_runner.py --inspect --template "C:\Geotech\Templates\embankment.p2dx" --input-port 10000
```

**รันกรณีจาก manifest:**

ตัวอย่างนี้ใช้ชื่อ `project.json`; ให้แทนด้วยชื่อ manifest ที่ดาวน์โหลดจริง ซึ่งหน้าเว็บตั้งตามรหัสโครงการ

```powershell
python .\runner\geoflow_runner.py --manifest .\project.json --run --template "C:\Geotech\Templates\embankment.p2dx" --output-dir "C:\Geotech\GeoFlow-runs"
```

runner จะถาม password ใน terminal โดยไม่แสดงตัวอักษร หรืออ่านจากตัวแปร `PLAXIS_PASSWORD` ที่ตั้งไว้ใน session ของเครื่องนั้น ไม่บันทึกรหัสผ่านใน manifest หรือรายงาน

ถ้าใช้ standalone runner ที่ดาวน์โหลดจากเว็บ ข้อมูลโครงการจะอยู่ภายในไฟล์แล้ว จึงไม่ต้องใส่ `--manifest`:

```powershell
python .\geoflow_job.py --dry-run
python .\geoflow_job.py --run --template "C:\Geotech\Templates\embankment.p2dx" --output-dir "C:\Geotech\GeoFlow-runs"
```

ใช้ชื่อไฟล์ `.py` ที่ดาวน์โหลดจริงหากแตกต่างจากตัวอย่าง คำสั่งที่ไม่ระบุ `--run` จะไม่เริ่ม batch calculation

## ผลที่ได้และการอ่านค่า

แต่ละ invocation สร้างโฟลเดอร์ run ใหม่ สำเนาโมเดลของแต่ละ case แยกกัน และบันทึกผลทีละกรณี:

- `results.json` — ผลรวมสำหรับนำกลับเข้า GeoFlow
- `results.csv` — ตารางผลสำหรับ Excel
- `report.html` — รายงานที่เปิดและสั่งพิมพ์จากเบราว์เซอร์ได้
- ผลรายกรณีและ progress snapshots — รักษาผลงานที่เสร็จแล้วหากกรณีถัดไปคำนวณไม่ผ่าน
- สำเนาโมเดล `.p2dx` และไฟล์ที่ PLAXIS สร้าง — ใช้เปิดตรวจผลและกลไกการวิบัติใน PLAXIS

### ค่าเคลื่อนตัว

`settlement_mm` คือค่าทรุดลงสูงสุดจาก **soil nodes ทั้งหมดใน Service phase ที่เลือก** คำนวณจาก `max(0, -min(Uy)) × 1000` และ `lateral_mm` คือ `max(abs(Ux)) × 1000` [3]

ตัวเลขนี้เป็นค่ามากสุดระหว่าง nodes **ณ สิ้นสุด Service phase** ไม่ใช่ค่ามากสุดตลอดประวัติเวลา และยังไม่ได้ระบุตำแหน่งฐานรากหรือจุดตรวจวัดเฉพาะ การอ้างอิงการเคลื่อนตัวและการ reset displacement เป็นไปตาม phase settings ในแม่แบบ หากต้องใช้ค่าที่อาคารหรือจุดวัด ให้ตรวจตำแหน่งนั้นใน PLAXIS Output เพิ่มเติม รุ่นแรกไม่รองรับ Dynamic/Dynamics phases

### ค่า Safety

`srf_candidate` คือ strength reduction factor ที่ Safety phase ไปถึง เป็น **ค่ารอทบทวน** แม้จะสูงกว่า target ที่กรอกไว้ การยอมรับเป็น factor of safety ต้องตรวจความนิ่งของ ΣMsf และกลไกการวิบัติใน PLAXIS Output ตามวิธีของผู้ผลิต การเคลื่อนตัวที่เกิดจาก Safety calculation ใช้ตีความการวิบัติ จึงไม่ได้ใช้เป็นค่า settlement ของ Service [4]

การเทียบ SRF/settlement/lateral กับเกณฑ์ในเว็บช่วยคัดกรองกรณีเพื่อให้ตรวจได้เร็วขึ้น ค่าเกณฑ์ทั้งหมดเป็นข้อมูลที่ผู้ใช้กำหนด ไม่ใช่ค่าบังคับจากมาตรฐานออกแบบ

### สถานะและการติดตามย้อนกลับ

- `completed` หมายถึง runner ได้ผลจาก phase ที่คำนวณสำเร็จและอ่านข้อมูลได้ครบ ยังต้องให้วิศวกรทบทวน
- `failed` มีข้อความอธิบายและผลตัวเลขเป็น `null` ไม่ใช้ 0 แทนข้อมูลที่อ่านไม่ได้
- ผลต้องมี case IDs ครบ ไม่ซ้ำ และ SHA-256 ของ manifest ตรงกันก่อนนำเข้า
- การแก้ข้อมูลหลังรันทำให้ผลเดิมไม่ตรงกับ manifest และต้องรันใหม่หรือเปิด manifest เดิม
- `template_sha256` เป็น hash ของ **ไฟล์ `.p2dx` ต้นทาง** ไม่ได้ครอบคลุม sidecar folders, การติดตั้ง PLAXIS หรือสภาพแวดล้อมทั้งหมด
- ไฟล์ผลตัวอย่างที่ระบุ `source: illustrative` ต้องแสดงว่าเป็นตัวอย่างเสมอ

อ่านเหตุผลและขอบเขตการตรวจสอบเพิ่มเติมใน [engineering-review.md](engineering-review.md) และสัญญาข้อมูลใน [CONTRACT.md](CONTRACT.md)

## ขอบเขตปัจจุบัน

รุ่นนี้เน้น parameter study ของ material หนึ่งรายการบนแม่แบบเดิม ยังไม่สร้าง geometry หรือ stages จากแบบ CAD, ไม่ปรับ Hardening Soil/HSsmall/Undrained parameters, ไม่รัน PLAXIS 3D และไม่ทำ inverse analysis เพื่อหาค่าดินจากการตรวจวัด การขยายแต่ละส่วนควรเพิ่มแม่แบบ การจับคู่ properties และชุดตรวจสอบที่สอดคล้องกัน

## สำหรับผู้พัฒนา

```sh
npm test
npm run build
```

ชุดตรวจสอบครอบคลุม validation/hash/result matching ฝั่งเว็บ และ dry-run/native-adapter behavior ด้วย mocked API ฝั่ง Python การทดสอบเหล่านี้ตรวจการทำงานของ GeoFlow ไม่ได้ยืนยันคำตอบ finite element ของ PLAXIS

ก่อนเริ่มใช้กับงานจริง ให้ใช้โมเดลขนาดเล็กที่ทีมมีผลอ้างอิงอยู่แล้ว รันค่าฐานด้วยมือและด้วย GeoFlow จาก template เดียวกัน แล้วเทียบ material/stage settings, calculation status, Service displacement และ Safety output ให้ตรงกัน บันทึกรุ่น PLAXIS และการตั้งค่าที่ใช้ในการตรวจนี้

หากรุ่นที่ติดตั้งส่งชื่อ property หรือรูปแบบคำตอบ validation ที่ adapter ยังไม่รองรับ runner จะหยุดพร้อมข้อความอธิบาย ต้องตรวจเทียบกับ Scripting reference และปรับ adapter ให้ตรงก่อนรันต่อ การมี Python API อย่างเดียวจึงยังไม่ยืนยันว่าได้ตรวจความเข้ากันได้กับ PLAXIS ทุกเวอร์ชันแล้ว

## เอกสารผู้ผลิต

1. [Using PLAXIS Remote scripting with the Python wrapper](https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0108870)
2. [How to validate a material via the GUI and command line](https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0108883)
3. [Output scripting example: get heave of excavation bottom](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0108979)
4. [Safety analysis and displacements](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0110027)

GeoFlow เป็นเครื่องมืออัตโนมัติแยกต่างหากสำหรับทำงานร่วมกับ PLAXIS และไม่มีความเกี่ยวข้องในฐานะผลิตภัณฑ์ของ Bentley Systems หรือ Seequent
