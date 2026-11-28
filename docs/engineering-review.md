# Engineering review — GeoFlow 0.1

## จุดประสงค์และขอบเขตการยืนยัน

GeoFlow ลดขั้นตอนการเตรียมกรณี ปรับค่าดินที่กำหนด สั่งคำนวณ และรวบรวมผลจาก PLAXIS 2D บนโมเดลแม่แบบที่วิศวกรตรวจไว้ การออกแบบสภาพดิน รูปทรง แรงกระทำ น้ำใต้ดิน ขอบเขต mesh และ staged construction ยังคงอยู่ในแม่แบบ

**ขอบเขตหลักฐานใน repository:** ทดสอบ logic และ API adapter ด้วย fake objects/fixtures ที่ควบคุมค่าได้ การทดสอบกับ PLAXIS จริงยังไม่ได้ทำในสภาพแวดล้อมพัฒนา ผล automated tests จึงไม่ใช่ผล benchmark ของ solver หรือใบรับรองความถูกต้องของแบบจำลอง

## ประเด็นที่ต้องตรวจแบบหยุดเมื่อไม่ผ่าน

| ความเสี่ยง | พฤติกรรมที่กำหนด |
| --- | --- |
| จับคู่ material/phase ผิด | ใช้ exact `Identification`; ชื่อซ้ำหรือไม่พบต้องหยุดกรณีนั้น |
| ใช้ model/units ผิด | ตรวจว่าเป็น PLAXIS 2D, m/kN และ material ที่ปรับเป็น drained Mohr-Coulomb; อ่านค่าไม่ได้ต้องหยุด |
| ใช้ค่าสิ้น phase แทน peak dynamics | Service รองรับ Plastic, Consolidation และ Fully coupled flow-deformation; ปฏิเสธ Dynamic/Dynamics และชนิดอื่นที่ไม่รองรับ |
| ค่าที่กรอกไม่เป็นตัวเลขจริง | ปฏิเสธ bool, NaN, Infinity, numeric strings และค่าที่เกินขอบเขต manifest |
| ค่าเดิมในแม่แบบไม่เข้ากับค่าใหม่ | ตรวจ `psi` กับ `phi` และเรียก native material validation หลังตั้งค่าทั้งหก |
| เปลี่ยนค่าฐานแล้วไม่ได้คำนวณใหม่ | บังคับ recalculation ตาม API ที่รองรับและตรวจผลของแต่ละ phase; การเรียก no-argument calculate อย่างเดียวอาจไม่คำนวณถ้าไม่มี phase ถูก mark [S2] |
| ได้ค่าจาก phase ผิด | ระบุ Service/Safety แยกกันและตรวจว่า Safety เริ่มจาก Service ที่ระบุ |
| ค่า SRF ดูดีทั้งที่ solver ไม่สำเร็จ | ตรวจ `CalculationResult` อย่างเจาะจง; 1 หมายถึง converged, 0 ยังไม่ได้คำนวณ และ 2 unconverged [S3] |
| ใช้ Safety displacement เป็นการทรุดจริง | อ่าน Ux/Uy จาก Service เท่านั้น; Safety ใช้ค่า strength reduction สำหรับทบทวน [S5] |
| ข้อมูล Output ว่างหรือผิดรูปแบบ | หยุดกรณีและบันทึก `null`; ไม่มีการแทนด้วย 0 หรือผลจากกรณีก่อน |
| เขียนทับแม่แบบ | เปิดต้นทางแล้ว save เป็น path กรณีใหม่ก่อนปรับค่า; ไม่ save กลับต้นทาง |
| นำผลเก่ามาแสดงกับข้อมูลใหม่ | ตรวจ manifest hash และชุด case IDs; เปลี่ยน input แล้วผลต้อง stale |
| สถานะ completed ถูกตีความว่าอนุมัติ | แสดง completed เป็นสถานะงานคำนวณ ส่วนข้อสรุปเชิงวิศวกรรมยังต้อง review |

ขอบเขต numeric validation เป็นขอบเขตที่แอปรองรับ เช่น `0 <= phi < 50` และ `0 <= nu < 0.49` ไม่ใช่คำแนะนำค่าดินสากลหรือการรับรองว่าพารามิเตอร์ใดเหมาะกับชั้นดินจริง

## ความหมายของค่าที่รายงาน

### Service displacement

