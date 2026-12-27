"""Self-contained Thai evidence sheet for the finite rotation arc."""

import numpy as np

from crossv6.arc58 import read
from crossv6.report51 import fmt, table
from crossv6.report57 import margin


def plot(data):
    lines = []
    for n, col in [("L6T0", "#00736a"), ("L6T0C", "#bc4d19"), ("L6T1e-08C", "#224a92")]:
        if "arc" + n not in data["arcs"]:
            continue
        rows = [r for r in read(n)["history"] if r["factor"] >= 3.5] + read("arc" + n)[
            "history"
        ]
        points = " ".join(
            f"{52 + 1.75 * (-1000 * r['crestUx'] - 100):.2f},{208 - (r['factor'] - 3.5) * 90:.2f}"
            for r in rows
        )
        lines.append(
            f'<polyline points="{points}" fill="none" stroke-width="2.3" stroke="{col}"/>'
        )
    return f"""<svg viewBox="0 0 650 245" role="img" aria-label="เส้นทางลดกำลังตามระยะเคลื่อนยอด"><rect width="650" height="245" fill="#f0f5f7"/><g font-size="14" fill="#173952">
    <path d="M52 15V208H630M52 163H630M52 118H630M52 73H630M52 28H630" fill="none" stroke="#b7c8cf"/>
    <text x="16" y="212">3.5</text><text x="16" y="168">4.0</text><text x="16" y="123">4.5</text><text x="16" y="78">5.0</text><text x="16" y="33">5.5</text>
    <text x="40" y="230">100</text><text x="215" y="230">200</text><text x="390" y="230">300</text><text x="565" y="230">400 mm</text>
    <text x="74" y="51" fill="#00736a">L6T0</text><text x="139" y="51" fill="#bc4d19">L6T0C</text><text x="221" y="51" fill="#224a92">L6T1e-08C</text></g>{"".join(lines)}</svg>"""


def plastic(root, key):
    if not (root / f"{key}-plastic.npy").exists():
        return "<p>ข้อมูลไม่ครบสองก้าว</p>"
    v = np.load(root / f"{key}-plastic.npy").max(axis=0)
    with np.load(root / f"{key}-grid.npz") as z:
        cells = z["x"][z["cells"]]
    colors = ["#dae9ec", "#91c3c0", "#198478", "#eca842", "#c75621", "#752557"]
    layers = [[] for _ in colors]
    for cell, value in zip(cells, v, strict=True):
        if cell[:, 0].max() < -2.5 or cell[:, 0].min() > 2.8 or cell[:, 1].max() < -2.2:
            continue
        i = np.searchsorted([0.01, 0.02, 0.04, 0.08, 0.16], value, side="right")
        layers[i].append(
            "M"
            + " ".join(f"{302 + 126 * x:.2f},{40 - 126 * y:.2f}" for x, y in cell)
            + "Z"
        )
    shapes = []
    for j, (col, group, lab) in enumerate(
        zip(
            colors,
            layers,
            ["&lt;1%", "1–2%", "2–4%", "4–8%", "8–16%", "≥16%"],
            strict=True,
        )
    ):
        shapes.append(
            f'<path d="{"".join(group)}" fill="{col}" stroke="#163949" stroke-width=".18"/><rect x="{10 + j * 108}" y="317" width="18" height="14" fill="{col}"/><text x="{35 + j * 108}" y="330" font-size="14">{lab}</text>'
        )
    return f"""<svg viewBox="0 0 650 342" role="img" aria-label="เขตความเครียดเฉือนพลาสติก"><clipPath id="soil"><rect width="650" height="300"/></clipPath><rect width="650" height="300" fill="#eff5f8"/>{"".join(shapes)}<path d="M22 15v5h126v-5" stroke="#14344d" fill="none"/><text x="65" y="14" font-size="13">1 m</text></svg>""".replace(
        '<path d="M', '<path clip-path="url(#soil)" d="M'
    )


