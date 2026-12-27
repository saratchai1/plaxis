# GeoFlow Wall Studio · v8 beta (Rounds 37–46)

## ทดลองกรณีนวนคร

ใช้สภาพแวดล้อม Python และ Node ของโครงการ เปิด virtual environment แล้วรัน `npm run dev` จากโฟลเดอร์โครงการ เปิด http://127.0.0.1:3000/wall.html บนเครื่องเดียวกัน

1. เลือกภาษา ลากแก้หน้าตัดหรือกรอกมิติ ตรวจชั้นดินกับตาราง BH-3 หรือส่งออกตัวอย่าง CSV แล้วแก้ค่าและนำกลับเข้า
2. ลองพิมพ์ “สร้างกำแพงกันน้ำสูง 1.70 เมตร ใช้ข้อมูลดิน BH-3 นวนคร วิเคราะห์น้ำท่วม 4 เดือน แล้วเปรียบเทียบฐานกว้าง 1.30, 1.50 และ 1.80 เมตร” ตรวจร่างก่อนนำไปใช้ ผู้ช่วยแปลคำสั่งตามรูปแบบที่รองรับในเครื่อง คำแนะนำจากข้อความที่คล้ายกันไม่มีสิทธิ์แก้โมเดล
3. ตรวจช่วงก่อสร้าง ระดับน้ำทั้งสองด้าน แรงกด และเวลาทุกช่วง คำสั่งระยะน้ำท่วมใช้ 30 วันต่อเดือนและแทนช่วงหลังขึ้นน้ำด้วยช่วงคงระดับ ตัวอย่างสมมติระดับน้ำภายนอก 1.40 ม. เหนือผิวดิน ต้องตรวจระดับอ้างอิงก่อนใช้กับ +5.20 ม.รทก. ค่าดินบางส่วนเป็นค่าประมาณ
4. สั่งเปรียบเทียบ เลื่อนเวลา ดูแรงในกำแพงและสนามผลลัพธ์ แล้วทดสอบความไวของแบบฐานแยกตาม Mesh และเวลา การแก้ข้อมูลทำให้ผลเก่าใช้ต่อไม่ได้
5. เก็บ JSON ของแบบและหลักฐาน CSV ประวัติผล Excel และพิมพ์เป็น PDF ใช้ข้อมูลนำเข้าและผลแต่ละขั้นตรวจสอบย้อนหลัง เก็บไฟล์ก่อนออกจากหน้า

## Reproduction and interpretation

Run `npm run test:full`, `npm run verify:cross`, `npm run benchmark:v7` (GeoFEM-Bench a67ea12, GEOFEM_BENCH set) and `npm run verify:wall` (Chromium on PATH, Python browser and workbook dependencies, local development server started by test). Browser artifacts go to runs/wall-studio. Reproduce the reduction study with `python -m crossv6.wall37`. Keep the preview on loopback.

The local POST /api/wall accepts a model envelope with SI flood_wall inputs. Interactive bounds include 12 layers, 16 stages, 32 steps per stage, 480 estimated cells (160 with search), 16000 cell-steps and a 45 s solver budget. POST /api/wall-export assembles workbook data. See scripts/wall-api.mjs and web/wall-default.json.

x right, y up, layer depths positive down. Length m, pressure and modulus Pa, time s, unit weight N/m³, conductivity m/s, angles degrees. Forces per metre out of plane. Settlement is positive down, averaged over base nodes. Exterior surcharge acts on soil and heel cover after initialization. bottomHead is excess head in m relative to grade, null seals the base. Two specified endpoints ramp. Darcy vectors use centroid gradients in saturated Q4 cells. No moving water table.

| Width (m) | Peak absolute crest motion (mm) | Peak settlement (mm) | Peak uplift (kN/m) |
|---:|---:|---:|---:|
| 1.30 | 19.008 | 4.840 | 9.132 |
| 1.50 | 17.017 | 5.406 | 11.271 |
| 1.80 | 15.333 | 5.992 | 14.920 |

Stage-end sensitivity for crest, settlement and uplift respectively was 0.684%, 0.387%, 0.339% under time refinement and 14.233%, 8.756%, 11.670% under mesh refinement (104 to 312 cells). The 1% mesh criterion fails. A smaller crest displacement alone cannot select a design.

## Engineering limits