PLAXIS Output ให้ดึงผล Ux/Uy ของ soil nodes ผ่าน `getresults` ได้ [S4] สำหรับ GeoFlow รุ่นแรก:

```text
settlement_mm = max(0, -min(service_Uy)) * 1000
lateral_mm = max(abs(service_Ux)) * 1000
```

ค่าคือ maximum ระหว่าง soil nodes ณ สิ้นสุด phase ที่เลือก ไม่มีการคัดเฉพาะ foundation footprint หรือจุดตรวจวัด และไม่ใช่ envelope ตลอดประวัติเวลา จึงไม่ควรใช้แทนการทรุดตัวของโครงสร้างเฉพาะจุดหรือ peak dynamics โดยไม่ได้ตรวจข้อมูลเพิ่มเติม รุ่นแรกปฏิเสธ Dynamic/Dynamics phases

`Uy` มีเครื่องหมายตามระบบแกนของ PLAXIS: negative vertical displacement เป็นการเคลื่อนลง สูตรรายงานเฉพาะการทรุดลงและไม่รายงาน heave เป็น settlement การอ้างอิง deformation รวมถึง reset displacement ที่ phase ต่าง ๆ สืบทอดจาก template ดังนั้นชื่อ phase อย่างเดียวไม่ได้อธิบายฐานอ้างอิงของ displacement ทั้งหมด

### Safety strength reduction

ใน Safety calculation ผู้ผลิตลด strength parameters จนพัฒนากลไกวิบัติ ค่า reached ΣMsf เพียงค่าเดียวอาจยังไม่เพียงพอจะยืนยัน FoS ต้องตรวจว่า plateau/เสถียรภาพของ multiplier เกิดขึ้นพร้อมกลไกวิบัติที่เหมาะสม [S5, S6]

GeoFlow จึงใช้ชื่อ `srf_candidate` และเก็บ `review_required: true` ค่าเกิน target เป็นเพียงข้อมูลคัดกรอง ยังไม่มีสถานะ design-pass แบบอัตโนมัติ การตรวจที่วิศวกรต้องใช้กับแต่ละแบบรวมถึง:

- ดูแนวโน้ม ΣMsf เทียบ displacement/ขั้นคำนวณและความเพียงพอของจำนวน steps
- ตรวจว่าตำแหน่ง/รูปแบบ failure mechanism เป็นกลไกที่ต้องการประเมิน
- ตรวจ sensitivity ต่อ mesh และขอบเขตโมเดลตามความเหมาะสมของงาน
- ยืนยันการใช้ groundwater, drainage, interfaces และค่ากำลังต้านทานที่ตรงกับกรณีออกแบบ

ขั้นตอนนี้จำเป็นเพราะการเปลี่ยนตัวเลขพารามิเตอร์ให้ถูกต้องไม่เท่ากับการยืนยันว่าคำตอบของโจทย์ออกแบบถูกต้อง

## ผลของการปรับค่าจากแม่แบบ

พารามิเตอร์ที่แก้คือ `ERef`, `cRef`, `phi`, `nu`, `gammaUnsat`, `gammaSat` ค่าดังกล่าวมีหน่วยและความหมายตาม Mohr-Coulomb model [S1]

ค่าที่ไม่เปลี่ยน เช่น dilatancy `psi`, residual properties, material assignments, strength-reduction exclusions, interface settings, initial stress method และการ reset displacement ยังเป็นค่าของแม่แบบ วิศวกรต้องตรวจว่าการคงค่าดังกล่าวสอดคล้องกับ parameter study ที่กำลังทำ Native `validate` ตรวจข้อกำหนดเชิงตัวเลขของ material แต่ไม่สามารถยืนยันความเหมาะสมของ site model ทั้งหมดได้ [S7]

## การบันทึกและติดตามข้อมูล

Manifest hash ใช้ตรวจว่า input ที่แสดงและผลที่นำเข้าเป็น configuration เดียวกัน มันไม่ได้พิสูจน์ว่าไฟล์ result มาจาก solver จริงหรือไม่ได้ถูกผู้ใช้แก้ไข

`template_sha256` ระบุไฟล์ `.p2dx` ต้นทางเท่านั้น การระบุ software version, native result folders/sidecars และหลักฐานการตรวจแบบครบชุดต้องเก็บเพิ่มในระบบเอกสารโครงการ เมื่อต้องส่งต่อโมเดล ให้ส่ง native project พร้อมไฟล์ประกอบที่ PLAXIS ต้องใช้ ไม่ใช่เฉพาะ JSON summary

