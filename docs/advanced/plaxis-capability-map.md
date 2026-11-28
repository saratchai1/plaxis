# ระยะห่างจาก PLAXIS และขอบเขตของพื้นที่ทำงานขั้นสูง

เป้าหมายของรุ่นนี้คือเพิ่มขั้นตอนสร้างและตรวจแบบจำลองที่วิศวกรใช้งานได้: วัสดุ → ชั้นดิน → น้ำ/โหลด → mesh → กรณีวิเคราะห์ → ผลและรายงาน โปรแกรมเป็นการพัฒนาอิสระ ไม่มีการนำ source code, numerical kernel หรือเครื่องหมายการค้าของ PLAXIS มาใช้เป็นตัวโปรแกรม

## เกณฑ์เปรียบเทียบ

เอกสารผลิตภัณฑ์ของ Seequent อธิบาย PLAXIS 3D ว่ารองรับการวิเคราะห์การเคลื่อนตัว stress และ safety ด้วย constitutive models และขั้นตอนก่อสร้าง โดยความสามารถเกี่ยวกับ flow, consolidation, creep และ dynamics ขึ้นกับชุดผลิตภัณฑ์ ดู [PLAXIS 3D](https://www.seequent.com/products-solutions/plaxis-3d/) และ [Product plans](https://www.seequent.com/products-solutions/plaxis-3d/product-plans/) (ตรวจ 28 พฤศจิกายน 2026)

คู่มือที่ใช้ตรวจนิยามในรอบนี้คือ **PLAXIS 3D 2025.1** จากลิงก์ทางการ ไม่ได้อ้างว่าทุก installation ใช้ build นี้: [Reference Manual](https://files.seequent.com/PLAXIS/Manuals/PLAXIS_3D/English/PLAXIS_3D_2_Reference%20Manual.pdf), [Material Models Manual](https://files.seequent.com/PLAXIS/Manuals/PLAXIS_3D/English/PLAXIS_3D_3_Material%20Models%20Manual.pdf), [หน้ารวมคู่มือทางการ](https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0107989)

ตรวจ formulation เพิ่มจาก **Scientific Manual PLAXIS 3D 2026.1** (ระบุปรับปรุง 30 กันยายน 2026): §6.4.1 หน้า 44–45 อธิบาย soil element แบบ **10-node tetrahedron** ที่ประมาณการเคลื่อนตัวอันดับสอง โปรแกรมนี้เพิ่ม **Tet10 สิบโหนด อันดับสอง** เป็นค่าเริ่มต้น พร้อม integration สี่จุดและ stress/strain ที่แต่ละจุด โดยยังเลือก Tet4 สี่โหนด อันดับหนึ่งเพื่อเทียบได้ การใช้ element class เดียวกันยังไม่ยืนยันว่า constitutive models, nonlinear solver, load history หรือผลวิเคราะห์ทั้งหมดตรงกับ PLAXIS ดู [Scientific Manual §6.4.1–6.4.3](https://files.seequent.com/PLAXIS/Manuals/PLAXIS_3D/English/PLAXIS_3D_4_Scientific%20Manual.pdf#page=44)

## แผนที่ความสามารถ

| หัวข้อ | ขอบเขตของโปรแกรมรุ่นนี้ | สิ่งที่ยังต้องมีเพื่อวิเคราะห์ได้ใกล้ PLAXIS มากขึ้น |
|---|---|---|
| Geometry / ชั้นดิน | รูปตัดลาด S6006 แบบพารามิเตอร์และชั้นดินแนวนอน; ขอบเขต layer เป็นค่าทดลองที่แก้ได้ | ผิวชั้นดินจาก borehole หลายจุด, geometry สำรวจ 3D, รูปทรงซับซ้อน/CAD |
| วัสดุหลายชนิด | ผูก E′, ν′ และน้ำหนักดินกับ element ตามชั้นจริงในแบบจำลอง | การสอบเทียบ stiffness/strength และ material uncertainty ของโครงการ |
| Constitutive law | Linear elastic ของแต่ละวัสดุ; คัดกรอง Mohr–Coulomb หลังวิเคราะห์เฉพาะวัสดุ effective | Elastoplastic Mohr–Coulomb, Hardening Soil/HSsmall, stress history, softening/creep |
| Drainage / ฐานกำลัง | แยก effective utilization กับตัวชี้ τmax/su หลังแก้ elastic; การจับคู่ c ต้นฉบับเป็น su ระบุว่าเป็นสมมติฐาน | Undrained A/B/C ที่แก้ stress และ excess pore pressure อย่างสอดคล้อง |
| Initial conditions | Gravity equilibrium กับระดับน้ำที่กำหนดเป็นสภาวะอ้างอิง | ประวัติ initial stress, OCR/POP และวิธีตั้งค่า K₀/field stress ที่ตรวจ equilibrium แล้ว |
| Mesh | Tet10 สิบโหนด อันดับสองเป็นค่าเริ่มต้น; Tet4 ยังเลือกได้; วัสดุผูกกับ mesh ตาม interface | Mesh/domain convergence ของแต่ละโครงการ และการเทียบผลกับ native PLAXIS model |
| Phases | กรณีน้ำและตัวคูณโหลด/หินแยกกัน พร้อมอ้าง parent เพื่อแสดงผลต่าง | การเปิด/ปิดกลุ่มดินและโครงสร้าง, excavation/fill และการส่งต่อ plastic history |
| น้ำและ pore pressure | Hydrostatic head ที่กำหนดภายใน และแรงน้ำที่ผิวภายนอก | Steady/transient seepage, retention curve, coupled consolidation |
| kx/ky/kz, K₀, ψ | มีค่าทดลองและที่มารายช่องเพื่อเตรียมข้อมูล; ระบุว่าไม่ใช้ใน solver | Flow equation, initial-stress procedure และ plastic flow rule ที่ใช้ค่าเหล่านี้จริง |
| ผลลัพธ์ | การเคลื่อนตัว stress/strain และ pore pressure จากแบบจำลองที่ใช้; ตรวจ residual และข้อมูลที่ผูกกับผล | ผลที่สอบเทียบกับสนาม/โปรแกรมอิสระ, postprocessing ของ constitutive model ขั้นสูง |
| Safety / FS | แสดง FS ที่เอกสารเดิมรายงานพร้อมหลักฐาน; local utilization แยกความหมายชัดเจน | Strength-reduction analysis และการยืนยัน failure mechanism/global FS |
| Soil–structure interaction | หินตามลาดเป็น equivalent surface weight; ไม่มี solid riprap/plate/interface โดยอัตโนมัติ | Plate/beam/pile/geogrid, contact/interface และ structural checks |
| Automation / audit | ชุดข้อมูลเริ่มต้น แก้ค่า รันหลายกรณี ส่งออกข้อมูลและรายงานพร้อมที่มา | เทียบ benchmark หลายแบบและ native model ของผู้ออกแบบก่อนนำไปแทน workflow ออกแบบ |

Mohr–Coulomb ในคู่มือ PLAXIS เป็น constitutive model แบบ elastic–plastic; การคำนวณอัตราส่วน stress/strength หลังแก้สมการยืดหยุ่นยังไม่ใช่การใช้ model นั้น ส่วน safety calculation ใช้กระบวนการลดกำลังและติดตามพฤติกรรมของระบบ จึงไม่ควรเรียกผล elastic utilization ว่า FS ดู Material Models Manual บท 3 และ Reference Manual §7.5.5 ที่ลิงก์ด้านบน

## แนวทางใช้สาธิตกับผู้ออกแบบ

1. เริ่มจากภาพชั้นดินและเปิดตารางวัสดุ ให้เห็นทันทีว่าช่องไหนอ่านจากต้นฉบับและช่องไหนเป็นสมมติฐาน
2. เปลี่ยน E′ ของชั้นใดชั้นหนึ่งแล้วรันใหม่ เพื่อแสดงว่าพารามิเตอร์มีผลต่อ stiffness ในการคำนวณจริง
3. เปลี่ยนระดับน้ำหรือตัวคูณโหลดของหนึ่งกรณี เปรียบเทียบ displacement/stress และอธิบายว่าเป็น equilibrium ที่กำหนดใหม่
4. เปิดกรณี clay source แล้วชี้ว่า effective utilization เป็น N/A และ τmax/su เป็นตัวชี้แยกที่ยังมีสมมติฐานในการจับคู่ c เป็น su ส่วน effective trial เป็นค่าทดลองอีกชุดหนึ่ง
5. ตรวจ residual, ผลกระทบ mesh/ขอบเขต และส่งออกรายงานที่เก็บข้อมูลชุดเดียวกับผล

โปรแกรมไม่แสดงเปอร์เซ็นต์ความเหมือนหรือความแม่นยำเทียบ PLAXIS เพราะยังไม่มีการเทียบ native project ด้วยสมมติฐาน เมช constitutive law และ boundary conditions ที่ตรงกัน การผ่าน unit tests ยืนยันการทำงานตามสัญญาของโปรแกรมในกรณีที่ทดสอบ แต่ยังไม่ใช่การรับรองแบบโครงการ
