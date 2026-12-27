"""Thai wall study with station-specific comparisons and shear maps."""

import numpy as np

from crossv6.report51 import fmt, table


def field(root, name):
    source = root / f"{name}-shear.npy"
    if not source.exists():
        return "<p>ข้อมูลหลัง F 4 ไม่ครบ</p>"
    rate = np.load(source).max(axis=0)
    with np.load(root / f"{name}-end.npz") as z:
        cells = z["updated"][z["cells"]]
        u = z["u"]

    def path(points):
        return (
            "M"
            + " ".join(f"{307 + 129 * x:.2f},{32 - 129 * y:.2f}" for x, y in points)
            + "Z"
        )

    palette = ["#d9eaed", "#84bcbc", "#21848b", "#efae48", "#c25124", "#762b4b"]
    bodies = []
    for points, value in zip(cells, rate, strict=True):
        if (
            points[:, 0].max() < -2.4
            or points[:, 0].min() > 2.7
            or points[:, 1].max() < -2.1
        ):
            continue
        color = palette[
            np.searchsorted([0.01, 0.02, 0.04, 0.1, 0.3], value, side="right")
        ]
        bodies.append(
            f'<path d="{path(points)}" fill="{color}" stroke="#17344e" stroke-width=".22"/>'
        )
    c, s = np.cos(u[-1]), np.sin(u[-1])
    wall = path(
        np.array([[0, 0], [1.3, 0], [1.3, 0.7], [0, 0.7]]) @ np.array([[c, s], [-s, c]])
        + u[-3:-1]
        - [0, 0.7]
    )
    key = "".join(
        f'<rect x="{15 + i * 108}" y="312" width="18" height="14" fill="{color}"/><text x="{40 + i * 108}" y="325" font-size="14">{tag}</text>'
        for i, (tag, color) in enumerate(
            zip(
                ["&lt; 1%", "1–2%", "2–4%", "4–10%", "10–30%", "≥ 30%"],
                palette,
                strict=True,
            )
        )
    )
    return f"""<svg viewBox="0 0 650 340" role="img" aria-label="แผนที่อัตราการเสียรูปเฉือนร่วม"><rect width="650" height="340" fill="#f0f5f8"/>{"".join(bodies)}<path d="{wall}" fill="#193954" fill-opacity=".15" stroke="#193954" stroke-width="2"/><path d="M30 16v5h129v-5" fill="none" stroke="#16334b"/><text x="75" y="15" font-size="13">1 m</text><rect y="300" width="650" height="40" fill="white"/>{key}</svg>"""


def margin(x):
    return "—" if x["feasible"] is None else fmt(x["dualPa"], 0.001)


