"""Thai diagnostic figures from accepted integration point histories."""

import numpy as np


def section(result):
    trials = [t for t in result["failureSearch"]["trials"] if t["accepted"]]
    if len(trials) < 2:
        return "<p>ขั้นที่ยอมรับไม่เพียงพอ</p>"
    a, b = trials[-2:]
    shared = np.minimum(*(np.asarray(t["localization"]["gaussShear"]) for t in (a, b)))
    threshold = result["model"]["failureSearch"]["localization"]
    active = shared.max(axis=1) >= threshold
    mesh = result["mesh"]
    vertices = np.asarray(mesh["nodes"])[mesh["elements"]]
    # Fixed 5 m by 2.6 m window. Do not rescale different cases independently.
    out = [
        '<svg role="img" aria-label="บริเวณแรงเฉือนพลาสติกซ้ำใต้ฐาน" viewBox="-2 -0.4 5 2.6" style="width:100%;display:block;background:#f1f6f8">'
    ]
    for points, on in zip(vertices, active, strict=True):
        x, y = points.T
        if x.max() < -2 or x.min() > 3 or y.max() < -2.2:
            continue
        color = "#c84726" if on else "#d4e2e9"
        out.append(
            f'<rect x="{x.min()}" y="{-y.max()}" width="{np.ptp(x)}" height="{np.ptp(y)}" fill="{color}" stroke="#fff" stroke-width=".008"/>'
        )
    w = result["model"]["wall"]
    out.append(f'<rect width="{w["width"]}" height="{w["depth"]}" fill="#19334c"/>')
    out.append(
        f'<path d="M{w["width"]} -.02 H3" stroke="#109fc2" stroke-width=".04"/></svg>'
    )
    return f"<b>ตัวคูณ {a['factor']:.4f} → {b['factor']:.4f}</b>" + "".join(out)


def table(cols, rows):
    return (
        "<div><table><tr>"
        + "".join(f"<th>{c}</th>" for c in cols)
        + "</tr>"
        + "".join("<tr>" + "".join(f"<td>{x}</td>" for x in r) + "</tr>" for r in rows)
        + "</table></div>"
    )


def num(x):
    return "—" if x is None else f"{x:.4f}"


def pct(x):
    return "—" if x is None else f"{100 * x:.2f}%"


