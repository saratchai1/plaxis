"""Thai evidence sheet with the actual accepted L6 grid."""

import json

import numpy as np

from crossv6.report51 import fmt, table


def mesh(root, name):
    with np.load(root / f"{name}.npz") as z:
        _x, y, e, u = (z[key] for key in ("initial", "updated", "cells", "u"))

    def path(points):
        return (
            "M"
            + " ".join(f"{100 + 300 * i:.2f},{36 - 300 * j:.2f}" for i, j in points)
            + "Z"
        )

    cells = y[e]
    lo, hi = cells.min(axis=1), cells.max(axis=1)
    keep = (
        (hi[:, 0] > -0.34) & (lo[:, 0] < 1.84) & (hi[:, 1] > -0.95) & (lo[:, 1] < 0.13)
    )
    grid = "".join(path(a) for a in cells[keep])
    a = u[-1]
    mat = np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])
    box = np.array([[0, 0], [1.3, 0], [1.3, 0.7], [0, 0.7]])
    old = path(box - [0, 0.7])
    new = path(box @ mat + u[-3:-1] - [0, 0.7])
    return f"""<svg viewBox="0 0 650 320" role="img" aria-label="ตาข่ายดินและขอบเขตฐานเคลื่อนที่ สเกลจริง"><rect width="650" height="320" fill="#edf5f8"/><path d="{grid}" fill="none" stroke="#488897" stroke-width=".48"/><path d="{new}" fill="#00746e" fill-opacity=".12" stroke="#00746e" stroke-width="2.5"/><path d="{old}" fill="none" stroke="#ad4a16" stroke-dasharray="6 4" stroke-width="2"/><path d="M540 20v7h75v-7" fill="none" stroke="#173454"/><text x="552" y="17" font-size="13">0.25 m</text></svg>"""


def path_chart(root):
    lines = []
    for name, color in [("wall6_0", "#00746e"), ("wall6_1e-08", "#ad4a16")]:
        rows = json.loads((root / f"{name}.json").read_text())["history"]
        points = " ".join(
            f"{45 + 192 * (r['factor'] - 1):.2f},{222 + 1000 * r['crestUx']:.2f}"
            for r in rows
            if r.get("day", 211) == 211
        )
        lines.append(
            f'<polyline points="{points}" fill="none" stroke="{color}" stroke-width="2"/>'
        )
    return f"""<svg viewBox="0 0 650 260" role="img" aria-label="ระยะเคลื่อนยอดกำแพงตามตัวคูณลดกำลัง">
    <path d="M45 10V222H621 M45 122H621 M45 22H621" stroke="#b7cdd8" fill="none"/>
    <g font-size="13"><text x="29" y="226">0</text><text x="6" y="126">100</text><text x="6" y="26">200</text>
    <text x="42" y="240">1</text><text x="234" y="240">2</text><text x="426" y="240">3</text><text x="618" y="240">4</text>
    <text x="65" y="48" fill="#00746e">ปิดช่องน้ำ</text><text x="160" y="48" fill="#ad4a16">เปิดช่องน้ำ</text></g>{"".join(lines)}</svg>"""