def export(data, root):
    cases = data["cases"]
    loads = []
    paths = []
    sensitivity = []
    checks = []
    for n, c in cases.items():
        r = c["last"]
        a = c["checks"]
        paths.append(
            [
                n,
                fmt(r["factor"]),
                fmt(r["crestUx"], 1000),
                fmt(c["firstFull"]),
                r["loadedRemapped"],
                r["outside"],
                fmt(a["end"]["peakLoadedSlip"], 1000),
                c["stop"],
            ]
        )
        checks.append(
            [
                n,
                margin(a["crossed"][1]),
                margin(a["service"]["checks"][1]),
                margin(a["2.5"]["checks"][1]) if "2.5" in a else "—",
                margin(a["4.0"]["checks"][1]) if "4.0" in a else "—",
                *[margin(x) for x in a["end"]["checks"][1:]],
            ]
        )
        if "meshPct" in c:
            f = c["fixed"]
            loads.append(
                [
                    n,
                    *[
                        fmt(x, 1000)
                        for x in [
                            c["service"]["crestUx"],
                            c["toe"],
                            c["baseSoil"],
                            c["soil"],
                        ]
                    ],
                    fmt(f["peakPressureDifferencePa"]),
                    f"{c['balance']:.1e}",
                ]
            )
            for tag, key in [("Mesh", "meshPct"), ("ก้าว", "stepPct")]:
                v = c[key]
                high = {k: x for k, x in v.items() if float(k) > 2.5}
                peak = max(high, key=high.get) if high else None
                sensitivity.append(
                    [
                        n,
                        tag,
                        *[fmt(v.get(str(k))) for k in [3.0, 3.5, 4.0, 4.5]],
                        fmt(high.get(peak)),
                        peak or "—",
                    ]
                )
    n = "L6T0"
    e = cases[n]["checks"]
    conn = e.get("persistentKinematics")
    status = " / ".join("เชื่อม" if v else "ขาด" for v in conn) if conn else "ข้อมูลไม่ครบ"
    band = e.get("bands", [{}, {}, {"links": []}])[2]["links"]
    extent = ""
    if band:
        x, y, _, _ = band[0]["bounds"]
        extent = f" ที่ 4% กลุ่มเซลล์เชื่อมต่อที่ใหญ่ที่สุดบนพิกัดเริ่มต้นไปถึง x = {x:.2f} ม. และลึก {abs(y):.2f} ม."
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow 57 • นวนคร</title><style>
body{{font:16px/1.48 Arial,sans-serif;color:#12324b;max-width:920px;padding:14px;margin:auto}}
header{{font-weight:bold;color:#00746e;border-top:5px solid;padding-top:9px;letter-spacing:1px}}
h1,h2,p{{margin:.6em 0}}h1{{font-size:1.7em}}h2{{font-size:1.23em}}
div{{overflow:auto}}table{{width:100%;border-collapse:collapse;font-size:.89em;font-variant-numeric:tabular-nums}}
td,th{{white-space:nowrap;padding:6px;text-align:right}}td:first-child,th:first-child{{text-align:left}}
th{{background:#143953;color:white}}tr:nth-child(even){{background:#e9f3f4}}
aside{{padding:12px;border-left:4px solid #c25124;background:#fff1df}}a{{color:#006469}}svg{{display:block;width:100%}}
section{{break-before:page;margin-top:28px}}
@media print{{body{{font-size:13px;padding:0}}td,th{{padding:5px}}section{{margin:0}}div{{overflow:visible}}}}
</style><header>GEOFLOW  /  57  •  01</header>
<h1>นวนคร · เมื่อดินเคลื่อนตัวและน้ำไหลผ่านแนวฐาน</h1>
<p>แบบจำลองใช้ฐานแข็งกว้าง 1.30 ม. ระดับดินสมมติ +3.80 ม.รทก. รับน้ำภายนอกที่ +5.20 ม.รทก. เป็นเวลา 120 วันหลังเพิ่มระดับน้ำหนึ่งวัน คำนวณแรงดันน้ำและการเสียรูปพร้อมกัน แล้วตรึงแรงดันน้ำระหว่างลดกำลังดิน</p>
<h2>การเคลื่อนตัวแนวราบวันที่ 211 (มม.)</h2>
{table(["กรณี", "ยอด", "ปลายฐานซ้าย", "ดินใต้ฐาน", "ดินทั้งโดเมน", "Δp สูงสุด Pa", "ผลต่างน้ำ ม²"], loads)}
<p>L5 และ L6 เป็นระดับ Mesh ส่วน T0 ปิดการไหลตามแนวสัมผัส และ T1e-08 กำหนดค่าส่งผ่านน้ำ 10⁻⁸ ม²/วินาที ค่าลบไปทางซ้าย คอลัมน์ดินเลือกจุดที่มีขนาดการเคลื่อนตัวมากที่สุดในแต่ละบริเวณ</p>
<p>Δp เทียบกับการตรึงเมทริกซ์การไหลบนรูปทรงแรก คอลัมน์ท้ายเป็นผลต่างสะสมระหว่างปริมาตรที่เก็บกับน้ำเข้าออกสุทธิต่อความยาวหนึ่งเมตร</p>
<aside><a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">งานวิจัยนวนคร</a> รายงานการเคลื่อนตัวแนวราบ 27.8 มม. ยังจับคู่ตำแหน่งและจุดอ้างอิงเริ่มต้นกับแบบจำลองนี้ไม่ได้ จึงไม่คำนวณเปอร์เซ็นต์ความผิดพลาดจากค่าดังกล่าว</aside>
<h2>ความไวของการเคลื่อนยอดกำแพง (%)</h2>
{table(["กรณี", "เปลี่ยน", "F 3", "F 3.5", "F 4", "F 4.5", "สูงสุด", "ที่ F"], sensitivity)}
<p>เปรียบเทียบ L5 กับ L6 และก้าว 0.125 กับ 0.0625 บน L6 หลัง F 2.5 ใช้ผลละเอียดกว่าเป็นตัวหาร ค่าสูงสุดมาจากทุกก้าวร่วมหลัง F 2.5 เท่านั้น ขีดหมายถึงไม่มีคู่เทียบ</p>
<section><header>GEOFLOW  /  57  •  02</header><h1>การเลื่อนฐานและกลไกการเสียรูป</h1>
{table(["กรณี", "F ท้าย", "ยอด มม.", "F เต็ม", "ย้ายช่วง", "พ้นฐาน", "ไถล มม.", "หยุด"], paths)}
<p>half ลดขนาดก้าวหลัง F 2.5 เท่านั้น F เต็มคือก้าวแรกที่แรงเสียดทานสุทธิถึงขีดจำกัด นับจุดรับแรงที่ย้ายช่วง และจุดทั้งหมดที่พ้นฐานจาก 192 จุด ไถลแสดงตัวแปรไถลสูงสุดเฉพาะจุดรับแรง ณ ก้าวสุดท้าย</p>
<p>drift หยุดเมื่อยอดเคลื่อนเกิน 260 มม. cap หยุดที่ 4.75 และ reduction หยุดเมื่อก้าวย่อยยังแก้สมดุลไม่ได้</p>
<h2>การเสียรูปเฉือนต่อหนึ่งหน่วย F ที่เกิดซ้ำ · L6T0</h2>
{field(root, n)}
<p>ใช้ค่าต่ำกว่าที่จุดเดียวกันระหว่างช่วง 2.5 ถึง 4 และ 4 ถึงก้าวสุดท้าย แล้วเลือกจุดสูงสุดในแต่ละเซลล์ บนรูปทรงปลายทาง การเชื่อมต่อจากฐานถึงผิวดินที่เกณฑ์ 1%, 2%, 4% เป็น {status} ตามลำดับ{extent}</p>
<aside>แผนที่แสดงการเปลี่ยนรูปรวมทั้งส่วนยืดหยุ่น จึงยังยืนยันแนววิบัติพลาสติกไม่ได้</aside></section>
<section><header>GEOFLOW  /  57  •  03</header><h1>การตรวจสมดุลอิสระที่ F = 6.717</h1>
{table(["กรณี", "สามเหลี่ยม", "วัน 211", "F 2.5", "F 4", "ท้าย", "ตัดแรงปรับ"], checks)}
<p>แสดงค่า dual ของส่วนเกินกำลังเฉือนในหน่วย kPa ค่าบวกชี้ว่าระบบไม่ผ่าน ค่าลบใช้เมื่อยืนยันคำตอบด้าน primal ด้วยแล้ว ขีดหมายถึงยังสรุปไม่ได้</p>
<p>สามเหลี่ยมไขว้ใช้รูปทรงเริ่มต้น คอลัมน์อื่นใช้ Q4 ตามรูปทรงที่ก้าวนั้น โดยตรึงตำแหน่งและจุดรับแรงไว้แล้วหาสนามความเค้นใหม่ที่ 6.717 คอลัมน์ท้ายตัดแรงปรับเสถียรภาพบนรูปทรงปลายทางออก</p>
<h2>เหตุผลที่ยังรายงาน Global FS ไม่ได้</h2>
<p>การตรวจสมดุลไม่บังคับประวัติการไหลพลาสติก กฎสปริงสัมผัส และข้อจำกัดแรงดึงครบเหมือนการคำนวณทีละก้าว อีกทั้งตัวคูณยังเพิ่มตามคำสั่ง การพบสนามความเค้นจึงไม่ยืนยันว่าระบบเคลื่อนไปถึงจุดนั้นได้จริง</p>
<p>การเปลี่ยนช่วงสัมผัสใช้กับด้านใต้ฐานตรงเท่านั้น ผิวข้างและแนวแรงดันน้ำใช้คู่เดิม ทางไหลอัปเดตจากรูปทรงก้าวก่อนหน้า ขณะลดกำลังดินไม่มีการระบายน้ำเพิ่มเติม</p>
<aside>ใช้เพื่อตรวจสอบการคำนวณเท่านั้น ยังไม่รับรองความปลอดภัยของกำแพงหรืออนุมัติแบบก่อสร้าง</aside></section></html>"""
    (root / "Round57.html").write_text(html, encoding="utf-8")
