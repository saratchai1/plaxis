"""Self-contained Thai report. SI values are converted for display only."""

import numpy as np

from crossv6.drive59 import read
from crossv6.report51 import fmt, table
from crossv6.report57 import margin


def convergence(data):
    lines = []
    for name, color in [("0", "#006b66"), ("1e-08", "#bf4f24")]:
        v = data["recovered"][name]["history"][0]["errors"]
        xy = [
            (58 + 530 * i / (len(v) - 1), 15 - 20 * np.log10(max(1e-12, y)))
            for i, y in enumerate(v)
        ]
        points = " ".join(f"{x:.2f},{y:.2f}" for x, y in xy)
        dots = "".join(
            f'<circle cx="{x}" cy="{y}" r="3.5" fill="{color}"/>' for x, y in xy
        )
        lines.append(
            f'<polyline fill="none" stroke="{color}" stroke-width="2" points="{points}"/>{dots}'
        )
    return f"""<svg viewBox="0 0 650 265" role="img" aria-label="ค่าคงเหลือของการวนแก้"><rect width="650" height="265" fill="#eef4f6"/><path d="M58 10V235H605M58 55H604M58 115H604" fill="none" stroke="#afc1c8"/><path d="M58 175H605" stroke="#526677" stroke-dasharray="5 4"/><g font-size="14" fill="#14334b"><text x="8" y="60">10⁻²</text><text x="8" y="120">10⁻⁵</text><text x="8" y="180">10⁻⁸</text><text x="56" y="254">1</text><text x="315" y="254">6</text><text x="579" y="254">11</text><text x="85" y="165">เกณฑ์ผ่าน</text><text x="90" y="99" fill="#006b66">ปิดช่องน้ำ</text><text x="200" y="99" fill="#bf4f24">เปิดช่องน้ำ</text></g>{"".join(lines)}</svg>"""


def paths(data):
    curves = []
    for t, color in [("0", "#076966"), ("1e-08", "#b64619")]:
        key = "L6T" + t + "C"
        a = read(key)["history"]
        a = [r for r in a if 2.5 <= r["factor"] <= 3.5]
        path = "sweep" + key
        if path in data["paths"]:
            a += read(path)["history"]
        xy = " ".join(
            f"{50 - 1380 * r['crestUx']:.2f},{220 - 95 * (r['factor'] - 2.5):.2f}"
            for r in a
        )
        curves.append(
            f'<polyline fill="none" stroke="{color}" stroke-width="2.5" points="{xy}"/>'
        )
    return f"""<svg viewBox="0 0 650 257" role="img" aria-label="ตัวคูณกับระยะเคลื่อน"><rect width="650" height="257" fill="#eef4f6"/><path d="M50 15V220H612M50 172.5H612M50 125H612M50 77.5H612M50 30H612" fill="none" stroke="#b5c6cb"/><g font-size="14" fill="#163953"><text x="13" y="225">2.5</text><text x="13" y="177">3.0</text><text x="13" y="130">3.5</text><text x="13" y="82">4.0</text><text x="13" y="35">4.5</text><text x="172" y="240">100</text><text x="311" y="240">200</text><text x="450" y="240">300</text><text x="570" y="240">400 mm</text><text x="83" y="54" fill="#076966">ปิดช่องน้ำ</text><text x="191" y="54" fill="#b64619">เปิดช่องน้ำ</text></g>{"".join(curves)}</svg>"""


