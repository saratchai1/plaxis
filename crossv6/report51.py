"""Self-contained evidence tables for the Thai wall study."""

import csv
import json
from html import escape


def fmt(x, scale=1):
    return "—" if x is None else f"{scale * x:.3f}"


def table(head, rows):
    titles = "".join(f"<th>{v}</th>" for v in head)
    body = "".join(
        "<tr>" + "".join(f"<td>{escape(str(v))}</td>" for v in row) + "</tr>"
        for row in rows
    )
    return f"<div><table><thead><tr>{titles}</tr></thead><tbody>{body}</tbody></table></div>"


def export(root, s):
    paths = s["paths"]
    motion = []
    stops = []
    keys = [
        "factor",
        "crestUx",
        "settlement",
        "toeUx",
        "rotation",
        "rotationUx",
        "flexUx",
        "chord",
        "normal",
        "shear",
        "center",
        "frictionUse",
        "localUse",
        "slip",
        "maxGap",
        "residual",
    ]
    with (root / "motion.csv").open("w", newline="") as file:
        w = csv.writer(file)
        w.writerow(["case", *keys])
        for name, p in paths.items():
            for t in p["samples"].values():
                w.writerow([name, *[t[k] for k in keys]])
            tag = name[4:].replace("_", " / ")
            day = p["samples"].get("1.0", {})
            reduced = p["samples"].get("2.5", {})
            motion.append(
                [
                    tag,
                    p["cells"],
                    *[
                        fmt(day.get(k), 1000)
                        for k in ("crestUx", "settlement", "rotation")
                    ],
                    fmt(reduced.get("crestUx"), 1000),
                ]
            )
            stops.append(
                [
                    tag,
                    fmt(p["last"]),
                    p["rejected"],
                    sum(e["rotation"] for e in p["events"]),
                    sum(e["sliding"] for e in p["events"]),
                    p["stop"],
                ]
            )
    diff = []
    for name, rows in s["changesPct"].items():
        diff.append(
            [
                name.replace("base", "").replace("_", "/").replace("-", " → "),
                *[
                    fmt(rows.get(f, {}).get(k))
                    for f in ("1.0", "2.5")
                    for k in ("crestUx", "settlement")
                ],
            ]
        )
    crack = []
    for n, r in s["cracks"].items():
        v = r["minima"]
        crack.append(
            [
                n,
                r["tested"],
                r["shared"],
                *[fmt(v[i]["pair"][i]) if v else "—" for i in (0, 1)],
            ]
        )
    a = paths["base64_1_1"]["samples"]["2.5"]
    sheet = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GeoFlow AI · Round 51 · นวนคร</title>