การรันหลายกรณีควรเก็บ source template แยกจาก output directory และใช้ revision ที่ระบุชัด การเปิด template ผ่าน API ใช้ PLAXIS Input session ปัจจุบัน ดังนั้นควร save งานที่เปิดอยู่ก่อน inspect/run

## การตรวจรับ adapter บนเครื่องที่มี PLAXIS

ให้ใช้โมเดลทดสอบขนาดเล็กที่ทีมเข้าใจพฤติกรรมและมีผล manual reference อยู่แล้ว แล้วบันทึกข้อมูลต่อไปนี้ในการทดสอบครั้งแรกของแต่ละ PLAXIS version:

| รายการ | หลักฐานที่เก็บ |
| --- | --- |
| Environment | รุ่น PLAXIS, Python interpreter, Remote Scripting setting และ units |
| Template | native file revision/hash, material และ phase identifications |
| Baseline | manual run และ automated run ใช้ input/material/stage settings เดียวกัน |
| การปรับค่าครบ | ตรวจ material dialog หรือ native echo หลัง runner ตั้งค่าทั้งหก |
| Physical result | Ux/Uy ของ Service ตรงกับผล manual ใน tolerance ที่กำหนดและมีเหตุผล |
| Safety result | reached multiplier ตรงกัน และวิศวกรตรวจ convergence/failure mechanism |
| Failure path | ชื่อ phase ไม่พบ, material ไม่รองรับ และ calculation failure แสดง failure โดยไม่มีตัวเลขที่แต่งขึ้น |
| Preservation | ต้นฉบับ template ไม่ถูกเขียนทับ และเปิดสำเนาผลแต่ละ case ได้ |

ถ้า API/property ไม่ตรงกับรุ่นที่ติดตั้ง ให้แก้ adapter และ tests ตามเอกสาร Scripting reference ของรุ่นนั้นก่อนใช้งานต่อ หลีกเลี่ยงการรับค่า default เพื่อให้ script วิ่งผ่านโดยไม่ทราบความหมาย

เอกสาร native `validate(material, "errors")` ระบุคำสั่งแต่ไม่ได้กำหนดรูปแบบ no-error response ครบทุกเวอร์ชัน รุ่นแรกยอมรับเฉพาะ filtered feedback ที่ว่างและหยุดเมื่อได้ค่าที่ไม่รู้จัก การปรับให้รองรับรูปแบบคำตอบอื่นต้องอาศัยหลักฐานจาก PLAXIS รุ่นจริง ไม่ควรตีความข้อความใด ๆ เป็นความสำเร็จด้วยการเดา

## เอกสารผู้ผลิตที่ใช้ประกอบ

- **[S1]** [Application of commands: echo](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0108707) — ชื่อ material properties และ Phase properties ที่อ่านผ่าน scripting
- **[S2]** [Closing PLAXIS after your calculation is finished](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0109399) — `s_i.open`, `g_i.calculate(True)`, `g_i.save` และความต่างของการคำนวณ phase ที่ถูก mark กับ force recalculation
- **[S3]** [How to handle a calculation state with Python scripting](https://bentleysystems.service-now.com/community/en?id=kb_article_view&sysparm_article=KB0049695) — ความหมายของ `CalculationResult` และข้อความตอบกลับจาก calculate
- **[S4]** [Output scripting example: get heave of excavation bottom](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0108979) — การอ่าน soil-node displacement จาก Output และการเลือก node ตามตำแหน่ง
- **[S5]** [Safety analysis and displacements](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0110027) — ความหมายและข้อจำกัดของ displacement จาก Safety analysis
- **[S6]** [Generate a SumMsf vs. Displacement curve using Python in PLAXIS](https://bentleysystems.service-now.com/community?id=kb_article_view&sysparm_article=KB0050025) — การใช้ plateau ของ ΣMsf และ displacement ตีความ factor of safety
- **[S7]** [How to validate a material via the GUI and command line](https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0108883) — native material validation รวม errors/warnings
- **[S8]** [Using PLAXIS Remote scripting with the Python wrapper](https://bentleysystems.service-now.com/community?id=kb_article&sysparm_article=KB0108870) — Input/Output servers และ Python wrapper

เอกสารบางหน้าอ้างอิงหลายรุ่น ต้องตรวจ Help > Scripting reference/Commands reference ของรุ่นที่ติดตั้งควบคู่ด้วย