def render(summary, figures):
    events = []
    contact = []
    for r in summary["cases"]:
        s = r["service"]
        events.append(
            [
                r["case"],
                r["cells"],
                r["mu"],
                num(r["firstPersistent"][1]),
                {
                    "unresolved": "ไม่ลู่เข้า",
                    "negative_work": "งานเพิ่มติดลบ",
                    "base_friction_limit": "แรงเสียดทานเต็มกำลัง",
                }.get(r["status"], r["status"]),
                " – ".join(map(num, r["interval"] or [])) or "—",
                pct(r["eventUse"]),
            ]
        )
        contact.append(
            [
                r["case"],
                num(s["loadedWidth"]),
                num(s["shear"] / 1000),
                num(s["capacity"] / 1000),
                pct(r["serviceUse"]),
                num(r["eventWork"]["interface"]) if r["eventWork"] else "—",
            ]
        )
    trials = []
    for i, a in enumerate(summary["independent"]):
        b = summary["withFEMPressure"][i]
        trials.append(
            [
                a["slices"],
                num(a["refinements"][-1]["factor"]),
                num(b["refinements"][-1]["factor"]),
            ]
        )
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GeoFlow · Round 48</title>
    <style>body{{font:15px/1.5 system-ui,sans-serif;color:#19334c;max-width:960px;margin:2% auto;padding:0 12px}}h1,h2{{line-height:1.15}}h2{{color:#07625a;font-size:1.2em}}table{{border-collapse:collapse;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums}}td,th{{text-align:right;padding:.28em .45em;border-bottom:1px solid #bed3dd}}th{{background:#e3f4ef}}td:first-child,th:first-child{{text-align:left}}div{{overflow:auto}}strong{{color:#953816}}@media print{{body{{font-size:9.5pt;padding:0;margin:0}}div{{overflow:visible}}}}</style>
    GEOFLOW &nbsp; / &nbsp; ROUND 48 &nbsp; · &nbsp; NAVANAKORN
    <h1>เสถียรภาพกำแพงกันน้ำ ฐานกว้าง 1.30 ม.</h1>
    <strong>ยังไม่ยืนยัน Global FS 6.717 และยังใช้รับรองงานออกแบบไม่ได้</strong>
    <p>จำลองน้ำสูง 1.40 ม. เหนือผิวดิน คงระดับ 120 วัน สมมติระดับดิน +3.80 ม.รทก. ใช้แรงดันน้ำคงที่ระหว่างลดกำลังดินและผิวสัมผัส</p>
    <h2>กลไกตามลำดับการลดกำลัง</h2>
    {table(["กรณี", "เซลล์", "μ", "แนวต่อเนื่อง", "เหตุการณ์แรก", "ช่วงตัวคูณ", "ใช้แรงเสียดทาน"], events)}
    <p>แนวต่อเนื่องแสดงตัวคูณครั้งแรกที่มีแนวเฉือนจากฐานถึงผิวดินซ้ำสองขั้นที่ยอมรับ ณ เกณฑ์ 0.0001 เครื่องหมาย — หมายถึงยังตรวจไม่พบก่อนหยุด ช่วงตัวคูณเป็นช่วงเกิดเหตุการณ์เฉพาะกรณี ไม่ใช่ค่า Global FS</p>
    <h2>แรงสัมผัสใต้ฐาน ณ วันที่ 211 และงานของผิวสัมผัสเมื่อเกิดเหตุการณ์</h2>
    {table(["กรณี", "สัมผัส (ม.)", "เฉือน (kN/m)", "กำลัง (kN/m)", "ใช้งาน", "งานปรับสเกล"], contact)}
    <p>แรงเฉือนมีเครื่องหมายตามแกนสัมผัส กำลังเท่ากับ μ คูณแรงตั้งฉากประสิทธิผล งานที่รายงานเป็นส่วนประกอบของโหมดวิกฤตหลังปรับสเกล ค่าเป็นลบเฉพาะส่วนยังไม่ยืนยันว่าดินวิบัติทั้งระบบ</p>
    <article style="break-before:page"><h2>บริเวณแรงเฉือนพลาสติกที่เกิดซ้ำในสองขั้นสุดท้ายที่ยอมรับ</h2>
    <p>สีส้มแสดงเซลล์ที่จุดอินทิเกรตเดิมมีค่าถึงเกณฑ์ทั้งสองขั้น สีน้ำเงินเข้มเป็นฐานและดินถมด้านบน กรอบภาพกว้าง 5 ม. ถึงระดับลึก 2.20 ม. แนวที่เชื่อมในภาพเพียงอย่างเดียวยังไม่ยืนยันการวิบัติ</p>
    <section style="display:grid;grid-template-columns:1fr 1fr;gap:12px">{figures}</section></article>
    <h2>ตรวจอิสระด้วยวิธีแบ่งชิ้นดินตามแนวเลื่อนวงกลม</h2>
    {table(["จำนวนชิ้นเริ่มต้น", "สมมติหัวน้ำเชิงเส้น", "ใช้แรงดันน้ำ FEM"], trials)}
    <p>ค้นหา 1,296 วงตั้งต้นและปรับแนวใกล้ค่าต่ำสุดสามรอบ วิธีนี้ให้ฐานเคลื่อนพร้อมดิน จึงไม่ครอบคลุมการลื่นที่ผิวสัมผัสหรือแนววิบัติรูปอื่น ตัวเลขทั้งสองชุดสูงกว่า <a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">ค่าอ้างอิง PLAXIS นวนคร</a> และยังใช้แทนกันไม่ได้</p></html>"""
    return html
