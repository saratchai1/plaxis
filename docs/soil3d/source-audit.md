# S6006 — ที่มาข้อมูลและขอบเขตของแบบจำลอง Riverbank 3D

ตรวจสอบวันที่ 28 พฤศจิกายน 2026 โดยเทียบเอกสารต้นฉบับกับ repository `saratchai1/riverbank-dam-types` ที่ commit `c74fc850c6e756ad806c14e32171e3520658bd35` (PR #14 / `codex/13-sensitivity-studies`) เอกสารนี้แยก **ค่าที่อ่านได้จากแบบ**, **ข้อมูลที่รายงานเดิมระบุ**, และ **สมมติฐานของแบบจำลองใหม่** เพื่อให้ผลคำนวณย้อนกลับไปหาที่มาได้

**ชนิดโครงสร้างที่ยืนยันได้คือเขื่อนป้องกันตลิ่งแบบลาดเรียงหินบนทรายถมและแผ่นใยสังเคราะห์ มีตีนหินทิ้งและทางเดินบนสัน** ของโครงการ S6006 บ้านแดนเมือง ตำบลวัดหลวง อำเภอโพนพิสัย จังหวัดหนองคาย รูปตัดนี้ไม่ได้ให้ฐานสำหรับสร้างแบบจำลองกำแพงกันดินคอนกรีตแบบ cantilever

## 1. เอกสารที่ตรวจและระดับความเชื่อมั่น

| แหล่ง | สิ่งที่ตรวจได้ | ข้อจำกัด |
|---|---|---|
| [แบบ `_S6006.pdf`](https://drive.google.com/file/d/1_4xSWK7Z0dGNkIuleaWB-cOOiFb7Hngc/view), 46 หน้า | เปิดไฟล์จริงและตรวจภาพ PDF หน้า 5 / S6006-ST-01 และหน้า 36 / S6006-SD-02; ยืนยัน datum, น้ำ, รูปตัดทั่วไปและหมายเหตุ | รูปตัดทั่วไปไม่ได้แทนระดับดินเดิมทุกสถานี; ยังไม่ได้ digitize รูปตัดและชั้นดินทั้งหมดเป็นพื้นผิว 3D |
| [รายการคำนวณ `S6006.pdf`](https://drive.google.com/file/d/1rPYcaPaZLdxwgJ9XuI808WJnzTBlBTnh/view), 18 หน้า | อ่านข้อความและตรวจภาพหน้า 16–17; ยืนยันตารางวัสดุและผล Slope/W ที่รายงาน | ไม่มี native Slope/W model, complete numerical boundaries, mesh, critical-surface search หรือ stiffness calibration ที่นำมารันซ้ำได้ |
| [ข้อมูลถอดปริมาณ `source-data.json`](https://github.com/saratchai1/riverbank-dam-types/blob/c74fc850c6e756ad806c14e32171e3520658bd35/projects/s6006/source-data.json) | รายการอ้างอิง spreadsheet, สถานี, ปริมาณ และช่องว่างที่ยังต้องตรวจ | เป็น quantity audit ไม่ใช่ฐานข้อมูล FEM หรือชั้นดิน 3D |
| [โมดูลปริมาณ `engine.js`](https://github.com/saratchai1/riverbank-dam-types/blob/c74fc850c6e756ad806c14e32171e3520658bd35/projects/s6006/engine.js) | รูปตัดและสูตรปริมาณใน prototype เดิม | เป็น geometry/arithmetic; ไม่มีคำตอบความเค้น การทรุดตัว หรือเสถียรภาพทั้งมวลดิน |
| [โมดูลวิศวกรรม `engineering.js`](https://github.com/saratchai1/riverbank-dam-types/blob/c74fc850c6e756ad806c14e32171e3520658bd35/projects/s6006/engineering.js) | สูตร shear strength และ infinite slope ของดินเนื้อเดียว | ใช้ความลึกแนวดิ่งและสมมติฐานของสูตร; ไม่ใช่คำตอบ 3D FEM และไม่ใช่การจำลอง Slope/W เดิม |
| [การตรวจหลักฐานเดิม](https://github.com/saratchai1/riverbank-dam-types/blob/c74fc850c6e756ad806c14e32171e3520658bd35/docs/source-review/riprap.md) และ [investigation basis](https://github.com/saratchai1/riverbank-dam-types/blob/c74fc850c6e756ad806c14e32171e3520658bd35/docs/s6006-investigation-basis.md) | ความต่างของความยาว, datum, ขอบเขตการอ่าน borehole และสถานะข้อมูล | ใช้ประกอบการย้อนรอย ไม่ยกระดับสมมติฐานเป็นผลสำรวจ |

ลายนิ้วมือ SHA-256 ของ PDF ที่ตรวจครั้งนี้:

```text
_S6006.pdf  e2a2c992ffd965c9d15ac5cd553191202c5b2fc855b14f6ab33577e9271b3c8e
S6006.pdf   5fe3eaf702d24d090fc51a502d19378b2c60584dde1e0e13669590340a1462f3
```

ไฟล์ฉบับที่มี hash ต่างกันต้องตรวจว่ามีการแก้แบบหรือรายการคำนวณก่อนนำมาอ้างว่าเป็นหลักฐานเดียวกัน

## 2. รูปตัดและ datum

ค่าต่อไปนี้อ่านจากภาพหน้า 36, S6006-SD-02, แผ่นที่ 35/45:

| รายการ | ค่าจากแบบ | การตีความในการจำลอง |
|---|---:|---|
| ระดับสันเขื่อนทั่วไป | +101.00 m | ระดับสมมติของแบบ; ไม่ใช่ระดับสันที่ยืนยันทุกสถานี |
| ระดับสันตีนหินทิ้ง | +88.00 m | ไม่ใช่ระดับดินฐานล่างของ FEM |
| ความต่างระดับ | 13.00 m | ผลต่าง 101−88 |
| ความลาดหน้าตัด | 2.5H:1V | horizontal run 32.50 m; slope length ประมาณ 35.004 m |
| หินเรียง | หนา 0.50 m, ขนาดประมาณ 0.20–0.50 m | ความหนาบนแนวลาด; current solver ใช้แรงผิวของน้ำหนักหิน ไม่ได้สร้างองค์ประกอบหินที่มี stiffness แยก |
| ทรายถมแน่น | หนาไม่น้อยกว่า 1.00 m | เป็นขั้นต่ำของชั้นทราย; ปริมาตรทรายทั้งหมดขึ้นกับดินเดิม ไม่เท่ากับชั้นปกติหนา 1 m ตลอดโดยอัตโนมัติ |
| แผ่นใยสังเคราะห์ | ใต้หินเรียง อ้าง S6006-SD-04 | ยังไม่มี interface/contact element หรือ hydraulic filter model ใน solver นี้ |
| ทางเดินบนสัน | 2.95 m | แยกจากความกว้างโดเมน FEM หลังสัน |
| ตีนหินทิ้ง | สันกว้าง 1.50 m, ลาด 1.5H:1V, ระยะ H ไม่น้อยกว่า 2.00 m | แบบกำหนด H ตามแต่ละ section และดินเดิม; รูป trapezoid ฐานราบสมมาตรจาก H=2 เป็นเพียง idealization |

หมายเหตุใน SD-02 ให้ดูรูปตัดและ H ตาม ST-06 ถึง ST-30 และพิจารณาสภาพชั้นดินจริงเมื่อก่อสร้างตีนหิน จึงไม่ควรสร้างตีนที่มีฐานเดียวกันทั้งโครงการแล้วเรียกว่า as-designed 3D geometry

หน้า 5, S6006-ST-01, แยก “ค่าระดับ” และ “ค่าระดับสมมุติ” ชัดเจน BM1 = 164.060 / 100.010 และ BM2 = 164.050 / 100.000 m ให้ผลต่าง 64.050 m แต่ตัวเลขระดับน้ำในคอลัมน์สองชุดพิมพ์ด้วยความละเอียดต่ำกว่าและผลต่างไม่ตรงกันทุกค่า แบบจำลองจึงใช้ **ตัวเลขระดับสมมติที่แบบพิมพ์ไว้โดยตรง** และไม่แปลงเป็น รทก. อัตโนมัติ

ต้นแบบเดิมยังระบุความต่างระหว่างสถานี เช่น ST-30 หน้า 34 ที่สถานี 0+005 ใช้สัน +100.10 m การ extrude รูปตัดทั่วไป +101/+88 ให้เป็นช่วง 3D จึงเป็น representative segment ไม่ใช่พื้นผิวสำรวจครบโครงการ

## 3. น้ำภายนอกและน้ำในดิน

| รายการจากแบบ | ระดับสมมติ (m) | แหล่งและความหมาย |
|---|---:|---|
| น้ำสูงสุดเฉลี่ย | 99.10 | หน้า 5 และ 36; ค่าอ้างอิงในแบบ |
| น้ำขณะสำรวจ | 97.30 | หน้า 5 ระบุวันที่ 1 พฤศจิกายน 2560; หน้า 36 ระบุค่าเดียวกัน |
| น้ำต่ำสุดเฉลี่ย | 87.40 | หน้า 5 และ 36; ค่าอ้างอิงในแบบ |

ตัวเลขเหล่านี้เป็น **ระดับน้ำแม่น้ำในเอกสาร** การกำหนด groundwater ในดินให้เป็นระนาบที่ระดับเดียวกับแม่น้ำเป็นสมมติฐานเพิ่ม ไม่ใช่ผลวัด piezometer ของ S6006 และการถือ groundwater ที่ +99.10 ขณะลดแม่น้ำเหลือ +87.40 เป็น prescribed-head scenario เท่านั้น

ข้อมูล W.L. ติดลบใน borehole log ต้องผูกกับระดับปากหลุมและ datum ของหลุมนั้นก่อนแปลงเป็นระดับน้ำสัมบูรณ์ ห้ามนำความลึกจากผิวดินไปใส่เป็น elevation หรือถือค่าที่สังเกตหลังเจาะ 24 ชั่วโมงว่าเป็นระดับน้ำระยะยาวโดยไม่ประเมินเพิ่มเติม

solver ปัจจุบันกำหนด pore pressure จากระดับน้ำที่ผู้ใช้เลือก ไม่ได้แก้สมการ seepage, permeability, storage, consolidation หรือเวลาที่ใช้ลดระดับน้ำ การเปรียบเทียบหลายระดับช่วยศึกษาความไวของแบบจำลอง แต่ไม่ใช่การทำนายประวัติ pore pressure ระหว่าง rapid drawdown จริง

## 4. คุณสมบัติดิน: สิ่งที่มีและสิ่งที่ยังขาด

ตารางต่อไปนี้ถอดจากภาพรายการคำนวณหน้า 16 โดยรักษาเครื่องหมาย “—” ของต้นฉบับ:

| ชื่อวัสดุในเอกสาร | Unit weight γ (kN/m³) | Cohesion c (kPa) | Friction angle φ (°) |
|---|---:|---:|---:|
| CL, Medium | 20 | 30 | — |
| CL, Very stiff | 21 | 90 | — |
| CL, Hard | 22 | 500 | — |
| Sand, Filled | 20 | — | 32 |
| Rip-rap | 22 | — | 36 |

**ตารางนี้ไม่ได้ยืนยันโดยลำพังว่า c ของดินเหนียวเป็น effective cohesion c′** ไม่ควรนำ 30, 90 หรือ 500 kPa ไปใส่ใน effective-stress Mohr–Coulomb โดยอัตโนมัติ ต้องทราบชนิดการทดสอบ drainage, stress path, สภาวะการวิเคราะห์ และที่มาของแต่ละชั้น ส่วนช่อง “—” ไม่ได้ยืนยันค่าเป็นศูนย์

ยังไม่ได้ยืนยัน E, ν, γdry แยกจาก γsat, effective c′ ของดินจริง, permeability, stiffness variation with stress, OCR/K₀, tension cutoff, การจัดชั้นดินระหว่างหลุม และผิวชั้นดิน 3D จากชุดเอกสารที่ตรวจ การมีผลทดสอบบางรายการใน borehole/lab tables ไม่เพียงพอที่จะสร้างค่าพวกนี้โดยไม่ตรวจการจับคู่ตัวอย่างกับสถานี/ชั้นและวิธีทดสอบ

### ค่าเริ่มต้นในโปรแกรมใหม่

| กลุ่ม | ค่าเริ่มต้น | สถานะ |
|---|---|---|
| วัสดุเนื้อเดียว | E=20,000 kPa; ν=0.30; γdry=18; γsat=20 kN/m³; c′=5 kPa; φ′=30° | ค่าทดลองที่ผู้พัฒนากำหนด ไม่ใช่ fitted S6006 properties และไม่ใช่การถอดแถว Sand, Filled |
| หินเรียง | หนา 0.50 m; γrock=22 kN/m³ | ความหนาจากแบบ, γ จากตารางเดิม; การใช้เป็นแรงผิวและ submerged weight เป็นสมมติฐานแบบจำลอง |
| พื้นที่จำลอง | ฝั่งแม่น้ำ 12 m; หลังสัน 14 m; ลึกใต้ toe 10 m; ช่วงตามแนวตลิ่ง 20 m | ขอบเขต numerical domain สมมติ ไม่ใช่ survey extents; ต้องศึกษาผลของ boundary distance |
| โหลดเพิ่ม | 10 kPa, กว้าง 6 m, ยาว 8 m, offset 2 m | กรณีทดลองที่เพิ่มสำหรับศึกษาการตอบสนอง ไม่ใช่โหลดโครงการที่ยืนยันจากแบบ |
| groundwater และ reference water | เริ่ม 97.30 m เท่ากัน | สมมติให้ hydrostatic; เฉพาะตัวเลข river level มีหลักฐานสำรวจ |
| γwater | 9.81 kN/m³ | ค่าคงที่ที่กำหนดในโมเดล |

ค่าเหล่านี้ทำให้เปิดโปรแกรมและตรวจพฤติกรรมได้ทันที แต่การแสดงผลต้องรักษาป้าย “ค่าทดลอง” ไว้ แม้คำนวณลู่เข้าแล้ว การเปลี่ยน `basis` เป็น user-specified หมายถึงผู้ใช้ระบุที่มาเอง ไม่ได้หมายความว่าโปรแกรมตรวจรับรองเอกสารหรือค่าดินนั้นแล้ว

## 5. ความยาวและ quantity audit ที่ไม่ควรนำมาปะปนกับ FEM

ที่ commit อ้างอิง `source-data.json` แยกความยาวปัจจุบันในงบ **1,000 m = 286+714**, ความยาวแผนแบบ **1,195 m**, และ legacy takeoff **1,222 m = 286+714+222** ข้อมูลปริมาณที่มีอยู่ไม่ทำให้ช่วง FEM 20 m กลายเป็นแบบจำลองสำรวจครบทั้งโครงการ

audit เดิมระบุช่องว่าง เช่น T25 (candidate product 949.9875 m²) และรายการดินถม AJ125:AJ132 ที่มี nonzero products ตกหล่น 871.725 m³ การถอดค่าที่ขาดกลับเป็น candidate correction รอผู้จัดทำยืนยัน ไม่ใช่การแก้แบบหรือ BOQ ที่อนุมัติแล้ว

BOQ มี mattress 2×6×0.30 m แต่รูปตัดทั่วไปที่ตรวจเป็นตีนหินทิ้ง การจับคู่รายการนี้กับตำแหน่ง/รายละเอียดต้องตรวจต่อ จึงไม่ควรสร้างองค์ประกอบ mattress หรือเปลี่ยนประเภทโครงสร้างจากรายการปริมาณเพียงรายการเดียว

## 6. สมการและการตรวจความสอดคล้องของน้ำกับแรง

แบบจำลองใหม่ใช้ finite elements ของ solid elasticity ในสามมิติ มีสาม displacement DOFs ต่อ node สมมติ small strain, isotropic linear elastic homogeneous material; strain และ effective stress สัมพันธ์กันด้วย

\[
\varepsilon=\tfrac12(\nabla u+\nabla u^T),\qquad
\sigma'=2G\varepsilon+\lambda\,\mathrm{tr}(\varepsilon)I,
\]

โดย \(G=E/[2(1+\nu)]\) และ \(\lambda=E\nu/[(1+\nu)(1-2\nu)]\) แนวทาง elasticity/weak form นี้ตรวจเทียบได้กับ [FEniCS DOLFINx official elasticity demo](https://docs.fenicsproject.org/dolfinx/main/python/demos/demo_elasticity.html) ซึ่งเป็นเอกสารของผู้พัฒนา solver อ้างอิง ไม่ได้หมายความว่าโปรแกรมนี้เรียกใช้ FEniCS

ใช้เครื่องหมาย stress บวกเป็นแรงดึง และ pore pressure p บวกเป็นแรงดันอัด ดังนั้น \(\sigma_{total}=\sigma'-pI\) สอดคล้องกับ [Itasca: Pore Pressure and Effective Stress](https://docs.itascacg.com/itasca930/3dec/docproject/source/theory/fluid/fluid_porepress.html) การประกอบ load ที่สอดคล้องกับสมการนี้คือ

\[
K u=\int_\Omega N^T b\,dV+
\int_{\Gamma_t}N^T t\,dA+
\int_\Omega B^T(pI)\,dV.
\]

ใช้ body force ของน้ำหนักดินรวม γdry/γsat และ external hydrostatic traction \(t=-p_{river}n\) บนผิวที่สัมผัสน้ำ พร้อม pore-pressure term ภายใน ห้ามเปลี่ยน body force ดินเป็น γsat−γwater แล้วใส่ pore term ซ้ำ เพราะจะลดน้ำหนักจากน้ำสองครั้ง ส่วนน้ำหนักหินแบบแรงผิวเป็นการประมาณน้ำหนักหินหลังหักแรงลอยตัว และต้องระบุว่ามิได้คำนวณ stress/contact ภายในชั้นหิน

[USACE EM 1110-2-1902, Appendix G](https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf) อธิบายการแยก drained/undrained response, pore pressure และแรงน้ำภายนอกในการประเมิน drawdown หลักฐานนี้สนับสนุนการแยกตัวแปรดังกล่าว แต่ไม่ได้ทำให้ prescribed hydrostatic scenarios ของโปรแกรมเป็น coupled transient drawdown analysis

## 7. ความหมายของผลและขอบเขตการทวนสอบ

การเคลื่อนตัวใน scenario เป็นผลต่างจาก reference equilibrium ของแบบจำลองยืดหยุ่นเดียวกัน ไม่ใช่การทรุดตัวสะสมจริงตั้งแต่ก่อสร้าง และ reference stress ไม่ใช่ in-situ K₀ ที่สอบเทียบจากข้อมูลสนาม ค่าหลังเพิ่มโหลด/เปลี่ยนน้ำยังขึ้นกับ material, boundary, ขนาดโดเมนและ discretization ที่ผู้ใช้กำหนด

ตัวชี้วัด Mohr–Coulomb เป็นการเปรียบเทียบ local elastic stress กับสมมติฐานกำลังของแต่ละ element ไม่ได้ค้นหาพื้นผิววิบัติ ไม่ลดกำลังวัสดุแล้วแก้ nonlinear equilibrium และไม่ให้ global factor of safety การเกิด tension หรือ local strength exceedance หมายถึง elastic screening เกินขอบเขตที่ควรตีความเป็นพฤติกรรมดินจริง; ต้องแสดงจำนวน element ที่ประเมินไม่ได้พร้อมค่าตัวชี้วัดที่คำนวณได้

รายการคำนวณเดิมรายงาน FS **3.378** สำหรับตลิ่งเดิม, **2.588** สำหรับแบบเขื่อน และ **2.164** สำหรับ rapid drawdown ในหน้า 16–17 ตัวเลขเหล่านี้เป็น **ผลรายงานต้นฉบับ** ไม่ใช่ผลของโปรแกรมใหม่ และไม่ใช่ benchmark ที่ใช้ยืนยันว่าคำตอบ FEM นี้ถูกต้องเท่ากับการวิเคราะห์เดิม

การทวนสอบต้องแยกเป็นสามระดับ:

1. **Implementation verification:** ทดสอบ rigid-body/affine strain, analytic confined compression, hydrostatic cancellation, equilibrium/reactions, การเปลี่ยนหน่วย/ระดับอ้างอิง และการปฏิเสธข้อมูลหรือคำตอบที่ไม่สมบูรณ์ ทดสอบผ่านหมายถึงโค้ดทำงานตรงกับกรณีทดสอบนั้น
2. **Numerical validation for this model class:** เทียบ benchmark ด้วย solver อิสระ ตรวจ mesh convergence, boundary-distance sensitivity, ส่วนของแรง/น้ำและ geometry ที่ไม่พอดีกับ mesh ก่อนประเมินความแม่นยำของงานประเภทนี้
3. **Project calibration and engineering review:** เติม stratigraphy/ground surface/stiffness/strength/drainage/load history ที่มีที่มา แล้วทวนสอบกับผลวัดหรือแบบจำลองที่ตรวจแล้ว จึงจะประเมินความเหมาะสมสำหรับ S6006 ได้

การตรวจ implementation อิสระที่เพิ่มใน `tests/soil3d/independent.test.mjs` รันผ่าน **4/4 tests** ด้วยคำสั่ง `node --test tests/soil3d/independent.test.mjs` เมื่อวันที่ 28 พฤศจิกายน 2026:

| การทดสอบ | คำตอบอิสระที่ใช้เทียบ | สิ่งที่ตรวจพบ |
|---|---|---|
| Tetrahedron ถูกตัดด้วยระดับน้ำ 3 ตำแหน่งและสลับลำดับ node | ปริมาตรและ integral ของ parent shape functions จากการลบ tetrahedron ที่คล้ายกัน | volume, pore-head integral และการกระจาย body load ตาม node ตรงกับผล analytic |
| Column มีทั้งดินแห้ง/อิ่มน้ำ โดยน้ำตัด element และอีกกรณีน้ำท่วมเหนือผิว | ค่าเฉลี่ยการทรุดของผิวบน, effective stress เฉลี่ยเชิงปริมาตร และ reaction จากสมการ confined elasticity | ค่าทั้งสามตรงกับผล analytic; ไม่มีการหัก buoyancy ซ้ำ |
| น้ำบน river bench และหน้าลาด | แรงแนวนอน แนวดิ่ง และโมเมนต์รอบ toe จาก integral ต่อเนื่อง | ทิศทาง pressure normal และตำแหน่งผลลัพธ์ของแรงตาม node สอดคล้องกัน |
| โหลดเพิ่มสี่เหลี่ยมที่ขอบไม่ตรง mesh | แรงรวมและ first moments ของ footprint | การกระจายแรงรักษาพื้นที่โหลดและ centroid ทั้งขวางและตามแนวตลิ่ง |

สำหรับ column สูง H ที่มีน้ำอยู่สูง h จากฐาน (0≤h≤H) ใช้ constrained modulus \(M=E(1-\nu)/[(1+\nu)(1-2\nu)]\) และคำตอบค่าเฉลี่ยการเคลื่อนตัวบนผิว

\[
\overline{u_y}(H)=-\frac{\gamma_{dry}(H^2-h^2)+(\gamma_{sat}-\gamma_w)h^2}{2M}.
\]

สมการนี้ใช้เป็นคำตอบ continuum ที่หาแยกจากโค้ด FEM การเทียบค่าเฉลี่ยและสมดุลไม่ได้อ้างว่า constant-strain Tet4 ให้ stress รายจุดตรงกับคำตอบต่อเนื่องทุกจุด โดยเฉพาะใกล้น้ำตัด element หรือมุมขอบเขต

ยังไม่ได้เทียบคำตอบ S6006 กับ solver ภายนอกที่สอบเทียบแล้วหรือผลวัดสนาม และไม่ได้ผ่านระดับ 2 หรือ 3 ข้างต้น สถานะรวมของ executable ให้ดูผลทดสอบของ commit ที่ใช้งานจริง