* Strength reduction freezes pressure. Accepted steps use the incremental plastic measure hypot(Δεxxᵖ − Δεyyᵖ, Δγxyᵖ) at four Gauss points per cell. Check edge-connected zones from base to surface at half, nominal and double thresholds. Rejected iterations are excluded. Motion classification and loss of stiffness are diagnostic.
* The symmetric tangent uses sparse lowest algebraic modes above 600 mechanical DOFs, capped at 4800. The 1120-cell sparse check reached reduction 1.5 only. Static lower endpoints changed from 9.582 to 9.609 with sealed domain extension and to 5.605 and 3.855 with refinement. The service trigger near 2.734 is distinct from collapse. No verified connected mechanism or converged global factor. globalFS stays null and designApproval false.
* Material substeps (1–8) start from committed history. Layered HS service calculations require admissible initialization and zero dilation. Nonlinear HS reduction is unsupported. The same-site CU MAE of 3.296 kPa exceeds 3 kPa. Prandtl Track B error of 1.83% exceeds 1% despite the grader score.
* Development replay passed 54/54 extraction cases. Track A/B scores 0.991933 and 0.986620 describe benchmark scoring. They do not measure accuracy against the original PLAXIS wall. Independent cross-check maximum difference was 1.35532e-5 m for its own fixture.

ผลนี้ใช้เพื่อพัฒนาและตรวจสอบซอฟต์แวร์เท่านั้น ยังไม่ยืนยันผล PLAXIS นวนครหรือรับรองความปลอดภัยของโครงสร้าง

## Round 47

See [graded wall study](../docs/V8_ROUND47.md) for the offline flood_wall mesh.grading option, prescribed static strength check and CU development results. Integer faces and below counts each range from 2 to 64. Grading excludes splits and extension. The graded limit is 9800 bounding cells and 150000 active cell-steps. The original browser budgets and global FS guard remain in force.

## Round 48

[Wall mechanism study](../docs/V8_ROUND48.md) documents interface resultants, normalized modal work and persistence of plastic zones across accepted reduction increments. The independent ordinary-slices check has a restricted circle family. Global FS and design approval remain unavailable.

## Round 49

[Continuation and noncircular surface study](../docs/V8_ROUND49.md) describes the offline secant plane corrector, alternative contact iteration, Spencer and Morgenstern–Price checks. The study never authorizes a design or publishes a global factor.

## Round 50

[Cutoff and corner study](../docs/V8_ROUND50.md) documents optional MC tensileStrength in Pa, mesh.grading.refine and the offline continuation screen. The wall static envelope excludes the cutoff. Global FS remains unresolved.

## Round 51

[Under-base resolution and crack pressure](../docs/V8_ROUND51.md) covers offline relative beam coordinates, motion checks and prescribed hydrostatic crack loads. The public mesh limit remains unchanged.

## Round 52

[Corner grading and flooded slit diagnostics](../docs/V8_ROUND52.md) covers the optional tip flag on graded wall splits and offline Python controls for a prescribed crack, guarded Newton directions and a rocking screen. Global FS remains unresolved.

## Round 53

[Corner stabilization and static reserve](V8_ROUND53.md) documents the optional offline gradient penalty, its length sensitivity and the independent check at 6.717. The default wall model is unchanged. Global FS remains unverified.

## Round 54

[Contact integration and arc continuation](V8_ROUND54.md) covers offline quadrature, cutoff and length sensitivity, static pressure controls and the unconfirmed failure mechanism. No design approval.

## Round 55

[Interface seepage and service recovery](V8_ROUND55.md) covers the optional line conductance, energy check, accepted time grids and drift-limited arc. Global FS remains unverified.

## Round 56

[Moving mesh and rotating contact](V8_ROUND56.md) documents the one-way pressure replay, rigid footing and fixed-geometry equilibrium controls. Research only. Global FS remains unverified.

## Round 57

[Finite footing projection and two-way service flow](V8_ROUND57.md)
covers moving contact, step refinement and configuration-specific static checks.
Use for numerical investigation only. Global FS remains unresolved.

## Round 58

[Corner transfer, nested regridding and plastic shear](V8_ROUND58.md)
describes the updated-geometry arc, state replay and static controls.
The research results do not establish global FS.

## Round 59

[Corrector recovery and rotating flood loads](V8_ROUND59.md)