def export(data, root):
    c = data["cases"]
    rows = []
    controls = []
    static = []
    updated = []
    for t, label in [(0.0, "ปิด"), (1e-8, "เปิด")]:
        for k in range(1, 7):
            r = c[f"wall{k}_{t:g}"]
            s, m = r["checkpoints"]
            a = r["last"]
            rows.append(
                [
                    label,
                    k,
                    fmt(s["crestUx"], 1000),
                    fmt(m["crestUx"], 1000),
                    fmt(a["factor"]),
                    fmt(a["crestUx"], 1000),
                    fmt(a["minScaled"]),
                    r["cuts"],
                    r["stop"],
                ]
            )
            if k >= 5:
                trials = r["current"]["trials"]
                updated.append(
                    [
                        label,
                        k,
                        fmt(a["factor"]),
                        fmt(r["initial"][1].get("dualPa"), 0.001)
                        if r["initial"][1]["feasible"] is not None
                        else "—",
                        *[
                            fmt(v.get("dualPa"), 0.001)
                            if v["feasible"] is not None
                            else "—"
                            for v in trials
                        ],
                    ]
                )
                static.append(
                    [
                        label,
                        k,
                        *[f"{v:.5f}" for v in r["static"]],
                        *[fmt(v, 0.001) for v in r["dualPa"]],
                    ]
                )
            if k == 6:
                controls.append(
                    [
                        label,
                        *[fmt(v) for v in r["meshPct"] + r["stepPct"]],
                        fmt(s["maxGap"], 1000),
                        fmt(s["openWidth"], 1000),
                    ]
                )
    a = c["wall6_0"]["last"]
    limits = []
    slips = []
    for name in ("wall6_0", "wall6_1e-08"):
        history = json.loads((root / f"{name}.json").read_text())["history"]
        limits.append(
            fmt(
                next(
                    (v["factor"] for v in history if v["frictionUse"] >= 1 - 1e-7), None
                )
            )
        )
        slips.append(fmt(history[-1]["maxSlip"], 1000))
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow • นวนคร 56</title><style>
body{{font:16px/1.5 Arial,sans-serif;color:#16334b;margin:0 auto;padding:16px;max-width:920px}}
header{{color:#00746e;font-weight:bold;letter-spacing:1px;border-top:5px solid;padding-top:8px}}
h1,h2,p{{margin:.55em 0}}h1{{font-size:1.7em}}h2{{font-size:1.24em}}
div{{overflow:auto}}table{{border-collapse:collapse;width:100%;font-size:.92em;font-variant-numeric:tabular-nums}}
td,th{{white-space:nowrap;padding:5px;text-align:right}}th{{background:#183e54;color:white}}
tr:nth-child(even){{background:#edf5f8}}tr:nth-child(6n){{color:#00746e;font-weight:bold}}
aside{{padding:10px;background:#fff1df;border-left:4px solid #ad4a16}}svg{{width:100%;display:block}}
a{{color:#076269}}section{{break-before:page;margin-top:26px}}
@media print{{body{{font-size:13px;padding:0}}section{{margin:0}}td,th{{padding:4px}}div{{overflow:visible}}}}
</style><header>GEOFLOW  /  ROUND 56  •  01</header>
<h1>นวนคร · การเคลื่อนตัวของกำแพงขณะลดกำลังดิน</h1>
<p>ใช้ฐานแข็งกว้าง 1.30 ม. ปรับพิกัดดินและหมุนแนวสัมผัสทุกก้าวที่ผ่านสมดุล ถ่ายแรงดันน้ำทางเดียวจากแบบจำลองเดิม ระดับดินสมมติ +3.80 ม.รทก. เพิ่มน้ำถึง +5.20 ม.รทก. แล้วคงไว้ 120 วัน</p>
<h2>ระยะเคลื่อนยอดกำแพงแนวราบ (มม.)</h2>
<p>ค่าลบไปทางซ้าย ตัวคูณลดกำลัง F เริ่มที่ 1 เมื่อสิ้นวันที่ 211 แล้วคงแรงดันน้ำไว้ ช่องน้ำปิดและเปิดหมายถึง T เท่ากับ 0 และ 10⁻⁸ ม²/วินาที ตามลำดับ</p>
{table(["ช่องน้ำ", "Mesh", "วัน 211", "F 2.5", "F สุดท้าย", "ระยะสุดท้าย", "J สเกล", "ก้าวที่ตัด", "หยุด"], rows)}
<p>J สเกลเป็นค่าไซน์ต่ำสุดที่มุมเซลล์ในก้าวสุดท้าย เกณฑ์มากกว่า 0.02 คำว่า reduction หมายถึงแก้สมดุลไม่สำเร็จแม้ลดก้าวแล้ว ส่วน drift หยุดเมื่อระยะเกิน 260 มม. และ budget หยุดตามขอบเขตการทดลอง</p>
<h2>ความไวของระยะเคลื่อน (%) และการเปิดฐานวันที่ 211</h2>
{table(["ช่องน้ำ", "Mesh วัน 211", "Mesh F 2.5", "ก้าว วัน 211", "ก้าว F 2.5", "ช่องสูงสุด มม.", "กว้างเปิด มม."], controls)}
<p>เปรียบเทียบ L5 กับ L6 โดยใช้ L6 เป็นฐาน และเปรียบเทียบก้าวเดิมกับครึ่งก้าวโดยใช้ครึ่งก้าวเป็นฐาน ปรับเฉพาะก้าวเชิงกล ความกว้างเปิดคำนวณจากน้ำหนักจุดอินทิเกรต</p>
<aside>ค่าตัวคูณสุดท้ายบอกว่าคำนวณไปถึงไหน ยังยืนยัน Global FS ไม่ได้ ห้ามใช้ผลชุดนี้อนุมัติการออกแบบ</aside>
<section><header>GEOFLOW  /  ROUND 56  •  02</header>
<h1>รูปทรงหลังเสียรูปและการตรวจสมดุลอิสระ</h1>
<p>L6 ปิดช่องน้ำ • F = {a["factor"]:.5f} • แสดงระยะจริง 1 เท่า เส้นประสีส้มคือขอบเดิม เส้นสีเขียวแสดงขอบเขตสัมผัสของส่วนฝังดินหลังเคลื่อนตัว</p>
{mesh(root, "wall6_0")}
<p>ช่องเปิดสูงสุด {fmt(a["maxGap"], 1000)} มม. ฐานรับแรงอัด {fmt(a["normal"], 0.001)} kN/m ใช้แรงเสียดทานสุทธิ {fmt(a["frictionUse"], 100)}% ของขีดจำกัด จุดสัมผัสยังจับคู่เดิม ไม่มีการสร้างตาข่ายใหม่</p>
<h2>ทดสอบตัวคูณ 6.717 บนรูปทรงเริ่มต้น</h2>
{table(["ช่องน้ำ", "Mesh", "ผ่านที่ μ 0.30", "ไม่ผ่านที่ μ 0.30", "dual μ 0.30", "dual μ 0.60"], static)}
<p>ใช้สามเหลี่ยมไขว้สี่รูปต่อเซลล์ สองคอลัมน์กลางแสดงช่วงเปลี่ยนผลของการตรวจสมดุลสถิต Mohr–Coulomb สองคอลัมน์ท้ายแสดงขอบล่างของส่วนเกินข้อจำกัด ณ 6.717 หน่วย kPa เมื่อเป็นบวกเกินค่าคลาดเคลื่อน ระบบสมการชุดนี้ไม่มีคำตอบที่ผ่านทุกข้อกำหนด</p>
<aside>การตรวจสถิตใช้แรงดันน้ำเดียวกัน แต่ใช้รูปทรงเดิมและสมมติฐานวัสดุต่างกัน จึงยังหาความคลาดเคลื่อนของ Global FS เทียบกับ <a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">งานวิจัยนวนคร</a> ไม่ได้</aside></section>
<section><header>GEOFLOW  /  ROUND 56  •  03</header>
<h1>ตรวจซ้ำด้วยองค์ประกอบ Q4</h1>
<p>ระยะเคลื่อนไปทางซ้าย (มม.) เทียบกับตัวคูณลดกำลัง F บน Mesh ระดับ 6 เริ่มจากวันสิ้นสุดน้ำท่วมจำลอง เส้นทั้งสองอยู่ใกล้กัน จึงต้องอ่านค่าตัวเลขประกอบ</p>
{path_chart(root)}
<h2>ผลตรวจสมดุลของ Mesh ณ ก้าวสุดท้าย</h2>
{table(["ช่องน้ำ", "Mesh", "F สุดท้าย", "เดิม 6.717", "รวม • F", "รวม • 6.717", "ตัด • F", "ตัด • 6.717"], updated)}
<p>ห้าคอลัมน์ท้ายเป็นค่า dual หน่วย kPa ค่าบวกแสดงว่าการตรวจไม่ผ่าน ค่าลบแสดงว่าพบคำตอบเมื่อยืนยันเครื่องหมายด้าน primal แล้ว ขีดหมายถึงยังสรุปไม่ได้</p>
<p>คอลัมน์เดิมใช้ Q4 ก่อนเสียรูป ส่วนอีกสี่คอลัมน์ใช้จุดสัมผัสที่ยังอัดกันอยู่และทิศแรงหลังหมุน คงแรงดันน้ำและรูปทรงปลายทางไว้ แล้วหาสนามความเค้นใหม่ด้วยสมการสมดุลและเงื่อนไขกำลังเฉือน เปรียบเทียบเมื่อรวมและตัดแรงปรับเสถียรภาพออกจากสมการ</p>
<h2>จุดที่ต้องระวังในการตีความ</h2>
<p>L6 ใช้แรงเสียดทานสุทธิเต็มกำลังครั้งแรกในก้าวที่บันทึกที่ F {limits[0]} และ {limits[1]} ตามลำดับ ที่ก้าวสุดท้ายตัวแปรไถลสูงสุดมีขนาด {slips[0]} และ {slips[1]} มม. เทียบกับช่วงแบ่งฐาน 20.31 มม. การจับคู่เดิมจึงเป็นข้อจำกัดสำคัญ แม้ผลระยะเคลื่อนต่างกันน้อยระหว่าง Mesh สองระดับสุดท้าย</p>
<aside>การตัดแรงในตารางนี้เป็นการตรวจที่รูปทรงเดิมของก้าวสุดท้ายเท่านั้น การเปลี่ยนแรงตั้งแต่ต้นอาจเปลี่ยนเส้นทางและตำแหน่งเปิดฐานได้ ผลที่ผ่านจึงยังยืนยันกลไกวิบัติไม่ได้</aside></section></html>"""
    (root / "Round56.html").write_text(html, encoding="utf-8")
