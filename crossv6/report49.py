"""Portable Thai report for the fixed Round 49 experiment."""

from html import escape


def table(headers, rows):
    head = "".join(f"<th>{x}</th>" for x in headers)
    body = "".join(
        "<tr>" + "".join(f"<td>{escape(str(x))}</td>" for x in r) + "</tr>"
        for r in rows
    )
    return f"<div><table><tr>{head}</tr>{body}</table></div>"


def profile(pair):
    if not pair:
        return ""
    xz = pair[0]["points"]
    path = " ".join(f"{x},{z}" for x, z in xz)
    return f"""<svg viewBox="-18 -2 25 8" role="img" aria-label="แนวเลื่อนที่ผ่านทั้งสองวิธี">
    <rect x="-18" width="25" height="4" fill="#ebdfcd"/>
    <rect x="-18" y="4" width="25" height="2" fill="#c8d8d0"/>
    <path d="M0 0 V-1.4 H7 V0Z" fill="#b7ddf5"/>
    <path d="M0 -1.7 V.5 H1.3" stroke="#203c50" stroke-width=".26" fill="none"/>
    <path d="M{xz[-1][0]} 0 v{xz[-1][1]}" stroke="#047ab4" stroke-width=".15"/>
    <polyline points="{path}" stroke="#b43a1f" stroke-width=".1" fill="none"/>
    <g font-size=".48" fill="#203c50"><text x="-17" y="-.4">x = {xz[0][0]:g} m</text>
    <text x="-16" y="5.3">Soft clay · 4–11.5 m</text>
    <text x=".1" y="5.2">{xz[2][1]:g} m</text></g></svg>"""


def render(r):
    arcs = []
    for row in r["arcs"]:
        t = row["last"]
        arcs.append(
            [
                row["mu"],
                row["step"],
                "ค้างค่า" if row["lag"] else "เต็ม",
                row["accepted"],
                row["rejected"],
                f"{t['factor']:.5f}",
                f"{1000 * t['crestUx']:.3f}",
                f"{1000 * t['settlement']:.3f}",
                "ครบขั้น" if row["stop"] == "step budget" else "หยุด",
            ]
        )
    methods = []
    for item in r["methods"]:
        best = item["minimum"]
        c = item["counts"]
        methods.append(
            [
                item["method"],
                item["crack"],
                sum(c.values()),
                c.get("ok", 0),
                c.get("tension", 0),
                c.get("thrustOutside", 0),
                c.get("unresolved", 0),
                c.get("sensitive", 0),
                f"{best['checks'][-1]['factor']:.4f}" if best else "—",
            ]
        )
    factors = " / ".join(f"{s['checks'][-1]['factor']:.4f}" for s in r["pair"] or [])
    return f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>GeoFlow · Round 49</title><style>
    body{{max-width:930px;margin:24px auto;padding:0 14px;color:#14364b;font:15px/1.55 system-ui,sans-serif}}
    h1,h2{{line-height:1.3}} h2{{color:#086d65}} strong{{color:#a03f21}}
    div{{overflow:auto}}table{{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;white-space:nowrap}}
    td,th{{border-bottom:1px solid #d7e4e5;text-align:right;padding:5px}}th{{background:#e8f4f3}}
    svg{{width:100%;max-height:220px}}@media print{{body{{font-size:10pt;margin:0;padding:0}}div{{overflow:visible}}article{{break-before:page}}}}
    </style><main>GEOFLOW &nbsp; / &nbsp; ROUND 49 &nbsp; · &nbsp; NAVANAKORN
    <h1>การลดกำลังและแนวเลื่อนใต้ฐานกำแพง</h1>
    <strong>ยังยืนยัน Global FS ไม่ได้ ห้ามใช้ผลนี้รับรองงานออกแบบ</strong>
    <p>ฐาน 1.30 ม. ฝัง 0.70 ม. น้ำสูงเหนือผิวดิน 1.40 ม. คงระดับ 120 วัน สมมติระดับดิน +3.80 ม.รทก. ใช้ Mesh 1,008 เซลล์และตรึงแรงดันน้ำปลายช่วง</p>
    <h2>เส้นทางสมดุลแบบ Pseudo-arclength</h2>
    {table(["μ", "ขั้นเริ่ม", "สัมผัส", "รับ", "ปฏิเสธ", "ตัวคูณสุดท้าย", "ยอด (มม.)", "ทรุด (มม.)", "สถานะ"], arcs)}
    <p>ค่าในตารางเป็นตัวคูณลดกำลังที่แก้สมการได้ครั้งสุดท้าย นับเฉพาะขั้นหลังเริ่มใช้วิธีติดตามเส้นทาง จุดเริ่มคือ 1.25 ที่ μ = 0.45 และ 2.625 ที่ μ = 0.30</p>
    <h2>การตรวจแรงสัมผัส</h2>
    <p>แบบเต็มใช้อนุพันธ์ของกำลังเสียดทานตามแรงตั้งฉาก แบบค้างค่าละอนุพันธ์นี้ระหว่างหาทิศทางแก้ไข ทั้งสองวิธีคำนวณแรงจริงด้วยกฎคูลอมบ์เดิมทุกขั้น และตรวจซ้ำด้วยอนุพันธ์เต็มก่อนรับผล</p>
    <p>พบงานเพิ่มติดลบบางช่วง แม้สมการสมดุลลู่เข้า จึงยังสรุปเสถียรภาพจากการลู่เข้าเพียงอย่างเดียวไม่ได้</p>
    <h2>ข้อจำกัดที่มุมฐาน</h2>
    <p>ที่ μ = 0.30 ทั้งสองขนาดขั้น และ μ = 0.45 ในเส้นทางยาว พบปัญหาการคืนความเค้นบริเวณมุมฐานซ้าย เซลล์ 111 จุด 2 เมื่อนับจากศูนย์ เก็บขั้นที่ไม่ผ่านไว้ใน JSON แยกจากคำตอบที่รับได้</p>
    <article><h2>วิธีอิสระบนแนวเลื่อนหลายท่อน</h2>
    <p>ตรวจสมดุลแรงและโมเมนต์ด้วย Spencer และ Morgenstern–Price (MP) เพิ่มจำนวนชิ้นตั้งต้นจาก 48 ถึง 768 ตรวจแรงดึง แนวแรง และความไวต่อการแบ่งชิ้น</p>
    {table(["วิธี", "รอยแตก (ม.)", "แนว", "ผ่าน", "แรงดึง", "แนวแรงหลุด", "ไม่ลู่เข้า", "ไวต่อขั้น", "ต่ำสุด"], methods)}
    <p>กรณีไม่มีรอยแตกยังไม่มีแนวผ่านครบ รอยแตกน้ำเต็มลึก 0.50 ม. เป็นสมมติฐานสำหรับทดสอบความไว ยังไม่มีข้อมูลยืนยันว่าพบในพื้นที่</p>
    <h2>แนวร่วมที่ผ่านทั้งสองวิธี</h2>{profile(r["pair"])}
    <p>จาก {r["shared"]} แนวร่วม เลือกแนวที่มีค่ามากกว่าของสองวิธีต่ำที่สุด ได้ Spencer / MP เท่ากับ {factors} สีแดงแสดงแนวเลื่อน สีฟ้าแสดงน้ำ</p>
    <p>ค่าอ้างอิง <a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">PLAXIS นวนคร</a> เท่ากับ {r["reference"]} การคัดแนวที่ผ่านได้เพียงบางส่วนและการสมมติรอยแตกจำกัดการเปรียบเทียบ ผลนี้ยังใช้ระบุค่า FS ของโครงการไม่ได้</p></article></main></html>"""
