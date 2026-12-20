# S6006 · วิธีตรวจเทียบผลกับ PLAXIS 3D

เครื่องมือนี้ **เปรียบเทียบผลจากสองโปรแกรม** ไม่ได้รัน PLAXIS ไม่ตีความไฟล์ PLAXIS โดยตรง และไม่ออกใบรับรองแบบ ผลสำรวจหรือพารามิเตอร์ทดลองไม่กลายเป็นค่าที่รับรองเมื่อค่าตรงกัน การใช้ Tet10 ทั้งคู่ก็ยังไม่รับประกันว่าผลจะตรงกัน

## ลำดับทดลอง

1. เริ่มจากเสาดินสี่เหลี่ยมแบบ linear elastic ไม่ใส่น้ำ ไม่ใส่น้ำหนักตัวเอง ขอบด้านข้างเป็น normal rollers ฐานยึดแน่น และลงแรงดันสม่ำเสมอที่ด้านบน สมมติให้ H=4 m, ฐาน 2×3 m, E=20,000 kPa, ν=0.30, q=20 kPa: โมดูลัสในภาวะถูกจำกัดด้านข้าง M=E(1−ν)/[(1+ν)(1−2ν)] = 26,923.0769 kPa. ผลอ้างอิง: การเคลื่อนตัวแนวดิ่งด้านบน −2.9714286 mm, ความเค้นแนวดิ่ง −20 kPa และแรงปฏิกิริยารวม +120 kN ในแกนแนวดิ่งขึ้น ค่านี้เป็นโจทย์ปิดรูป ไม่ใช่ผลจาก PLAXIS หรือผลโครงการ
2. ลองปรับ mesh อย่างน้อยสามระดับโดยคง geometry, loads และจุดวัดเดิม ตรวจทางกายภาพ (สมดุลแรงและความหมายของการเคลื่อนตัว) และรายงานการเปลี่ยนแปลงระหว่าง mesh แต่ละระดับ อย่าใช้จุดที่ความเค้นเอกฐานหรือได้คนละด้านของรอยต่อชั้นดินเป็นจุดตัดสิน
3. ต่อด้วยโจทย์เสา 2 ชั้นที่ใช้โมดูลัสและความหนาต่างกัน แต่ยังเป็น linear elastic; ค่าเคลื่อนตัวอ้างอิงที่ยอดเป็น −qΣ(Hᵢ/Mᵢ). แยกทดสอบแรงน้ำ น้ำหนักตัวเอง และ phase increment ทีละตัวก่อนเปิดทุกองค์ประกอบพร้อมกัน
4. จึงเทียบ S6006 ทีละกรณี ให้ผู้ออกแบบยืนยัน station/รูปตัด/ฐานระดับและรายการพารามิเตอร์ก่อน freeze โมเดล ใช้เฉพาะสมมติฐานที่ทั้งสองโปรแกรมทำได้แบบเดียวกัน รวมวิธี initial stress, phase history, drainage และนิยามแรงน้ำ ค่า FS ในเอกสารเดิมเป็นหลักฐานอ้างอิง ไม่อยู่ในผลเทียบนี้ ห้ามเอา local yield ratio ไปเทียบกับ global safety factor

