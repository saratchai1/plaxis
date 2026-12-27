"""Compact Thai evidence sheet with SI data export."""

import csv

from crossv6.report51 import fmt, table


def export(root, s):
    rows = []
    checks = []
    with (root / "motion.csv").open("w", newline="") as f:
        writer = csv.writer(f)
        cols = [
            "crestUx",
            "settlement",
            "frictionUse",
            "maxGap",
            "residual",
            "jumpEnergy",
            "rocking",
            "sliding",
            "band",
            "candidate",
        ]
        writer.writerow(["case", "factor", *cols])
        for name, case in s["cases"].items():
            samples = case["samples"]
            for factor, row in samples.items():
                writer.writerow([name, factor, *[row[k] for k in cols]])
            day = samples.get("1.0", {})
            end = samples.get("2.5", {})
            rows.append(
                [
                    name,
                    case["cells"],
                    fmt(day.get("crestUx"), 1000),
                    fmt(end.get("crestUx"), 1000),
                    fmt(end.get("settlement"), 1000),
                    fmt(end.get("frictionUse"), 100),
                    case["rejected"],
                    case["stop"],
                ]
            )
            if "static" in case:
                b = case["static"]
                c = case["referenceCheck"]
                checks.append(
                    [
                        name,
                        f"{b['lower']:.5f} – {b['upper']:.5f}",
                        fmt(c["slackPa"], 0.001),
                        fmt(c["dualPa"], 0.001),
                        fmt(b["peak"], 100),
                    ]
                )
    changes = []
    for name, d in s["pairs"].items():
        p = d["percent"]
        changes.append(
            [
                name,
                "ตรงกัน" if d["matched"] else "ต่างกัน",
                fmt(p.get("1.0", {}).get("crestUx")),
                fmt(p.get("2.5", {}).get("crestUx")),
                fmt(p.get("2.5", {}).get("settlement")),
            ]
        )
    sens = [
        [k, fmt(v.get("1.0", {}).get("crestUx")), fmt(v.get("2.5", {}).get("crestUx"))]
        for k, v in s["sensitivity"].items()
    ]
    status = "ผ่าน" if s["meshPass"] else "ยังไม่ผ่าน"
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>GeoFlow 53 · นวนคร</title>
<style>
body{{font:16px/1.45 "Noto Sans Thai",Tahoma,sans-serif;margin:auto;padding:3vw;max-width:950px;color:#162f44}}
h1,h2{{line-height:1.3}} h2,small{{color:#00625e}}div{{overflow:auto}}
table{{width:100%;border-collapse:collapse;white-space:nowrap;font-variant-numeric:tabular-nums}}
th,td{{padding:4px 7px;text-align:right}}th{{background:#154052;color:white}}tr:nth-child(even){{background:#eef5f6}}
td:first-child,th:first-child{{text-align:left}}aside{{padding:12px;background:#fff1d6;border-left:4px solid #ac6204}}
@media print{{body{{font-size:11px;padding:0}}section+section{{break-before:page}}td,th{{padding:2px 4px}}div{{overflow:visible}}}}
</style>
<section><small>GEOFLOW / ROUND 53 · BH-3 · TYPE 3</small>
<h1>กำแพงนวนคร · การลู่เข้าที่มุมฐาน</h1>
<aside>ชุด mesh {status}เกณฑ์ความต่างของการเคลื่อนตัวแนวราบยอดกำแพงต่ำกว่า 1% ที่ตัวคูณ 2.50 เฉพาะเมื่อใช้เทอมควบคุมความชันตามที่ระบุ ผลยังใช้รับรองการออกแบบไม่ได้</aside>
<p>ฐานกว้าง 1.30 ม. แบ่ง 64 ช่อง แรงเสียดทานเริ่มต้น 0.30 สมมติระดับดิน +3.80 ม.รทก. เพิ่มน้ำถึง +5.20 แล้วคงไว้ 120 วัน จากนั้นตรึงแรงดันน้ำและลดกำลัง วัดระยะเป็น มม. ค่าลบแสดงการเคลื่อนไปทางซ้าย</p>
{table(["ชุด", "เซลล์", "ยอดวัน 211", "ยอด 2.50", "ทรุด 2.50", "ใช้แรงเสียดทาน %", "ปฏิเสธ", "หยุด"], rows)}
<p>budget หมายถึงถึงตัวคูณที่กำหนดไว้ ส่วน cutback หมายถึงหยุดหลังลดขนาดก้าว ช่องว่าง — คือไม่มีคำตอบที่ผ่านเกณฑ์ ตัวเลขท้ายชื่อคือระดับ Mesh</p>
<p>mesh ใช้ความยาวควบคุม 20.3125 มม. ส่วน half, quarter และ eighth ใช้ 1/2, 1/4 และ 1/8 ของค่านี้ตามลำดับ time ลดก้าวเวลาและก้าวตัวคูณครึ่งหนึ่ง ส่วน local และ tip ใช้สมการเดิมที่ก้าว 0.25 และ 0.125</p></section>
<section><small>GEOFLOW / ROUND 53 · 02</small><h2>ผลต่างระหว่างระดับ Mesh (%)</h2>
{table(["คู่ระดับ", "ลำดับก้าว", "ยอดวัน 211", "ยอด 2.50", "ทรุด 2.50"], changes)}
<p>หารด้วยขนาดคำตอบของ Mesh ที่ละเอียดกว่า ค่าจากรอบ 52 ที่ 7.32% รวมผลต่างของก้าวโหลดด้วย การเพิ่มเทอมควบคุมเปลี่ยนความแข็งของระบบ จึงต้องดูความไวต่อเทอมนี้ด้วย</p>
<h2>ความไวเทียบกับ mesh6 (%)</h2>
{table(["ชุดระดับ 6", "ยอดวัน 211", "ยอด 2.50"], sens)}
<h2>ตรวจสมดุลสถิตแยกที่ 6.717</h2>
{table(["ชุด", "ช่วงตัวคูณสถิต", "ส่วนเกิน kPa", "ขอบเขตคู่ควบ kPa", "น้ำหนักสูงสุด %"], checks)}
<p>ขอบเขตคู่ควบเป็นบวกเกิน 0.0001 kPa ทุกระดับ จึงหาสมดุลที่ 6.717 ไม่ได้ในแบบจำลองฐานแข็งนี้ การตรวจใช้แรงดันน้ำวัน 211 โดยไม่มีเทอมควบคุมความชัน</p>
<aside>Global FS ยังไม่ยืนยัน ไม่มีค่าความคลาดเคลื่อนเทียบ PLAXIS ต้องตรวจการเปลี่ยนรูปต่อเนื่องขณะตัวคูณคงที่และกลไกวิบัติให้สอดคล้องกันก่อน</aside>
<p><a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">งานวิจัยนวนคร รูปที่ 9</a> · ดูรายละเอียดวิธีและข้อจำกัดใน V8_ROUND53.md</p></section></html>"""
    (root / "Round53.html").write_text(html, encoding="utf-8")
