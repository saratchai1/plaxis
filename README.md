# GeoFlow AI · 7.0.0-rc.1

ชุดทดสอบทางวิศวกรรมสำหรับสร้างและคำนวณแบบจำลองดิน มีเว็บแอปสองภาษา ตัวแก้ FEM แบบ SI และ MCP ผ่าน stdio ผลลัพธ์ยังต้องตรวจสอบโดยวิศวกรก่อนนำไปออกแบบ

เปิด [ดินหลายชั้น](http://127.0.0.1:3000/site.html) หลังเริ่มเซิร์ฟเวอร์เพื่อแก้ชั้นดินและแรงกดเป็นขั้น คำนวณ Q4 หรือ H8 ตรวจความไวต่อขนาดตาข่ายและช่วงเวลา เปรียบเทียบข้อมูลเครื่องมือวัด และส่งออกรายงาน ใช้โฟลเดอร์ที่แตกไฟล์ v7 หรือสาขา feature/geoflow-ai-v7 ใน Linux หรือ WSL2 ที่มี Node 22.14+ และ Python 3.12

~~~sh
bash scripts/local-v7.sh setup
bash scripts/local-v7.sh start
~~~

[คู่มือ v7](docs/V7_USER_MANUAL_TH.md) · [Release evidence](docs/V7_ENGINEERING.md) · [Benchmark report](docs/V7_BENCHMARK_REPORT.md) · [Frictionless contact](docs/V7_CONTACT.md) · [Instrument data](docs/V7_MONITORING.md) · [MCP tools](docs/V7_MCP.md)

Open [the editable calculator](http://127.0.0.1:3000/#calculate). Use a local Linux or WSL2 session with Node 22.14+ and Python 3.12. Run `bash scripts/local-v7.sh check` for automated checks and `bash scripts/local-v7.sh mcp` for the stdio server. Activate the installed environment with `. .venv/bin/activate` before using Python or npm directly. For a direct model run `python -m general < general/column.json`. The separate [installation guide](docs/INSTALLATION.md) covers browser dependencies, full release checks, benchmark pinning and private workstations.

Earlier release • [คู่มือ v6](docs/V6_USER_MANUAL_TH.md) · [General models](docs/GENERAL_FEM.md) · [MCP setup](docs/MCP_SETUP.md) · [Engineering evidence](docs/V6_FINAL_ENGINEERING_REPORT.md) · [Benchmark tracks](docs/V6_BENCHMARK_REPORT.md) · [S6006](docs/V6_S6006_REPORT.md) · [Screenshots](docs/V6_BROWSER.md) · [Limitations](docs/V6_KNOWN_LIMITATIONS.md)

The v5 task adapters remain available through `npm run benchmark:all`. Use `npm run benchmark:general` for the separate v6 public models. Both require the pinned GeoFEM-Bench repository. Development grades, [isolated protocol trials](docs/V6_BLIND_AGENT_REPORT.md), [independent numerical comparisons](docs/V6_CROSS_SOLVER_REPORT.md) and field measurements have distinct evidence requirements. No design approval or safe drawdown rate is issued. The following inherited studio guide retains its historical versions.

# S6006 · Geotechnical Studio 3D

พื้นที่สร้างแบบจำลองดินหลายชั้น วิเคราะห์ FEM และตรวจรายการคำนวณ **เขื่อนป้องกันตลิ่งริมแม่น้ำโขง บ้านแดนเมือง ต.วัดหลวง อ.โพนพิสัย จ.หนองคาย** ในเบราว์เซอร์ รุ่น **0.4.0**

โปรแกรมหลักใช้ **Tet10 quadratic FEM จริง**: 10 โหนดต่อ tetrahedron, midside DOFs ร่วมกัน, stiffness integration 4 Gauss points และความเค้น/ความเครียดทั้ง 4 จุดในทุก element รองรับ E, ν และน้ำหนักจำเพาะที่แตกต่างกันตามชั้นดิน ไม่ต้องมี PLAXIS หรือ API key

![หน้าจอจริงของ S6006 Geotechnical Studio](docs/advanced/preview.jpg)

## เริ่มใช้งาน

สำหรับการประชุม เปิด **`S6006-Geotechnical-Studio.html`** จาก build/CI หรือแตก **`S6006-Geotechnical-Kit.zip`** ตัวโปรแกรมรวม 3D viewer, ตัวคำนวณ, ค่าดินเริ่มต้น และ Design Review Studio รุ่นเดิมพร้อมภาพหลักฐานไว้ในไฟล์เดียว การคำนวณทำในเครื่องผู้ใช้; ลิงก์เปิด PDF ฉบับเต็มต้องใช้เครือข่าย

ทดสอบหน้าจอจริงผ่าน HTTP preview และตรวจ inlined worker เทียบ source solver ทุก phase แล้ว การเปิดไฟล์จากเครื่องผู้ใช้โดยตรงยังต้อง smoke-test กับ Chrome/Edge ที่จะใช้ประชุม อ่าน [คู่มือภาษาไทย](docs/advanced/quickstart-th.md) และ [ผลตรวจสอบ](docs/advanced/verification.md)

สำหรับการตรวจรุ่นเดิม (ใช้ npm run setup ก่อนรันชุดทดสอบปัจจุบัน)

```sh
npm test
npm run build
npm run verify:portable
npm run package:geotech
npm run package:review
npm run dev
```

หน้าแรกเปิด Geotechnical Studio; `/soil3d/advanced.html` เปิดตรง, `/soil3d/review.html` เปิด Design Review, `/soil3d/index.html` เปิด Tet4 รุ่นเดิม และ `/automation.html` เปิดเครื่องมือ PLAXIS automation

## สิ่งที่เพิ่มในรุ่น 0.4

| งาน | พฤติกรรมจริง |
| --- | --- |
| 3D model | หมุน/ซูม, layer colors, mesh, รูปตัดที่ปลายช่วง Z, water plane, deformed view และ node/element probe |
| Materials | พารามิเตอร์ 12 ค่าใน 6 ชุดวัสดุ พร้อมที่มารายช่อง แยกค่าตารางเดิม ค่าตีความ ค่าทดลองและค่าที่แก้ |
| Soil layers | รอยต่อชั้นแนวนอนเป็นขอบ element จริง; E, ν, γ ของวัสดุแต่ละ element เข้าสมการ |
| Mesh | เลือก quadratic Tet10 หรือ linear Tet4 และความละเอียด coarse/standard/fine |
| Phases | 6 สมดุลสำหรับตลิ่งเดิม เพิ่มหิน เพิ่มโหลด น้ำสูง น้ำต่ำและ drawdown; parent เป็นฐานหาผลต่าง |
| Output | Δu ร่วมกับ reference/parent, stress, strain, prescribed pore pressure, local strength diagnostics และ residual |
| Verification | ปุ่มรันโจทย์ analytical 5 ข้อสด, โปรแกรม Python/SciPy ตรวจอิสระ และ mesh sensitivity study |
| Records | บันทึก/เปิด project JSON, CSV, full numerical JSON และรายงาน HTML พร้อม hash ข้อมูลเข้า |

### ค่าตั้งต้นและการตีความ

ขอบชั้น +99/+94/+86/+78 m เป็น **ชั้นทดลอง** ไม่ใช่ระดับหลุมเจาะที่สอบเทียบแล้ว ระดับน้ำเริ่มจากแบบ +99.10/+97.30/+87.40 m ส่วนความขัดแย้งกับรายการคำนวณยังคงแสดงใน Review Studio

| วัสดุ | E (kPa), ทดลอง | ν, ทดลอง | γ unsat / sat (kN/m³), กำหนดใช้งาน | เกณฑ์กำลังเฉพาะ element |
| --- | ---: | ---: | ---: | --- |
| CL ปานกลาง | 12,000 | 0.33 | 18 / 20 | su = 30 kPa จากสมมติฐานตีความคอลัมน์ c เดิม |
| CL แข็งมาก | 40,000 | 0.30 | 19 / 21 | su = 90 kPa จากสมมติฐานตีความ |
| CL แข็ง | 150,000 | 0.28 | 20 / 22 | su = 500 kPa จากสมมติฐานตีความ |
| ทรายถม | 30,000 | 0.28 | 18 / 20 | c′ = 0 สมมติ, φ′ = 32° ตีความจากตาราง |
| หินเรียงในทะเบียนวัสดุ | 80,000 | 0.25 | 20 / 22 | c′ = 0 สมมติ, φ′ = 36° ตีความ; หินในโมเดลเริ่มต้นเป็น surface weight |
| ดินเหนียว effective ทดลอง | 20,000 | 0.30 | 18 / 20 | c′ = 5 kPa, φ′ = 25° เป็นค่าทดลองทั้งหมด |

ตารางต้นฉบับไม่ได้แยก γ dry/sat หรือระบุ E/ν จึงไม่แสดงค่าทดลองเป็นค่าที่ได้รับรอง ช่องเดิม “—” คงเป็น `null` ใน sourceValues ค่า kx/ky/kz, K0, ψ จัดเก็บไว้ แต่ยังไม่มี seepage, K0 procedure หรือ plasticity ที่ใช้ค่าเหล่านั้น อ่าน [parameter register](docs/advanced/parameters.md)

### เหมือน PLAXIS ในส่วนใด

ใช้ element family **10-node quadratic tetrahedron / 4 Gauss points** เช่นเดียวกับ soil element ที่อธิบายใน PLAXIS 3D Scientific Manual แต่ตัวแก้สมการปัจจุบันเป็น **small-strain isotropic linear elasticity** ยังไม่มี Mohr–Coulomb plastic return mapping, Hardening Soil, consolidation, strength reduction/global FS, plate/beam/interface elements หรือ plastic construction history

Python/SciPy ที่ประกอบ stiffness และแก้สมการแยกจาก JavaScript ตรวจผ่าน **28 สภาวะ + 5 analytical benchmarks** รวมทุก Gauss-point stress/strain ของ Tet10; RHS ของ bank cases ใช้ร่วมกันและมี analytical load tests แยกต่างหาก ผลนี้เป็นการตรวจ implementation ไม่ใช่ผลเทียบโปรแกรม PLAXIS ที่รันจริง อ่าน [capability map](docs/advanced/plaxis-capability-map.md), [independent verification](docs/advanced/independent-verification.md), [สมการ](docs/advanced/solver.md) และ [mesh study](docs/advanced/mesh-convergence.md)

Standard Tet10 มี 6,622 nodes / 4,125 elements ค่าเริ่มต้นให้ max common-reference Δu ของ service 5.545 mm และ drawdown 11.187 mm เป็นผลของแบบจำลองทดลองนี้ การเปลี่ยน standard → fine ให้ global maximum เปลี่ยน 0.001–0.989% แต่เวกเตอร์ที่จุดสันเดียวกันเปลี่ยนถึง 2.590%; ยังไม่มีเกณฑ์ยอมรับจากโครงการให้ตัดสิน convergence สำหรับงานออกแบบ

## Design Review Studio ที่รวมมาด้วย

โปรแกรมเชื่อม **ต้นฉบับ → ค่าและสมมติฐาน → สมการ → ผล → คำถามที่ต้องยืนยัน** หน้า Review และผล Tet4 รุ่นเดิมคงอยู่แยกจาก engine 0.4.0 เพื่อเก็บฐานอ้างอิงที่ตรวจไว้

![หน้าจอจริงของ Design Review](docs/review/preview.jpg)

### งานตรวจเอกสารและการนำเสนอ

| พื้นที่ | การใช้งาน |
| --- | --- |
| ภาพรวมโครงการ | หมุนรูปตัด 3D ดูฐานข้อมูลอ้างอิง และเปิดประเด็นระดับน้ำที่ต้องกระทบยอด |
| รายการคำนวณ | 34 รายการ พร้อมสมการ แทนค่า หน่วย สมมติฐาน และที่มา; ปรับตัวแปร 11 ค่า |
| หลักฐานต้นฉบับ | 18 ประเด็นจาก PDF 2 ฉบับ พร้อมหน้าเอกสาร hash และภาพอ่านขยายได้ |
| ถามจากโครงการ | 25 คำถามอ้างอิงเอกสาร และคำตอบคำนวณปัจจุบัน; คำถามนอกฐานข้อมูลไม่สร้างตัวเลขเพิ่ม |
| วิเคราะห์ 3D | Tet4 linear elasticity จริง รัน 4 กรณี แสดง Δu, residual, local utilization และข้อจำกัด |
| ประเด็นร่วมตรวจ | วาระคุยกับผู้ออกแบบและรายงาน HTML/JSON จาก snapshot ปัจจุบัน |
| นำเสนอ | 6 ขั้น พร้อมคำแนะนำผู้บรรยาย ปุ่มถัดไป/ย้อนกลับ และเต็มจอ |

การค้นคำตอบเป็นการดึงข้อความที่ตรวจทานและผลจากสูตร **ไม่ได้เรียกโมเดลภาษาเพื่อสร้างคำตอบใหม่** งานนี้ใช้ AI ช่วยพัฒนา ตรวจหลักฐาน และจัดกระบวนการคำนวณ; ไม่มีการแสดงแชตจำลองหรืออ้างเปอร์เซ็นต์ประหยัดเวลาที่ไม่ได้วัด

### ขอบเขตของทะเบียน 34 รายการ

- 22 รายการคำนวณตามสูตรและสมมติฐาน: รูปทรง แรงน้ำ ปริมาณช่วงตัวแทน โหลดและแปลงหน่วย
- 3 รายการตรวจเลขตามข้อความเดิม: **ลบ FS ที่รายงานกับเกณฑ์ที่เอกสารกำหนดเท่านั้น**
- 4 ตัวเลขสำหรับกระทบยอด: ผลต่างระดับน้ำ 3 ค่า และน้ำหนักจำเพาะหินต่าง convention
- 5 รายการยังตอบเป็นผลยืนยันไม่ได้: global FS, หินต่อกระแสน้ำ, หินต่อคลื่น, RC รายชิ้นส่วน และการใช้ c เป็น c′

ตัวนับเหล่านี้ไม่ใช่จำนวนรายการออกแบบทั้งหมดหรือสัดส่วนงานที่ผ่านการรับรอง

## ประเด็นที่พบในเอกสารจริง

รูปตัด 8 (STA.0+175.00) ด้านบนรายการคำนวณหน้า 16 ใช้ระดับน้ำต่างจากแบบ ST-01/SD-02:

| ระดับ | รูปตัดหน้า 16 (m) | แบบ (m) | ผลต่าง (m) |
| --- | ---: | ---: | ---: |
| น้ำสูง | 128.16 | 99.10 | 29.06 |
| น้ำสำรวจ | 124.01 | 97.30 | 26.71 |
| น้ำต่ำ | 122.01 | 87.40 | 34.61 |

ผลต่างไม่คงที่ จึงยังอธิบายด้วย datum offset เดียวไม่ได้ ต้องให้ผู้ออกแบบยืนยันที่มารูปตัด ฉบับสำรวจ และฐานระดับ **ยังไม่สรุปว่าแบบหรือผลวิเคราะห์ผิด** ดูภาพต้นฉบับและทะเบียนอ้างอิงใน [source-register.md](docs/review/source-register.md)

เอกสารเดิมรายงาน FS 3.378 / 2.588 / 2.164 โดยมีเกณฑ์ 1.3 / 1.5 / 1.3 โปรแกรมแสดงเป็น **ผลจากเอกสารเดิม** และยังไม่ได้คำนวณ critical slip surface หรือสร้าง Slope/W model เดิมซ้ำ

PDF 18 หน้าที่ตรวจมีเกณฑ์ออกแบบ ผลเจาะ/ทดสอบดินและผล Slope/W ไม่มีรายการ BF1 รายชิ้นส่วนให้ตรวจยืนยัน ค่า Qu/2 และช่อง “—” ในตารางดินไม่ถูกเปลี่ยนเป็น c′ หรือศูนย์โดยอัตโนมัติ

## ความหมายของตัวคำนวณ Tet4 รุ่นเดิมใน Review

เฉพาะหน้า Review รุ่นเดิมใช้ engine 0.2.0: ดินสมมติเนื้อเดียวแบบยืดหยุ่นเชิงเส้น ไม่มี plasticity, strength reduction, soil layering, seepage ตามเวลา หรือ construction stages ผล Δu เป็นผลต่างจากสมดุลอ้างอิงร่วม ไม่มี surcharge ณ +97.30 / +97.30 m ไม่ใช่การทรุดตัวสะสมจริงของ S6006 โปรแกรมหลัก Geotechnical Studio ใช้ engine 0.4.0 หลายชั้นตามที่อธิบายข้างต้น

**ค่าตั้งต้น Review:** surcharge 1 tf/m² ตามรายการหน้า 1 แปลงเป็น **9.80665 kPa** ด้วย standard gravity; พื้นที่ 6 × 8 m ระยะร่นและโดเมน 3D เป็นสมมติฐานเพิ่ม เครื่องมือ 3D เต็มที่เก็บจากรุ่นก่อนยังใช้ค่าเริ่มต้นทดลอง 10 kPa จึงต้องดู snapshot ข้อมูลเข้าก่อนเทียบตัวเลข

ค่าดินทดลอง: E=20,000 kPa, ν=0.30, γdry=18, γsat=20 kN/m³, c′=5 kPa, φ′=30°. ค่าเหล่านี้ไม่ได้สอบเทียบกับโครงการ Local Mohr–Coulomb utilization เป็นการคัดกรองราย element ไม่ใช่ global FoS; แรงดึง/N/A แยกนับและไม่ถือว่าปลอดภัย

อ่าน [สมการ FEM](docs/soil3d/MODEL.md), [ฐานข้อมูลเดิม](docs/soil3d/source-audit.md), และ [วิธีคำนวณทะเบียนใหม่](docs/review/calculation-methods.md)

## การรักษาความตรงกันของข้อมูลกับคำตอบ

เปลี่ยน input แล้วจะยกเลิกงานที่กำลังรัน ล้างผล 3D เดิม และคำนวณคำตอบตามสูตรใหม่ การส่งออกตรวจข้อมูลของทั้ง case และ reference, residual กับ tolerance, schema, engine และ input snapshot ก่อนรวมผล การค้นคำตอบและรายงานคำนวณเลขจาก inputs ซ้ำ ไม่เชื่อรายการผลเก่าที่ส่งเข้ามา

รายงานเก็บค่าเริ่มต้นเทียบค่าที่ผู้ใช้แก้ SHA-256 ของ PDF และของข้อมูลเข้า FEM พร้อมข้อความจำกัดการตีความ ดู [การตรวจสอบ](docs/review/verification.md)

## ชุดนำเสนอ

`npm run package:review` สร้าง `dist/S6006-Presentation-Kit.zip` ประกอบด้วย:

- โปรแกรม Review ไฟล์เดียว
- ตัวอย่างรายงาน HTML พร้อมภาพหลักฐานและผลจากค่าทดลอง
- JSON ของข้อมูลเข้า/ผลตัวอย่างแบบเต็ม
- บทนำเสนอและคำถามสำหรับวิศวกร
- เอกสารหลักฐาน วิธีคำนวณ และผลการทดสอบ

ใช้ [presentation-guide.md](docs/review/presentation-guide.md) เพื่อสาธิตประมาณ 8–10 นาที และเปิดโหมด “นำเสนอ” ในโปรแกรม

## การพัฒนาและตรวจสอบ

การอัปเกรด Geotechnical Studio อยู่ใน issue #7 ต่อยอด PR #6 โดยเปิด PR แยกสำหรับตรวจทาน ไม่มีการ merge หรือ deploy อัตโนมัติ คำสั่งทดสอบครอบคลุมสัญญาข้อมูล รูปทรง โหลด FEM benchmark สมการรายงานและ Python automation พร้อม build/portable verification; รายละเอียดผลจริงอยู่ใน [verification](docs/advanced/verification.md)

เครื่องมือ PLAXIS เดิมและแนวทาง runner อยู่ที่ [plaxis-automation.md](docs/plaxis-automation.md) ตัวโปรแกรมใหม่นี้เป็น implementation อิสระ ไม่ใช้ซอร์สหรือ license ของ PLAXIS