def export(data, root):
    pathrows = []
    transfers = []
    arcrows = []
    checks = []
    for n, d in data["paths"].items():
        if "last" not in d:
            pathrows.append([n, "—", "—", "—", "—", "—", d["stop"]])
            continue
        r = d["last"]
        pathrows.append(
            [
                n,
                fmt(d["service"]["crestUx"], 1000),
                fmt(r["crestUx"], 1000),
                fmt(r["minScaled"]),
                r.get("switched", "—"),
                fmt(r["frictionUse"], 100),
                d["stop"],
            ]
        )
    for n, d in data["transfer"].items():
        transfers.append(
            [
                n,
                d["selected"],
                *[fmt(x) for x in d.get("minScaled", [None, None])],
                *[fmt(d.get(x)) for x in ("crestPct", "normalPct", "pressurePct")],
            ]
        )
    continued = []
    for key, d in data["arcs"].items():
        if "resume" in d:
            z = d["resume"]
            last = z["history"][-1] if z["history"] else d["retry"]["row"]
            continued.append(
                [
                    key[3:],
                    len(z["history"]),
                    fmt(last["factor"]),
                    fmt(last["crestUx"], 1000),
                    fmt(last["minScaled"]),
                    fmt(last["slope"]),
                    margin(z["static"]["reference"]),
                    z["stop"],
                ]
            )
        r = d.get("last", {})
        code = key[3:]
        arcd = d.get("atMM", {})
        arcrows.append(
            [
                code,
                f"{d['count']}/{d['cuts']}",
                fmt(arcd.get("250")),
                fmt(arcd.get("200")),
                fmt(r.get("factor")),
                fmt(r.get("crestUx"), 1000),
                fmt(d.get("minSlope")),
                d["stop"],
                fmt(d.get("retry", {}).get("row", {}).get("factor")),
            ]
        )
        c = d["static"]
        checks.append(
            [
                code,
                margin(data["paths"][code.removesuffix("half")]["static"]["reference"]),
                margin(c["reference"]),
                margin(c["withoutJump"]),
                f"{c['error']:.1e}",
                " ".join("✓" if x else "×" for x in r.get("plasticLinks", [])) or "—",
            ]
        )
    key = next(
        (
            n
            for n in ["arcL6T0C", "arcL5T0C", "arcL6T0"]
            if "regions" in data["arcs"].get(n, {})
        ),
        None,
    )
    recovery = sum(
        bool(d.get("retry", {}).get("accepted")) for d in data["arcs"].values()
    )
    tried = sum("retry" in d for d in data["arcs"].values())
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow 58 • นวนคร</title><style>
body{{font:16px/1.48 Arial,sans-serif;color:#14334b;max-width:940px;padding:15px;margin:auto}}
header{{font-weight:bold;letter-spacing:1px;color:#00746e;border-top:5px solid;padding-top:10px}}h1,h2,p{{margin:.58em 0}}h1{{font-size:1.65em}}h2{{font-size:1.2em}}div{{overflow:auto}}table{{width:100%;border-collapse:collapse;font-size:.9em;font-variant-numeric:tabular-nums}}td,th{{white-space:nowrap;padding:6px;text-align:right}}td:first-child,th:first-child{{text-align:left}}th{{background:#133751;color:white}}tr:nth-child(even){{background:#eaf4f5}}aside{{padding:10px;border-left:4px solid #b64717;background:#fff2e1}}a{{color:#006568}}svg{{width:100%;display:block}}section{{break-before:page;margin-top:28px}}
@media print{{body{{font-size:13px;padding:0}}section{{margin:0}}td,th{{padding:4px}}div{{overflow:visible}}}}
</style><header>GEOFLOW  /  58  •  01</header>
<h1>นวนคร · การสัมผัสผ่านมุมและการเปลี่ยน Mesh</h1>
<p>จำลองฐานแข็งกว้าง 1.30 ม. ระดับดินสมมติ +3.80 ม.รทก. เพิ่มน้ำถึง +5.20 ม.รทก. แล้วคงไว้ 120 วัน คำนวณน้ำและการเสียรูปพร้อมกันจนถึงวันที่ 211 จากนั้นตรึงแรงดันน้ำขณะลดกำลัง</p>
<h2>ผลก่อนเข้าสู่ Arc-Length ที่ตัวคูณ F = 4</h2>
{table(["กรณี", "ยอดวัน 211 มม.", "ยอด F4 มม.", "J สเกล", "เปลี่ยนหน้า", "ใช้แรงเสียดทาน %", "สถานะ"], pathrows)}
<p>L5 และ L6 มี 3,366 และ 3,596 เซลล์ T0 ปิดทางน้ำตามแนวสัมผัส ส่วน T1e-08 กำหนดค่าส่งผ่านน้ำ 10⁻⁸ ม²/วินาที C ใช้การเปลี่ยนหน้าสัมผัสผ่านบริเวณมุมกว้างด้านละ 1 มม. ตัวเลขเปลี่ยนหน้านับจุดที่เปลี่ยนประเภทจากจุดอ้างอิง รวมจุดที่ไม่รับแรง</p>
<h2>การคัดเลือก Mesh จากประวัติที่คำนวณซ้ำ</h2>
{table(["ต้นทาง", "เลือก", "J เดิม", "J ใหม่", "Δยอด %", "Δแรงตั้งฉาก %", "Δแรงดัน %"], transfers)}
<p>ถ้า J สเกลต่ำกว่า 0.20 จะทดสอบตาข่ายที่ลดความละเอียดรอบปลายฐาน คำนวณประวัติใหม่ตั้งแต่เริ่ม แล้วเปลี่ยนเมื่อคุณภาพดีขึ้นและผลต่างทั้งสามต่ำกว่า 1%, 2%, 5% ตามลำดับ ขีดหมายถึงไม่ทดสอบหรือข้อมูลไม่ครบ</p>
<aside>การเปลี่ยน Mesh มีสองระดับและตรวจที่ F = 4 วิธีนี้ยังไม่สร้างเซลล์รูปทรงอิสระระหว่างทุกก้าว</aside>
<section><header>GEOFLOW  /  58  •  02</header>
<h1>เส้นทางสมดุลหลัง F = 4</h1>
<p>แกนตั้งเป็นตัวคูณลดกำลัง แกนนอนเป็นระยะเคลื่อนไปทางซ้ายของยอดกำแพง เริ่มจาก F = 3.5 เส้นที่ซ้อนกันอ่านค่าได้จากตาราง</p>
{plot(data)}
{table(["กรณี", "รับ/ตัด", "F 250 มม.", "F 200 มม.", "F ท้าย", "ยอด มม.", "ลาดต่ำสุด", "หยุด", "ลองซ้ำ"], arcrows)}
<p>รับ/ตัด นับก้าวที่รับและจำนวนครั้งที่ลดก้าว half เริ่มด้วยก้าวครึ่งหนึ่ง ค่า F ที่ระยะกำหนดได้จากการแทรกค่าระหว่างสองก้าว ลาดต่ำสุดคือการเปลี่ยน F ต่อระยะทางในระนาบที่ปรับสเกลแล้ว ค่าบวกบอกว่า F ยังเพิ่มในทุกก้าวที่รับไว้</p>
<p>quality หยุดเมื่อคุณภาพต่ำกว่า 0.04 ส่วน drift หยุดเมื่อยอดเคลื่อนเกิน 390 มม. cutback หมายถึงลดขนาดก้าวแล้วยังแก้ไม่ได้ และ budget หมายถึงครบจำนวนก้าวที่กำหนด ลองซ้ำแสดง F ที่แก้ได้บนระนาบเดิมเมื่อเริ่มจากรูปทรงล่าสุดที่ผ่าน ขีดหมายถึงไม่มีผลที่ยืนยันได้</p>
<aside>จุดสิ้นสุดบอกขอบเขตการคำนวณ ยังไม่ยืนยัน Global FS จากแบบจำลองนี้</aside></section>
<section><header>GEOFLOW  /  58  •  03</header>
<h1>ความเครียดเฉือนพลาสติกและการตรวจที่ 6.717</h1>
<p>{key[3:] if key else "—"} · ค่าร่วมของสองก้าวสุดท้ายต่อหนึ่งหน่วยระยะก้าว หลังหักผลการหมุนออก เลือกค่าต่ำกว่าที่จุดเดียวกันก่อนหาค่าสูงสุดในแต่ละเซลล์</p>
{plastic(root, key) if key else ""}
{table(["กรณี", "ที่รูป F4", "รูปท้าย", "ตัดแรงปรับ", "คงเหลือสูงสุด", "แนวเชื่อม"], checks)}
<p>สามคอลัมน์แรกหลังชื่อกรณีแสดงค่า dual หน่วย kPa เมื่อทดสอบ 6.717 บนรูปทรงที่ตรึงไว้ ค่าบวกแสดงว่าไม่ผ่าน ค่าลบใช้เมื่อยืนยันด้าน primal แล้ว คงเหลือสูงสุดตรวจสมดุลแรงและโมเมนต์ต่อความยาวหนึ่งเมตร สัญลักษณ์แนวเชื่อมแสดงการเชื่อมฐานถึงผิวดินที่ 1%, 2%, 4%, 8% ตามลำดับ</p>
<aside>การตรวจสถิตไม่บังคับประวัติดินและกฎสปริงครบ จึงใช้ยืนยันค่า 6.717 จาก<a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">งานวิจัยนวนคร</a> หรืออนุมัติแบบไม่ได้</aside></section>
<section><header>GEOFLOW  /  58  •  04</header>
<h1>การกู้ก้าวที่เคยแก้สมดุลไม่สำเร็จ</h1>
<p>เมื่อการทำนายตำแหน่งจากสองก้าวก่อนหน้าหยุดลง ทดลองเริ่มจากรูปทรงล่าสุดที่ผ่าน โดยรักษาระนาบควบคุมเดิม ค่ากำลังดินเริ่มต้นเดิม และเกณฑ์สมดุลเดิม ผ่าน {recovery} จาก {tried} กรณี ผลหน้าที่ 2 และ 3 เป็นผลก่อนกู้ก้าว</p>
<h2>เส้นทางมุมฐานหลังเปลี่ยนค่าเริ่มต้น</h2>
{table(["กรณี", "ก้าวเพิ่ม", "F ท้าย", "ยอด มม.", "J สเกล", "ลาดท้าย", "dual kPa", "หยุด"], continued)}
<p>หลังลองซ้ำสำเร็จ ใช้รูปทรงที่ผ่านเป็นจุดเริ่มคำนวณก้าวถัดไป กำหนดระยะก้าวเริ่มต้น 0.22 และลดครึ่งหากจำเป็น คอลัมน์ dual ประเมินที่ 6.717 บนรูปทรงปลายทางหลังเดินหน้าต่อ</p>
<h2>ข้อจำกัดเมื่อนำผลไปเปรียบเทียบ</h2>
<p>เมื่อจุดเริ่มต้นการแก้สมการต่างกัน ระยะทางที่คำนวณได้อาจต่างกันมาก จึงควรเปรียบเทียบที่ระยะเคลื่อนเดียวกัน การยืนยันจุดวิบัติยังต้องตรวจว่าแรงต้านเข้าสู่ขีดจำกัดและกลไกการเสียรูปคงอยู่โดยไม่ขึ้นกับขนาดก้าวหรือวิธีเริ่มต้น</p>
<aside>ยังไม่มีค่า Global FS ที่ยืนยันได้ ห้ามใช้ตัวคูณสุดท้ายแทนผลตรวจความปลอดภัยของโครงสร้างจริง</aside></section></html>"""
    (root / "Round58.html").write_text(html, encoding="utf-8")
