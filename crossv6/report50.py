"""Offline Thai report for the Round 50 study."""

import csv
from html import escape


def export(root, s, paths):
    keys = [
        "accepted",
        "ds",
        "factor",
        "crestUx",
        "settlement",
        "cornerMaxPa",
        "exactWork",
        "frictionUse",
        "bands",
        "error",
    ]
    with (root / "paths.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["case", "trial", *keys])
        for name, path in paths.items():
            for i, t in enumerate(path, 1):
                w.writerow([name, i, *[t.get(k) for k in keys]])
    service = arc = ""
    for n, r in s["paths"].items():
        a = r["day211"]
        g = r["screen"]
        service += f"""<tr><th>{n}</th><td>{r["cells"]}</td><td>{r["mu"]}</td><td>{r["limitPa"] / 1000:.2f}</td>
        <td>{a["crestUx"] * 1000:.3f}</td><td>{a["settlement"] * 1000:.3f}</td><td>{a["cornerMaxPa"] / 1000:.3f}</td></tr>"""
        arc += f"""<tr><th>{n}</th><td>{r["accepted"]} / {r["rejected"]}</td><td>{r["last"]:.5f}</td>
        <td>{g["connected"]}</td><td>{g["nonpositive"]}</td><td>{100 * g["maxUse"]:.1f}%</td>
        <td>{len(g["events"])}</td><td>{escape(r["stop"])}</td></tr>"""
    d = s["changesPct"]["refined-finer"]["day211"]
    reduced = s["changesPct"]["refined-finer"]["factor2_5"]
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow · นวนคร · Round 50</title><style>
body{{font:15px/1.55 "Noto Sans Thai",Loma,sans-serif;color:#173448;margin:auto;max-width:930px;padding:18px}}
header{{border-top:6px solid #04776d;padding-top:12px;letter-spacing:2px;color:#04776d;font-weight:bold}}
h1,h2,p{{margin:9px 0}}h1{{font-size:1.65em}}h2{{font-size:1.14em;color:#00675e}}
aside{{background:#fff3d6;border-left:4px solid #bc7910;padding:10px}}
div{{overflow:auto}}table{{width:100%;font:inherit;font-size:.91em;border-collapse:collapse;white-space:nowrap}}
th,td{{text-align:right;padding:4px 7px;border-bottom:1px solid #dce5ea;font-variant-numeric:tabular-nums}}
th:first-child{{text-align:left}}thead{{background:#13415a;color:white}}tr:nth-child(even){{background:#edf6f6}}
@media print{{body{{font-size:12px;padding:0}}div{{overflow:visible}}}}
</style><header>GEOFLOW AI &nbsp; / &nbsp; 50 &nbsp; · &nbsp; NAVANAKORN</header>
<h1>แรงดึงที่มุมฐานและเสถียรภาพรวม</h1>
<aside>ยังไม่ยืนยัน Global FS และยังใช้รับรองการออกแบบไม่ได้ ค่า 6.717 เป็นผล PLAXIS ที่ผู้ใช้ให้ไว้สำหรับอ้างอิงเท่านั้น</aside>
<h2>01 &nbsp; วันที่ 211 หลังคงระดับน้ำ 1.40 ม. นาน 120 วัน</h2>
<div><table><thead><tr><th>กรณี</th><th>เซลล์</th><th>μ</th><th>ขีดดึง kPa</th><th>ยอด x มม.</th><th>ทรุด มม.</th><th>มุมฐาน kPa</th></tr></thead>{service}</table></div>
<p>ค่าลบของยอดคือเคลื่อนไปทางซ้าย มุมฐานแสดงความเค้นหลักมากสุดในเซลล์ด้านซ้าย แรงดึงเป็นบวก ขีดดึงทั้งสองเป็นสมมติฐานของดินชั้นบน</p>
<p>จาก refined ไป finer การทรุดต่าง {d["settlement"]:.2f}% และยอดแนวราบต่าง {d["crestUx"]:.2f}% เทียบกับ Mesh ละเอียดกว่า ที่ตัวคูณ 2.50 ความต่างเพิ่มเป็น {reduced["crestUx"]:.2f}% สำหรับยอดแนวราบ ส่วนการทรุดต่าง {reduced["settlement"]:.2f}%</p>
<h2>02 &nbsp; ลดกำลังดินและแรงเสียดทานโดยตรึงแรงดันน้ำ</h2>
<div><table><thead><tr><th>กรณี</th><th>รับ / ปฏิเสธ</th><th>ตัวคูณสุดท้าย</th><th>แถบ</th><th>งาน ≤ 0</th><th>ใช้แรงเสียดทาน</th><th>เหตุการณ์</th><th>จบ</th></tr></thead>{arc}</table></div>
<p>budget คือครบจำนวนก้าวที่ตั้งไว้ ตัวคูณปลายทางไม่ใช่ FS การลดขนาดก้าวเริ่มต้นจาก 0.08 เป็น 0.04 ในกรณี apex ทำให้ตัวคูณสุดท้ายต่าง {s["stepEndpointPct"]:.3f}%</p>
<p>แถบและงานนับจำนวนก้าวที่พบแถบเฉือนต่อเนื่องครบสามเกณฑ์และจำนวนก้าวที่ค่าเฉพาะต่ำสุดของส่วนสมมาตรของเมทริกซ์สัมผัสไม่เป็นบวกตามลำดับ แรงเสียดทานแสดงสัดส่วนแรงเฉือนลัพธ์ใต้ฐานต่อกำลังสูงสุดที่ใช้ตลอดเส้นทาง</p>
<p>นับเหตุการณ์เมื่อการทรุดเพิ่มต่อเนื่องขณะตัวคูณหยุดเพิ่มหรือลดลง พร้อมแถบเฉือนและงานไม่เป็นบวกหรือแรงเสียดทานเต็มกำลังสองก้าวติดกัน</p>
<h2>03 &nbsp; ตรวจการเลื่อนฐานแยกจากระบบดิน</h2>
<p>ฐานกว้าง 1.30 ม. รับแรงกดสม่ำเสมอ 50 kPa แรงขับ 10 kN/m ที่ μ 0.30 และ 0.45 ตัวคูณจากการอินทิเกรตแรงสัมผัสเป็น {s["sliding"][0]["numerical"]:.3f} และ {s["sliding"][1]["numerical"]:.3f} ตรงกับสมการ μN/H เฉพาะฐานแข็งบนระนาบแนวนอน</p>
</html>"""
    (root / "Round50.html").write_text(html, encoding="utf-8")
