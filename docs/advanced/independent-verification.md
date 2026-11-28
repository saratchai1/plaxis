# Independent FEM verification — Tet4 and quadratic Tet10

ตรวจจริงเมื่อ **28 พฤศจิกายน 2026 เวลา 21:35 น. (ประเทศไทย)** ด้วย Node v24.22.3, Python 3.12.14, NumPy 2.3.5 และ SciPy 1.17.0

**ผล: ผ่าน** ทั้ง 28 สภาวะของแบบจำลองตลิ่ง และ benchmark เชิงวิเคราะห์อีก 5 ชุด ผลนี้ยืนยันความสอดคล้องของการประกอบ stiffness การแก้สมการ และการคำนวณ stress/strain ของ elastic FEM ภายในขอบเขตที่ทดสอบ ยังไม่มีการรันเทียบกับ PLAXIS ที่ติดตั้งจริง

## 1. ตรวจอย่างไร และส่วนใดเป็นอิสระ

JavaScript เรียกตัวคำนวณ `solveAdvancedProject()` ที่แอปใช้จริง โดยเลือก Tet4 และ Tet10 ทั้ง mesh ระดับ coarse และ standard ใช้โครงการเริ่มต้นที่เตรียมไว้ รวม initial/reference, หินเรียง, โหลดใช้งาน, น้ำสูง, น้ำต่ำ และลดน้ำภายนอก

Python อ่านเฉพาะพิกัดโหนด connectivity วัสดุ ข้อจำกัด DOF และเวกเตอร์แรงที่ส่งมา แล้วสร้างตัวคำนวณอิสระดังนี้:

1. กลับเมทริกซ์พิกัดมุมขนาด 4×4 เพื่อหา barycentric shape functions และอนุพันธ์
2. สร้าง shape-function gradients ของ Tet4 หรือ quadratic Tet10 เอง
3. สร้างเมทริกซ์ strain–displacement (B) เอง ตามลำดับ engineering shear `[xx,yy,zz,xy,yz,zx]`
4. กลับเมทริกซ์ compliance เพื่อหา (D) ไม่ได้คัดลอกสูตรประกอบ stiffness แบบ index/Lamé ของ JavaScript
5. ประกอบ \(K_e=\int B^T D B\,dV\) ใช้ integration หนึ่งจุดสำหรับ Tet4 และสี่จุดสำหรับ Tet10
6. แก้ระบบด้วย **SciPy SuperLU sparse direct solver** แยกจาก PCG ของแอป
7. คำนวณ strain และ stress ใหม่ทั้งที่ integration points และค่าเฉลี่ย element แล้วเปรียบเทียบทุกค่ากับ JavaScript

**ขอบเขตการเป็นอิสระ:** เวกเตอร์แรงของแบบจำลองตลิ่งยังมาจาก load assembler ของ JavaScript ดังนั้นการเทียบนี้ไม่ได้ตรวจการสร้างแรงตลิ่งโดยอิสระซ้ำอีกครั้ง การตรวจ hydrostatics, clipping, น้ำหนักดิน/หิน และพื้นที่โหลดใช้ analytical benchmarks ของชุดทดสอบโหลดแยกต่างหาก ส่วน benchmark column/patch ในหัวข้อ 4 ใช้แรงที่สร้างจากคำตอบเชิงวิเคราะห์ และไม่ได้เรียก load assembler ของตลิ่ง

## 2. เกณฑ์ผ่าน

เปรียบเทียบแบบ infinity norm แยกแต่ละ output field และแต่ละสภาวะ:

\[
\max |x_{JS}-x_{Python}|\le a+10^{-6}\max |x_{Python}|
\]

| Field | Absolute floor (a) |
|---|---:|
| Displacement | 1×10⁻¹⁰ m |
| Stress | 1×10⁻⁶ kPa |
| Strain | 1×10⁻¹² |

การใช้ floor ทำให้ค่าที่ควรเป็นศูนย์ไม่ถูกหารด้วยตัวเลขใกล้ศูนย์ เกณฑ์ไม่ได้วัดเป็น “เปอร์เซ็นต์ความแม่นยำของโครงการ” ตัวแก้ Python ต้องมี relative residual ของ free DOFs ไม่เกิน 1×10⁻¹⁰ เพิ่มเติม ส่วน JavaScript ใช้ค่า tolerance ตามโครงการเริ่มต้น 1×10⁻⁸

ทุกรายการตรวจทั้งการเคลื่อนตัว absolute, ผลต่างจาก common reference, ผลต่างจาก parent, effective stress, stress difference จาก parent และ strain สำหรับ Tet10 ตรวจ **stress และ strain ครบทั้งสี่ Gauss points ในทุก element** ด้วย