Bentley ระบุว่า PLAXIS 3D Output มีตาราง/เส้นโค้งและ Python scripting สำหรับนำผลไปใช้ต่อ: [Bentley PLAXIS 3D product sheet](https://www.bentley.com/globalassets/content/PDS-PLAXIS-3D-LTR-EN-LR.pdf). การส่งออกขึ้นกับรุ่นและสิทธิ์ของผู้รันโปรแกรม; ตัวเปรียบเทียบนี้ไม่ต้องมี PLAXIS หรือ API key แต่ต้องมีผลอ้างอิงจริงถึงจะเทียบจริงได้

## ไฟล์เข้า 4 ชุด

ใช้ UTF-8 JSON แยกหนึ่งชุดต่อ case/phase. เก็บไฟล์มาตรฐานสองชุดที่แปลงแล้วและเก็บ export ดิบแยก ไม่ต้องเผยแพร่เอกสารหรือค่าดินจริงลง GitHub

- **model-manifest.json**: `schema: "geotechnical-model-manifest/1"`, `datum`, `caseId`, `phaseId` และ `sectionDigests` ที่มี SHA-256 ของสเปก 7 ส่วน: `geometry`, `materials`, `boundaries`, `initialState`, `loads`, `groundwater`, `stages`. เก็บไฟล์สเปกต้นฉบับและบันทึกว่าใครตรวจ settings ของทั้งสองโปรแกรมเทียบกับไฟล์สเปก
- **plan.json**: `schema: "geotechnical-comparison-plan/1"`, `mode` (`software-comparison` หรือ `synthetic-fixture`), `id`, `datum`, `caseId`, `phaseId`, `criteriaOwner`, `modelManifestSha256` (SHA-256 ของไฟล์ manifest ทั้งไฟล์), `coordinateToleranceM` (>0) และรายการ `targets`. ให้ผู้ทบทวนตกลงตำแหน่งและ tolerance ก่อนเปิดดูผล
- **candidate.json** และ **plaxis-reference.json**: ทั้งคู่ใช้ `schema: "geotechnical-comparison-output/1"`, `mode`, `datum`, `caseId`, `phaseId`, `modelManifestSha256`, `conventions` และ `run` ตามตัวอย่างด้านล่าง. `values` ใช้นิยามเดียวกับ `targets` แต่ไม่ต้องใส่ tolerance และมี `value` กับพิกัดที่ผลนั้นถูกอ่านจริง

ข้อกำหนด conventions:
```json
{
  "coordinateAxes": "X-landward/Y-up/Z-longitudinal",
  "displacementSign": "positive-along-axis",
  "stressSign": "tension-positive",
  "porePressureSign": "compression-positive",
  "reactionSign": "support-on-domain-positive-along-axis"
}
```

ตรวจแกนของโมเดลต้นทางก่อนแปลงพิกัดและเวกเตอร์ อย่าอนุมานการแปลงเพียงเพราะชื่อแกนเหมือนกัน ตรวจเครื่องหมายของแรงปฏิกิริยาและความเค้นแยกจากแรงดันน้ำ แปลง mm เป็น m ก่อนรับเข้า ระบุว่าใช้ค่า total หรือผลต่างจาก phase ใด

ตัวอย่างแถวใน `targets` (ค่า tolerance เพื่ออธิบายรูปแบบไฟล์เท่านั้น):
```json
{
  "quantity": "verticalDisplacement",
  "unit": "m",
  "basis": "phaseIncrement",
  "referencePhaseId": "unloaded",
  "sampleId": "column-top-center",
  "sampling": "node",
  "locationM": [1, 4, 1.5],
  "absoluteTolerance": 0.00005,
  "relativeTolerance": 0.02
}
```

- `quantity`: `verticalDisplacement`, `crossSectionDisplacement`, `longitudinalDisplacement` (m); `effectiveVerticalStress`, `totalVerticalStress`, `porePressure` (kPa); `verticalSupportReaction` (kN).
- `basis`: `total`, `phaseIncrement`, `referenceIncrement`. ผลต่างต้องระบุ `referencePhaseId`; total ต้องไม่ใส่.
- `sampling`: `node` เฉพาะ displacement, `stressPoint` สำหรับ stress/pressure, `interpolated` หากใช้กติกาเดียวกันและมี `samplingSpecSha256`, `supportSetResultant` สำหรับ reaction พร้อม `supportSetSha256` แทนพิกัด.
- `run`: `software`, `version`, `elementType`, `elementCount` (จำนวนเต็มบวก), `converged: true`, `convergenceEvidence` (เลขอ้างอิง log หรือคำอธิบายการตรวจ), `rawExportSha256`, `nativeModelSha256`. ชื่อของ reference ในโหมด software ต้องเป็น `PLAXIS 3D` หรือ `Bentley PLAXIS 3D`. ทั้งสองผลต้องมาจาก export คนละชุด.

## รันและอ่านผล

```sh
node scripts/compare-geotechnical-results.mjs plan.json model-manifest.json candidate.json plaxis-reference.json > comparison.json
```

- Exit **0**: ผลทุกแถวอยู่ในเกณฑ์ที่กำหนดให้ชุดนี้
- Exit **1**: สร้างรายงานได้ แต่มีผลต่างเกินเกณฑ์อย่างน้อยหนึ่งแถว
- Exit **2**: ไม่สร้างรายงาน เนื่องจากข้อมูลเข้าหรือความสอดคล้องไม่ผ่าน ให้ดูข้อความบน stderr

รายงานเก็บ SHA-256 ของไฟล์เข้าทั้งสี่ฉบับและแยกค่าต้นทาง/ค่าที่เทียบ/เกณฑ์/ส่วนต่างต่อจุด ใช้ max(absolute tolerance, relative tolerance × |reference|); เมื่อ reference เป็นศูนย์ไม่แสดงค่าร้อยละและใช้ absolute tolerance ตามที่ตั้งไว้ เครื่องมือตรวจ hash ของ manifest จากไฟล์จริง ส่วน hash ของเอกสารประกอบ, native model และ raw export เป็น metadata ที่ผู้จัดชุดต้องตรวจจากไฟล์ต้นทางเอง เครื่องมือไม่ยืนยันว่า metadata เป็นความจริงหรือเป็นไฟล์อ้างอิงที่วิศวกรอนุมัติ

ทดสอบโดยไม่ใช้ PLAXIS ด้วย `node --test tests/soil3d/geotechnical-comparison.test.mjs`. สถานะผ่านของทดสอบซอฟต์แวร์ไม่ใช่ผลว่า PLAXIS กับ S6006 คำนวณได้เท่ากัน
