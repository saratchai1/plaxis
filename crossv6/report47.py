"""Portable diagnostic report from the Round 47 computed values."""

from html import escape


def render(summary, levels):
    def table(labels, rows):
        head = "".join(f"<th>{escape(x)}</th>" for x in labels)
        body = "".join(
            "<tr>" + "".join(f"<td>{escape(str(x))}</td>" for x in row) + "</tr>"
            for row in rows
        )
        return f"<div><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>"

    def percent(x):
        return f"{100 * x:.3f}%"

    mesh = summary["service"]
    status = "ผ่าน" if mesh["passed"] else "ยังไม่ผ่าน"
    changes = table(
        ["เซลล์", "ยอดกำแพง", "ทรุดตัว", "แรงยก"],
        [
            [
                f"{a['cells']:,} → {b['cells']:,}",
                *(percent(row[k]) for k in ("crestUx", "settlement", "baseUplift")),
            ]
            for a, b, row in zip(levels[:-1], levels[1:], mesh["changes"], strict=True)
        ],
    )
    strength = table(
        ["เซลล์", "ช่วงสถิต", "ส่วนต่าง (kPa)", "เหตุการณ์แรก"],
        [
            [
                r["cells"],
                " – ".join(f"{x:.3f}" for x in r["static"]),
                f"{r['staticAtReference']['slackPa'] / 1000:+.3f}",
                r["status"],
            ]
            for r in summary["strength"]
        ],
    )
    scores = table(
        ["CU (kPa)", "MAE", "RMSE", "สูงสุด", "MAE ที่ 100 kPa"],
        [
            [
                label,
                *(
                    f"{summary['cu_kPa'][key][k]:.3f}"
                    for k in ("mae", "rmse", "maximum", "interpolationMAE")
                ),
            ]
            for key, label in [("baseline", "Round 36"), ("prediction", "Round 47")]
        ],
    )
    s = levels[-1]["checks"][-1]
    return f"""<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow · Round 47</title>
<style>
body{{max-width:880px;margin:3% auto;padding:0 18px;color:#14354b;font:16px/1.6 system-ui,sans-serif}}
h1,h2{{line-height:1.25}} h2{{margin:1.3em 0 .45em;color:#07665f}}
div{{overflow:auto}}table{{border-collapse:collapse;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums}}
th,td{{padding:.5em .8em;border-bottom:1px solid #ccdadb;text-align:right}}th{{background:#e7f3f2}}
th:first-child,td:first-child{{text-align:left}}strong{{color:#993c13}}
@media print{{body{{font-size:11pt}}div{{overflow:visible}}}}
</style><main>GEOFLOW &nbsp; / &nbsp; ROUND 47
<h1>กำแพงกันน้ำ นวนคร · ฐาน 1.30 ม.</h1>
สมมติน้ำภายนอกสูง 1.40 ม. คงระดับ 120 วัน หลังช่วงก่อสร้าง 90 วันและขึ้นน้ำ 1 วัน
<h2>ความไวต่อ Mesh · {status}</h2>{changes}
<p>เปรียบเทียบปลายช่วง 6 จุด หารด้วยค่าสูงสุดสัมบูรณ์ของตาข่ายที่ละเอียดกว่า
ต้องต่ำกว่า 1% ครบสามค่าติดต่อกันสองครั้ง เกณฑ์นี้วัดความไวเชิงตัวเลข</p>
วันที่ 211 ที่ความละเอียดสูงสุด ยอดกำแพงเคลื่อนตามแกน x {s["crestUx"] * 1000:.3f} มม.
ทรุด {s["settlement"] * 1000:.3f} มม. แรงยก {s["baseUplift"] / 1000:.3f} kN/m
<h2>ตรวจที่ตัวคูณลดกำลัง 6.717</h2>{strength}
<p>ส่วนต่างติดลบหมายถึงยังจัดสมดุลสถิตได้ ค่าบวกหมายถึงต้องผ่อนเงื่อนไขกำลังของดิน
ผลกลับทิศเมื่อเปลี่ยน Mesh ช่วงสถิตและเหตุการณ์แรกในการลดกำลังยังใช้สรุป Global FS ไม่ได้</p>
<h2>ทดสอบ CU · 5 หลุม 15 ค่า</h2>{scores}
<p>กันผลยอดของหลุมทดสอบออกทีละหลุม ใช้ข้อมูลจากกราฟโครงการเดียวกัน เป้าหมาย MAE 3 kPa</p>
<strong>ใช้ตรวจสอบซอฟต์แวร์เท่านั้น ยังไม่รับรองความปลอดภัยของโครงสร้าง</strong>
</main></html>"""
