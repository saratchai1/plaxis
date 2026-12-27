"""Thai wall verification report with matched comparisons."""

import csv

from crossv6.report51 import fmt, table


def export(data, root):
    cases = data["cases"]
    rows = []
    arcs = []
    with (root / "paths.csv").open("w", newline="") as out:
        w = csv.writer(out)
        keys = [
            "factor",
            "crestUx",
            "settlement",
            "center",
            "frictionUse",
            "maxGap",
            "openWidth",
            "slip",
            "residual",
            "work",
            "lagged",
            "bands",
        ]
        w.writerow(["case", "phase", *keys])
        for name, c in cases.items():
            for key in ("service", "final", "arc"):
                for r in c[key] if key == "arc" else [c[key]]:
                    if r:
                        w.writerow([name, key, *[r.get(t) for t in keys]])
            if c["arcStop"]:
                a = c["arc"]
                t = a[-1] if a else {}
                arcs.append(
                    [
                        name,
                        len(a),
                        fmt(t.get("factor")),
                        fmt(t.get("crestUx"), 1000),
                        fmt(t.get("maxGap"), 1000),
                        fmt(t.get("frictionUse"), 100),
                        sum(all(v["bands"]) for v in a),
                        c["arcStop"],
                    ]
                )
    for label, err in data["mesh"].items():
        a, b = (cases[label + i] for i in "56")

        def crest(c):
            return fmt((c["final"] or {}).get("crestUx"), 1000)

        rows.append(
            [
                label,
                fmt(b["length"], 1000),
                fmt(b["radius"], 1000),
                crest(a),
                crest(b),
                fmt(err),
                "/".join("ครบ" if v["final"] else v["stop"] for v in (a, b)),
            ]
        )
    tests = [
        [key, fmt(vals[0]), fmt(vals[1])] for key, vals in data["sensitivity"].items()
    ]
    static = []
    for r in data["static"]:
        b = r.get("bracket")
        static.append(
            [
                r["source"],
                r["order"] or "จุดต่อ",
                r["scale"],
                fmt(r["base"]["dualPa"], 0.001),
                fmt(r["rough"]["dualPa"], 0.001),
                f"{b['lower']:.5f}–{b['upper']:.5f}" if b else "—",
            ]
        )
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>GeoFlow 54 · กำแพงนวนคร</title>
<style>
body{{font:16px/1.5 "Noto Sans Thai",Tahoma,sans-serif;color:#12344b;max-width:970px;padding:3vw;margin:auto}}
small,h2{{color:#00665f}}aside{{padding:12px;background:#fff4da;border-left:4px solid #bb7919}}div{{overflow:auto}}
table{{width:100%;white-space:nowrap;border-collapse:collapse;font-variant-numeric:tabular-nums}}
td,th{{padding:5px 6px;text-align:right}}td:first-child,th:first-child{{text-align:left}}th{{background:#124256;color:white}}tr:nth-child(even){{background:#edf6f6}}
@media print{{body{{font-size:11.5px;padding:0}}td,th{{padding:2px 4px}}section+section{{break-before:page}}div{{overflow:visible}}}}
</style>
<section><small>GEOFLOW / ROUND 54 · BH-3 · TYPE 3</small>
<h1>กำแพงนวนคร · ความไวของแรงสัมผัสและการเคลื่อนตัว</h1>
<aside>เปรียบเทียบยอดกำแพงที่ตัวคูณลดกำลัง 2.50 เกณฑ์ 1% ใช้กับผลต่างระหว่างการคำนวณที่มีลำดับก้าวตรงกันเท่านั้น ความแม่นยำเมื่อเทียบกับโครงการจริงยังไม่ยืนยัน</aside>
<p>ฐานกว้าง 1.30 ม. ฝังลึก 0.70 ม. แรงเสียดทานเริ่มต้น 0.30 ระดับดินสมมติ +3.80 ม.รทก. เพิ่มน้ำถึง +5.20 แล้วคงไว้ 120 วัน จากนั้นตรึงแรงดันน้ำ ค่าลบหมายถึงเคลื่อนไปทางซ้าย</p>
<h2>เปรียบเทียบ Mesh ระดับ 5 และ 6</h2>
{table(["ชุด", "ℓ มม.", "รัศมี มม.", "ยอด 5 มม.", "ยอด 6 มม.", "ต่าง %", "สถานะ 5/6"], rows)}
<p>ℓ คือความยาวควบคุมความชัน ชุด patch จำกัดบริเวณรอบมุมฐาน ส่วนชุดอื่นใช้ทั่วชั้นดินบน ชุด g, patch, refined และ cap ใช้กำลังรับแรงดึงเดิม ชุด limit, short, dry, two และ four กำหนดให้ดินชั้นบนไม่รับแรงดึง ทุกชุดมีน้ำท่วมเหมือนกัน ใช้จุดเกาส์ 3 จุดต่อช่วง ยกเว้น two และ four ที่ใช้ 2 และ 4 จุด</p>
<p>service หยุดช่วงใช้งาน reduction หยุดช่วงลดกำลัง ขีดในช่องผลต่างหมายถึงคำนวณไม่ครบหรือก้าวต่างกัน ขีดในช่องรัศมีหมายถึงไม่มีการจำกัดพื้นที่</p></section>
<section><small>GEOFLOW / ROUND 54 · 02</small>
<h2>ผลต่างที่ตัวคูณ 2.50 เทียบกับชุดหลัง (%)</h2>
{table(["คู่ทดสอบ", "Mesh 5", "Mesh 6"], tests)}
<h2>ติดตามการเสียรูปต่อด้วย Arc-Length</h2>
{table(["ชุด", "ก้าว", "ตัวคูณล่าสุด", "ยอด มม.", "ช่องเปิด มม.", "แรงเสียดทาน %", "แถบเฉือน", "หยุด"], arcs)}
<p>refined ตรวจและแก้สมการเชิงเส้นซ้ำเมื่อจำเป็น แถบเฉือนนับก้าวที่เชื่อมต่อครบสามเกณฑ์ budget คือครบจำนวนก้าว cutback คือลดก้าวจนถึงขีดจำกัด ตัวคูณล่าสุดใช้บอกระยะที่คำนวณได้เท่านั้น</p>
<h2>ตรวจสมดุลสถิตอิสระที่ 6.717</h2>
{table(["แหล่ง p", "จุดเกาส์", "สัดส่วน p", "μ 0.30 kPa", "μ 0.60 kPa", "ช่วงสถิต μ 0.30"], static)}
<p>ตารางแสดงขอบเขตคู่ควบของส่วนเกินกำลังเฉือน ค่าบวกเกิน 0.0001 kPa แสดงว่าระบบสมดุลฐานแข็งชุดนี้ไม่รองรับตัวคูณที่ระบุ สัดส่วน p เป็นศูนย์คือการถอดแรงดันน้ำส่วนเกินเพื่อแยกผลทางตัวเลข โดยยังคงแรงภายนอกเดิม</p>
<aside>Global FS ยังไม่ยืนยัน ห้ามใช้ผลชุดนี้เพื่ออนุมัติการออกแบบ</aside>
<p><a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">งานวิจัยนวนคร</a> · ดูวิธีและข้อจำกัดใน V8_ROUND54.md</p></section></html>"""
    (root / "Round54.html").write_text(html, encoding="utf-8")