<style>
body{{margin:auto;max-width:950px;padding:18px;color:#14344a;font:16px/1.52 "Noto Sans Thai",Loma,sans-serif}}
header{{color:#006c63;letter-spacing:2px;border-top:5px solid;padding-top:10px;font-weight:bold}}
h1,h2,p{{margin:10px 0}}h1{{font-size:1.55em}}h2{{font-size:1.15em;color:#006c63}}
aside{{background:#fff1d4;padding:10px;border-left:4px solid #d28214}}
div{{overflow:auto}}table{{width:100%;font-variant-numeric:tabular-nums;white-space:nowrap;border-collapse:collapse}}
td,th{{padding:4px 8px;text-align:right;border-bottom:1px solid #dbe3e9}}td:first-child,th:first-child{{text-align:left}}
th{{background:#183d58;color:white}}tbody tr:nth-child(even){{background:#ecf6f5}}
section+section{{margin-top:28px}}@media print{{body{{font-size:11.5px;line-height:1.36;padding:0}}section+section{{break-before:page;margin:0}}div{{overflow:visible}}td,th{{padding:2px 6px}}}}
</style><section><header>GEOFLOW AI · NAVANAKORN · 51 / 01</header>
<h1>ความละเอียดใต้ฐานและการเคลื่อนตัวของกำแพง</h1>
<aside>ยังยืนยัน Global FS ไม่ได้ ค่า PLAXIS 6.717 ใช้อ้างอิงตามข้อมูลผู้ใช้ งานนี้เป็นการตรวจแบบจำลองและยังใช้รับรองความปลอดภัยไม่ได้</aside>
<p>น้ำสูง 1.40 ม. คงระดับ 120 วัน อ่านผลวันที่ 211 แล้วตรึงแรงดันน้ำระหว่างลดกำลัง กรณีศึกษาใช้ μ = 0.30 ฐานกว้าง 1.30 ม. ยอดเคลื่อนไปทางซ้ายมีค่าเป็นลบ</p>
<h2>01 &nbsp; เปรียบเทียบที่โหลดเดียวกัน</h2>
<p>รหัสเรียงตามจำนวนช่วงใต้ฐาน / ระดับปรับ Mesh รอบมุม / แบบแรงดึง โดย 1 คือจำกัดที่ 64.335 kPa และ 0 คือไม่มีแรงดึงในดินชั้นบน กรณี 0 ใช้ช่วงเวลาละเอียดขึ้นหลังลงน้ำหนัก</p>
{table(["รหัส", "เซลล์", "ยอด มม.", "ทรุด มม.", "หมุน mrad", "ยอดที่ 2.50 มม."], motion)}
<h2>02 &nbsp; ความต่างสัมบูรณ์เทียบกับกรณีหลัง (%)</h2>
{table(["คู่ที่เทียบ", "ยอดวันที่ 211", "ทรุดวันที่ 211", "ยอดที่ 2.50", "ทรุดที่ 2.50"], diff)}
<p>เกณฑ์ต่ำกว่า 1% พิจารณาแยกตามตัวแปรและระดับโหลด การปรับจำนวนช่วงใต้ฐานยังเปลี่ยนจำนวนคอลัมน์ดินใต้ฐานด้วย ขีดว่างคือไม่มีคู่ผลที่คำนวณสำเร็จ</p>
<h2>03 &nbsp; ส่วนประกอบการเคลื่อนตัวที่ตัวคูณ 2.50 กรณี 64 / 1 / 1</h2>
<p>ฐานด้านซ้ายเคลื่อน {fmt(a["toeUx"], 1000)} มม. การหมุนทำให้ยอดเคลื่อน {fmt(a["rotationUx"], 1000)} มม. และการดัดของผนังเพิ่ม {fmt(a["flexUx"], 1000)} มม. รวม {fmt(a["crestUx"], 1000)} มม.</p>
<p>แรงเฉือนลัพธ์ใช้กำลังเสียดทาน {fmt(a["frictionUse"], 100)}% เมื่อรวมขนาดแรงเฉือนโดยไม่หักล้างทิศทางได้ {fmt(a["localUse"],100)}% ระยะไถลถ่วงด้วยแรงกด {fmt(a["slip"], 1000)} มม. ช่องเปิดมากสุด {fmt(a["maxGap"], 1000)} มม.</p></section>
<section><header>GEOFLOW AI · NAVANAKORN · 51 / 02</header>
<h1>กลไกการเคลื่อนตัวและน้ำในรอยแตก</h1>
{table(["รหัส", "ตัวคูณสุดท้าย", "ก้าวปฏิเสธ", "หมุนพร้อมเปิด", "ไถลเต็มฐาน", "หยุด"], stops)}
<p>นับช่วงที่มีสัญญาณต่อเนื่องสองก้าว การหมุนพร้อมช่องเปิดเพิ่มอาจเกิดก่อนวิบัติได้ budget คือครบช่วงคำนวณ cutback คือหยุดเมื่อลดก้าวถึงขีดจำกัด หน่วยนับก้าวปฏิเสธรวมเฉพาะช่วงลดกำลัง</p>
<h2>04 &nbsp; สมดุลจำกัดบนแนวเลื่อนที่กำหนด</h2>
<p>เลขหลัง crack คือความลึกรอยแตกเป็นเมตร isolatedDry คือแห้งแบบแยกน้ำ toGrade คือน้ำถึงผิวดิน flood คือเชื่อมกับน้ำท่วม ส่วน local คือการปรับแนวใกล้ค่าต่ำสุดในกรณี flood</p>
{table(["กรณี", "ตรวจ", "ผ่านร่วม", "Spencer ต่ำสุด", "M–P ต่ำสุด"], crack)}
<p>นับเฉพาะแนวที่ทั้งสองวิธีผ่านสมดุล แรงอัด ตำแหน่งแนวแรง และเปลี่ยนน้อยกว่า 1% ทุกครั้งที่เพิ่มความละเอียดจาก 48 ถึง 768 ช่วง ค่าต่ำสุดแต่ละวิธีอาจมาจากคนละแนว</p>
<aside>กำหนดรอยแตกและแรงดันน้ำในวิธีสมดุลจำกัดแยกจาก FEM ยังไม่มีหลักฐานความลึกหรือระดับน้ำจริงในรอยแตก ผลบนแนวที่เลือกจึงยังใช้แทน Global FS ไม่ได้</aside></section>"""
    sheet += explorer(paths)
    (root / "Round51.html").write_text(sheet, encoding="utf-8")


def explorer(paths):
    data = {n: p["samples"] for n, p in paths.items() if p["samples"]}
    return (
        """<section id="explore">
<style>#explore{border-top:4px solid #04776d;padding:14px 0}select,input{font:inherit;accent-color:#00746a}select{padding:5px;border:1px solid #83ada8;border-radius:4px}input{width:100%}#explore label{display:block;margin-top:12px}#bars p{margin:8px 0 2px}#bars span{display:block;height:12px;background:#00746a;border-radius:0 5px 5px 0}#bars p:nth-of-type(2)+span{background:#295b92}#bars p:nth-of-type(3)+span{background:#a45b1c}@media print{#explore{display:none}}</style>
<h2>สำรวจการเคลื่อนตัวทีละก้าว</h2>
<label>กรณี <select id="case"></select></label>
<label>ตัวคูณลดกำลัง <output id="factor"></output><input id="step" type="range" min="0" step="1"></label>
<div id="bars" aria-live="polite"></div><p id="detail"></p>
<p>ความยาวแถบเทียบกับผลรวมค่าสัมบูรณ์ของทั้งสามส่วนในก้าวเดียวกัน เลือกได้เฉพาะก้าวที่ผ่านสมดุล</p>
<script>
const data="""
        + json.dumps(data, allow_nan=False).replace("<", r"\u003c")
        + """;
const get=id=>document.getElementById(id), sel=get("case"), step=get("step");
for(const name in data) sel.add(new Option(name.replace("base","").replaceAll("_"," / "),name));
function steps(){return Object.values(data[sel.value]).sort((a,b)=>a.factor-b.factor)}
function render(){
 const t=steps()[+step.value], bars=get("bars");
 get("factor").value=t.factor.toFixed(4);
 bars.replaceChildren();
 const sum=Math.abs(t.toeUx)+Math.abs(t.rotationUx)+Math.abs(t.flexUx);
 for(const [label,v] of [["ฐานด้านซ้าย",t.toeUx],["ผลจากการหมุน",t.rotationUx],["ผลจากการดัด",t.flexUx]]){
 const p=document.createElement("p"), bar=document.createElement("span");
 p.textContent=label+"  "+(v*1000).toFixed(3)+" มม.";
 bar.style.width=(sum?Math.abs(v)*100/sum:0)+"%";
 bars.append(p,bar);
 }
 get("detail").textContent="ยอดรวม "+(1000*t.crestUx).toFixed(3)+" มม.  ·  ช่องเปิด "+(1000*t.maxGap).toFixed(3)+" มม.  ·  ใช้แรงเสียดทาน "+(100*t.frictionUse).toFixed(1)+"%  ·  รวมขนาดแรงเฉือน "+(100*t.localUse).toFixed(1)+"%";
}
function reset(){step.max=steps().length-1;step.value=0;render()}
sel.onchange=reset;step.oninput=render;sel.value="base64_1_1";reset();
</script></section></html>"""
    )