## 3. ผลจริงของแบบจำลองตลิ่ง

แต่ละแถวมี **7 สภาวะ**: reference หนึ่งชุดและหก phase รวมสี่ mesh/type combinations เป็น 28 สภาวะ จำนวน elements เท่ากันใน Tet4/Tet10 เพราะ Tet10 เพิ่มโหนดกลางขอบให้ tetrahedra ชุดเดิม

| Element / mesh | Nodes | Elements | Free DOFs | max absolute displacement difference (m) | max stress difference ของ element mean (kPa) | ผล |
|---|---:|---:|---:|---:|---:|---|
| Tet4 coarse | 420 | 1,572 | 873 | 3.675134×10⁻¹⁰ | 1.829995×10⁻⁶ | ผ่าน |
| Tet4 standard | 984 | 4,125 | 2,230 | 1.652819×10⁻¹⁰ | 1.281650×10⁻⁶ | ผ่าน |
| Tet10 coarse | 2,682 | 1,572 | 6,645 | 5.610908×10⁻¹⁰ | 1.538251×10⁻⁶ | ผ่าน |
| Tet10 standard | 6,622 | 4,125 | 17,185 | 3.718874×10⁻¹⁰ | 1.543325×10⁻⁶ | ผ่าน |

เพิ่มเติมสำหรับ quadratic Tet10:

| ปริมาณ | Coarse | Standard |
|---|---:|---:|
| max stress difference ที่ Gauss points (kPa) | 2.379028×10⁻⁶ | 1.765247×10⁻⁶ |
| max strain difference ที่ Gauss points | 1.235699×10⁻¹⁰ | 7.848749×10⁻¹¹ |
| max difference ของ common-reference u (m) | 4.942260×10⁻¹⁰ | 3.834486×10⁻¹⁰ |
| max difference ของ parent-increment u (m) | 7.566492×10⁻¹⁰ | 3.663525×10⁻¹⁰ |
| max Python free-DOF relative residual | 3.446104×10⁻¹⁴ | 8.186911×10⁻¹⁴ |

ค่า relative infinity difference ที่มากที่สุดของทุก field/phase ในสี่ชุดคือ **2.248995×10⁻⁷** สำหรับ parent stress increment ของ Tet10 coarse ต่ำกว่าเกณฑ์ relative 1×10⁻⁶ ที่ประกาศไว้ ผลต่างขนาดเล็กเหล่านี้สอดคล้องกับการใช้ iterative และ direct solver คนละตัว ไม่ใช่ผลเปรียบเทียบกับโปรแกรม PLAXIS

### Project fingerprints ของรอบที่บันทึก

```text
Tet4 coarse    37c75b7c4c9338ce2b50eb8856f30e3e30684af6d1466fd90f7477d9936e7131
Tet4 standard  50da72b79416f9fdf2c65c478a4815310ab257d6b48944cb92464a6fb7a10523
Tet10 coarse   30143152b9cb07874003c902dc915a5acb817ba1e580b8b9b1720f63213b31f5
Tet10 standard 32d8275875589e13b58177aedf00e069058caccb4f0a8627664840c6d68d17ac
```

Fingerprint ผูกกับ JSON โครงการที่ normalize แล้ว ซึ่งรวมข้อความที่มาด้วย หากแก้ข้อมูลหรือข้อความที่มา hash อาจเปลี่ยน แม้ค่าทางกลศาสตร์บางส่วนยังเท่าเดิม

## 4. Benchmark ที่มีคำตอบเชิงวิเคราะห์

### 4.1 Column สองชั้น — Tet4 และ Tet10

พื้นที่หน้าตัด 1 m² แต่ละชั้นหนา 1 m, E ชั้นล่าง/บน = 1,000/2,000 kPa, ν=0 และแรงกดผิวบน 10 kPa ผลที่คาดหมายคือ:

\[
u_{top}=-10\left(\frac{1}{1000}+\frac{1}{2000}\right)=-0.015\;m,\qquad \sigma_{yy}=-10\;kPa
\]

ตรวจการเคลื่อนตัวทุกโหนดและ stress ทุก element ทั้งโหนดมุมและกลางขอบ การเคลื่อนตัวของ JavaScript Tet10 ต่างจากคำตอบเชิงวิเคราะห์สูงสุด **1.283695×10⁻¹⁶ m**; stress ต่างสูงสุด **4.867218×10⁻¹³ kPa**

### 4.2 Constant-stress mixed patch — Tet4 และ Tet10

Unit tetrahedron, E=5,000 kPa, ν=0.25 กำหนด boundary traction จาก stress ที่ทราบทั้งหกองค์ประกอบ:

\[
\boldsymbol\sigma=[10,20,30,4,5,6]\;kPa
\]

คำตอบ displacement เป็น affine field ที่ได้จาก compliance มีทั้ง normal strain และ shear การตรวจ Tet10 ให้ max displacement difference จากคำตอบเชิงวิเคราะห์ **7.008283×10⁻¹⁶ m** และ max stress difference **3.897327×10⁻¹² kPa**

### 4.3 Quadratic patch จริง — Tet10

กำหนด displacement ที่เปลี่ยนแบบกำลังสอง:

\[
u_x=0.001x^2,\quad u_y=u_z=0,\quad E=5000\;kPa,\quad \nu=0
\]

ได้ \(\sigma_{xx}=10x\;kPa\), body force \(b_x=-10\;kN/m^3\) และ boundary traction เชิงเส้นบนหน้าลาดของ unit tetrahedron โดยสร้าง nodal force จาก exact polynomial moments ไม่ได้สร้างจาก \(K u\) ของตัวคำนวณ

stress เฉลี่ยที่คาดหมายคือ **2.5 kPa** ส่วนสี่ Gauss points ต้องมี σxx เป็น **1.381966 / 5.854102 / 1.381966 / 1.381966 kPa** ตาม node ordering ที่ประกาศ การตรวจนี้ทำให้เห็นว่า midside nodes และ strain ที่เปลี่ยนภายใน element ทำงานจริง

JavaScript ต่างจากคำตอบเชิงวิเคราะห์สูงสุด **1.447432×10⁻¹⁷ m** สำหรับ displacement และ **2.229328×10⁻¹³ kPa** สำหรับ Gauss stress

## 5. ความหมายเมื่อเทียบกับ PLAXIS

แอปมี quadratic Tet10 และ integration สี่จุดแล้ว ซึ่งสอดคล้องกับประเภท interpolation ที่ [Scientific Manual PLAXIS 3D 2026.1 §6.4.1–6.4.3](https://files.seequent.com/PLAXIS/Manuals/PLAXIS_3D/English/PLAXIS_3D_4_Scientific%20Manual.pdf#page=44) อธิบาย การตรวจครั้งนี้สนับสนุนว่า **ส่วน elastic FEM ที่สร้างขึ้นให้คำตอบตรงกับ formulation อิสระและ benchmark ภายในเกณฑ์ที่ตั้งไว้**

ยังไม่มีหลักฐานว่าให้ผลครบทุกความสามารถเหมือน PLAXIS เพราะยังไม่มี native PLAXIS run และยังไม่มี nonlinear soil constitutive update, strength reduction/global FS, coupled flow–consolidation, excavation/plastic-state history หรือ soil–structure interfaces ที่เทียบกันครบ ระบบชั้นดินและพารามิเตอร์โครงการก็ยังเป็นชุดทดลองตาม [ทะเบียนพารามิเตอร์](parameters.md)

Tet4 และ Tet10 ใช้ discretization คนละอันดับ จึงไม่ควรคาดหวังว่าคำตอบของทั้งสองแบบจะเท่ากันที่ mesh เดียวกัน การรันสองความละเอียดครั้งนี้ใช้เทียบ **implementation แต่ละแบบกับ reference ที่ตรงกัน** ยังไม่ใช่ข้อสรุปเรื่อง mesh convergence ของโครงการ

## 6. รันตรวจซ้ำ

ต้องมี Python พร้อม NumPy และ SciPy สำหรับการตรวจเสริมนี้ ตัวแอปในเบราว์เซอร์ไม่ต้องใช้ Python

```bash
node scripts/verify-independent-fem.mjs --output dist/S6006-Independent-FEM-Verification.json
```

ตัวเลือก:

```bash
# ตรวจเฉพาะ quadratic standard bank พร้อม analytical benchmarks
node scripts/verify-independent-fem.mjs --element tet10 --mesh standard

# ตรวจ analytical benchmarks โดยไม่รัน bank
node scripts/verify-independent-fem.mjs --benchmarks-only

# ระบุ Python executable
node scripts/verify-independent-fem.mjs --python python3
```

ตัวสร้าง fixture เก็บข้อมูลระหว่างตรวจใน temporary directory และลบเมื่อจบ; `--output` บันทึกผลสรุปทุก field/phase เกณฑ์ผ่าน เวอร์ชัน runtime และ project hash ใหม่ หากไม่ผ่านจะคืน process exit code ที่ไม่เป็นศูนย์ สคริปต์ไม่เรียก PLAXIS และไม่เปลี่ยนข้อมูลโครงการที่ผู้ใช้บันทึกไว้