def export(data, root):
    recovery = []
    for name, r in data["recovered"].items():
        a = r["history"][0]
        recovery.append(
            [
                name,
                fmt(r["prior"]["after"]),
                fmt(a["factor"]),
                f"{a['residual']:.2e}",
                fmt(r["nominal250"]),
                fmt(r["half250"]),
                fmt(100 * abs(r["nominal250"] / r["half250"] - 1))
                if r["half250"]
                else "—",
            ]
        )
    loads = []
    for key, r in data["loads"].items():
        a = next((v for v in read(key)["history"] if v["factor"] == 3.5), {})
        loads.append(
            [
                key,
                fmt(r["service"]["crestUx"], 1000),
                fmt(a.get("crestUx"), 1000),
                fmt(r["changes"].get("3.5")),
                fmt(r["last"]["factor"]),
                fmt(r["last"]["crestUx"], 1000),
            ]
        )
    grids = []
    for t, choices in data["adaptive"].items():
        for item in choices:
            if item["candidates"]:
                c = item["candidates"][-1]
                grids.append(
                    [
                        t,
                        item["label"],
                        item["from"],
                        item["selected"],
                        fmt(item["minScaled"]),
                        fmt(item["qualityAfter"]),
                        fmt(c["normalPct"]),
                        fmt(c["pressurePct"]),
                    ]
                )
    rows = []
    checks = []
    fractions = []
    for n, r in data["paths"].items():
        if not n.startswith("sweep"):
            continue
        p = r["points"]
        rows.append(
            [
                n[5:],
                *[fmt(p.get(str(x))) for x in [270, 300, 330, 360, 390]],
                r["cuts"],
                r["stop"],
            ]
        )
        end = r["end"]
        fractions.append(
            [
                n[5:],
                *[
                    (
                        "—"
                        if end[tag]["feasible"] is None
                        else f"{end[tag]['dualPa']:.2f}"
                    )
                    for tag in [
                        "withoutJump",
                        "jump25",
                        "jump50",
                        "jump75",
                        "reference",
                    ]
                ],
            ]
        )
        checks.append(
            [
                n[5:],
                fmt(end["factor"]),
                margin(end["same"]),
                margin(end["reference"]),
                margin(end["withoutJump"]),
                f"{end['freeError']:.1e}",
                " ".join("✓" if s else "×" for s in (r["last"] or {}).get("links", []))
                or "—",
            ]
        )
    sensitivity = []
    for t, pairs in data["matched"].items():
        sensitivity.append(
            [
                t,
                *[
                    fmt(pair["maxPct"]) if pair["complete"] else "—"
                    for pair in pairs.values()
                ],
            ]
        )
    fine = [r["end"] for n, r in data["paths"].items() if n.startswith("sweepL6")]
    sensitive = len(fine) == 4 and all(
        v["reference"]["feasible"] is False and v["jump50"]["feasible"] is True
        for v in fine
    )
    finding = (
        "ผล L6 ทั้งสี่ชุดเปลี่ยนจากผ่านที่ 50% เป็นไม่ผ่านที่ 100% จึงยังสรุปค่าเดียวไม่ได้"
        if sensitive
        else ""
    )
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow 59 • นวนคร</title><style>
body{{font:16px/1.5 Arial,sans-serif;color:#14334b;max-width:920px;padding:16px;margin:auto}}header{{font-weight:bold;color:#006c68;letter-spacing:1px;border-top:5px solid;padding-top:8px}}
h1,h2,p{{margin:.6em 0}}h1{{font-size:1.68em}}h2{{font-size:1.2em}}
div{{overflow:auto}}table{{width:100%;border-collapse:collapse;font-size:.9em;font-variant-numeric:tabular-nums}}
td,th{{white-space:nowrap;text-align:right;padding:5px}}td:first-child,th:first-child{{text-align:left}}th{{background:#153850;color:white}}tr:nth-child(even){{background:#edf4f5}}
aside{{border-left:4px solid #b64619;padding:11px;background:#fff1e3}}svg{{width:100%;display:block}}a{{color:#006568}}section{{break-before:page;margin-top:28px}}
@media print{{body{{font-size:13px;padding:0}}section{{margin-top:0}}td,th{{padding:4px}}div{{overflow:visible}}}}
</style><header>GEOFLOW  /  59  •  01</header>
<h1>นวนคร · กู้ก้าวที่หยุดใกล้ตัวคูณ 4.22</h1>
<p>เริ่มจากจุดเดิมของ Round 58 ใช้กฎวัสดุ รูปทรง และระนาบควบคุมเดิม ทดลองให้ค่าคงเหลือเพิ่มขึ้นชั่วคราวระหว่างการวนแก้ แล้วตรวจสมดุลด้วยเกณฑ์เดิม 10⁻⁸</p>
{table(["T", "F เดิม", "F ที่กู้ได้", "คงเหลือ", "F ปกติ", "F ครึ่งก้าว", "ต่าง %"], recovery)}
<p>T เป็นค่าส่งผ่านน้ำตามแนวสัมผัส หน่วย ม²/วินาที สองคอลัมน์ F ท้ายเปรียบเทียบที่ระยะเคลื่อนยอดกำแพง 250 มม. โดยแทรกค่าระหว่างก้าวที่ผ่านเท่านั้น</p>
<h2>ค่าคงเหลือสัมพัทธ์ต่อรอบของก้าวที่เคยติด</h2>
{convergence(data)}
<p>เส้นทั้งสองเกือบซ้อนกัน แกนตั้งเป็นมาตราส่วนลอการิทึม หลังผ่านก้าวเดิมจึงเดินหน้าต่อที่ขนาดก้าว 0.11 แล้วตรวจแรงและโมเมนต์จากสนามความเค้นที่บันทึกไว้</p>
<aside>หน้านี้ใช้แรงแบบ Round 58 เพื่อแยกผลของตัวแก้สมการ หน้าถัดไปเปลี่ยนกฎแรงเมื่อตัวกำแพงหมุน จึงต้องอ่านผลแยกกัน</aside>
<section><header>GEOFLOW  /  59  •  02</header><h1>แรงน้ำตามผิวหมุนและน้ำหนักในแนวดิ่ง</h1>
<p>สมมติระดับดิน +3.80 ม.รทก. ยกระดับน้ำภายนอกถึง +5.20 ม.รทก. แล้วคงไว้ 120 วัน คำนวณแรงดันน้ำตั้งฉากกับผนังและผิวดินถมเหนือฐาน คงทิศแรงโน้มถ่วงและปรับแขนโมเมนต์ตามรูปทรง</p>
{table(["กรณี", "วัน 211 มม.", "F 3.5 มม.", "Δ รอบก่อน %", "F สุดท้าย", "ยอด มม."], loads)}
<p>L4 ถึง L6 คือระดับ Mesh จากหยาบไปละเอียด C ใช้การสัมผัสผ่านมุม ค่าลบไปทางซ้าย ผลต่างเทียบขนาดระยะเคลื่อนของรุ่นก่อนที่ F = 3.5 ขีดหมายถึงไม่มีคู่เทียบ</p>
<h2>การตัดสินใจเปลี่ยน Mesh เมื่อ J สเกลต่ำกว่า 0.20</h2>
{table(["T", "จุดเทียบ", "เดิม", "เลือก", "J ก่อน", "J หลัง", "Δแรง %", "Δน้ำ %"], grids)}
<p>จุดเทียบเป็นตัวคูณหรือระยะเคลื่อนยอดเป็นมิลลิเมตร ทดสอบเฉพาะ Mesh ที่มีประวัติครบ ณ จุดเดียวกัน เลือกเมื่อคุณภาพดีขึ้นและผ่านข้อจำกัดระยะเคลื่อน ตัวคูณ แรงตั้งฉาก แรงดันน้ำ และสมดุล</p>
<aside>การเปลี่ยน Mesh เลือกจากประวัติที่คำนวณใหม่สามระดับ การปรับทิศแรงใช้กับกำแพงและส่วนถมบนฐานเท่านั้น ผิวดินไกลฐานยังใช้ขอบเขตเดิม</aside></section>
<section><header>GEOFLOW  /  59  •  03</header><h1>ควบคุมระยะเคลื่อนแล้วหาตัวคูณ F</h1>
<p>เริ่มจาก F = 3.5 บังคับระยะเคลื่อนแนวราบของยอดกำแพงทีละช่วง แกนนอนคือระยะไปทางซ้าย แกนตั้งคือ F กราฟแสดง L6</p>
{paths(data)}
{table(["กรณี", "270 มม.", "300 มม.", "330 มม.", "360 มม.", "390 มม.", "ตัด", "หยุด"], rows)}
<p>half แบ่งก้าวละสองส่วน drift หยุดที่ระยะกำหนด quality หยุดเพราะเซลล์บิดเบี้ยว และ cutback หมายถึงลดก้าวแล้วยังไม่ผ่าน ไม่มีการเติมตัวเลขเมื่อขาดผล</p>
<h2>ผลต่างสูงสุดของ F (%) เมื่อเทียบครบทั้ง 5 ระยะ</h2>
{table(["T", "L4 กับ L5", "L5 กับ L6", "L6 กับครึ่งก้าว"], sensitivity)}
<aside>ใช้ค่าหลังเป็นตัวหาร ตัวคูณที่ระยะเคลื่อนกำหนดเป็นผลตามเส้นทางการรับแรง การวินิจฉัยจุดวิบัติยังต้องตรวจเสถียรภาพของคำตอบและกลไกที่เกิดซ้ำ</aside></section>
<section><header>GEOFLOW  /  59  •  04</header>
<h1>การตรวจอิสระเทียบกับ 6.717</h1>
{table(["กรณี", "F ท้าย", "dual ที่ F", "ที่ 6.717", "ตัดแรงปรับ", "คงเหลือ", "แนวเชื่อม"], checks)}
<p>อินทิเกรตแรงดันน้ำแยกบนผิวที่จม ตรวจแรงและโมเมนต์จากความเค้นดิน ณ จุดสุดท้าย แล้วหาสนามความเค้นใหม่โดยใช้สมดุลสถิตบนรูปทรงนั้น กำลังดินเริ่มจากค่าเดิมและลดเพียงครั้งเดียว</p>
<p>ค่า dual มีหน่วย kPa ค่าบวกแสดงว่าระบบไม่ผ่าน ค่าลบรายงานเมื่อยืนยันด้าน primal ด้วยแล้ว คอลัมน์ตัดแรงปรับทดลองที่ 6.717 โดยเอาแรงปรับเสถียรภาพออก ค่าคงเหลือเป็นขนาดสูงสุดของสมการแรงหรือโมเมนต์ในหน่วย SI ต่อเมตร</p>
<p>แนวเชื่อมแสดงว่าบริเวณความเครียดเฉือนพลาสติกต่อหน่วยระยะเคลื่อนที่ปรับสเกลแล้วต่อเนื่องจากฐานถึงผิวดินสองก้าวติดกันหรือไม่ ที่เกณฑ์ 1%, 2%, 4%, 8% ตามลำดับ</p>
<h2>ผลที่ 6.717 เมื่อเปลี่ยนสัดส่วนแรงปรับเสถียรภาพ (Pa)</h2>
{table(["กรณี", "0%", "25%", "50%", "75%", "100%"], fractions)}
<p>ปรับเฉพาะแรงในสมการสถิตบนรูปทรงเดิม ขีดหมายถึงยังตัดสินเครื่องหมายไม่ได้</p>
<aside>{finding} การตรวจสถิตไม่ได้บังคับประวัติวัสดุและกฎสัมผัสครบถ้วน จึงยังยืนยัน Global FS เทียบกับ <a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">งานวิจัยนวนคร</a> หรือใช้อนุมัติแบบก่อสร้างไม่ได้</aside></section></html>"""
    (root / "Round59.html").write_text(html, encoding="utf-8")
