"""Portable Thai report and SI motion records."""

import csv
import json

from crossv6.report51 import fmt, table


def export(root, s):
    rows = []
    changes = []
    mech = []
    raw = {}
    keys = [
        "factor",
        "crestUx",
        "settlement",
        "rotation",
        "frictionUse",
        "center",
        "normal",
        "openWidth",
        "maxGap",
        "slip",
        "edgeMoment",
        "crackGap",
        "crackVolume",
        "rocking",
        "sliding",
        "band",
        "candidate",
    ]
    with (root / "motion.csv").open("w", newline="") as out:
        w = csv.writer(out)
        w.writerow(["case", *keys])
        for name, r in s["cases"].items():
            states = r["samples"]
            day = states.get("1.0", {})
            final = states.get("2.5", {})
            rows.append(
                [
                    name,
                    r["cells"],
                    r["recovered"],
                    fmt(day.get("crestUx"), 1000),
                    fmt(final.get("crestUx"), 1000),
                    fmt(day.get("crackGap"), 1000),
                    "หยุดก่อนครบ"
                    if r["stop"] not in ("budget", "cutback", "detached")
                    else r["stop"],
                ]
            )
            if not states:
                continue
            steps = json.loads((root / (name + ".json")).read_text())["steps"]
            last = list(states.values())[-1]
            mech.append(
                [
                    name,
                    fmt(last["factor"]),
                    fmt(last["maxGap"], 1000),
                    fmt(last["center"], 1000),
                    fmt(last["frictionUse"], 100),
                    *[
                        sum(t[k] for t in states.values())
                        for k in ("rocking", "sliding", "candidate")
                    ],
                ]
            )
            raw[name] = []
            for t in states.values():
                w.writerow([name, *[t[k] for k in keys]])
                row = next(
                    x
                    for x in reversed(steps)
                    if x["accepted"] and x["factor"] == t["factor"]
                )
                raw[name].append({**t, "pressure": row["pressure"], "gap": row["gap"]})
    for pair, d in s["percent"].items():
        changes.append(
            [
                pair,
                *[
                    fmt(d.get(f, {}).get(k))
                    for f in ("1.0", "2.5")
                    for k in ("crestUx", "settlement")
                ],
            ]
        )
    a = s["analytical"]
    gap = s["cases"]["deep"]["samples"].get("1.0", {})
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>GeoFlow AI · นวนคร · 52</title>
    <style>
    body{{font:16px/1.52 "Noto Sans Thai",Loma,sans-serif;color:#173348;max-width:950px;padding:16px;margin:auto}}
    header{{border-top:5px solid #017c6b;color:#017568;padding-top:10px;font-weight:bold;letter-spacing:2px}}
    h1,h2,p{{margin:9px 0}}h1{{font-size:1.6em}}h2{{font-size:1.17em;color:#00655b}}
    aside{{background:#fff3d7;border-left:4px solid #d58314;padding:10px}}
    div{{overflow:auto}}table{{width:100%;white-space:nowrap;border-collapse:collapse;font-variant-numeric:tabular-nums}}
    td,th{{padding:4px 7px;text-align:right;border-bottom:1px solid #d7e4ea}}td:first-child,th:first-child{{text-align:left}}
    th{{background:#173b55;color:white}}tbody tr:nth-child(even){{background:#eff7f5}}
    section+section{{margin-top:28px}}input,select{{font:inherit;accent-color:#007668}}input,svg{{width:100%}}
    @media print{{body{{font-size:11.5px;line-height:1.25;padding:0}}td,th{{padding:1px 5px}}div{{overflow:visible}}
    h1,h2,p{{margin:5px 0}}section+section{{break-before:page;margin:0}}#live{{display:none}}}}
    </style><section><header>GEOFLOW AI · NAVANAKORN · 52 / 01</header>
    <h1>การทรุดตัวและการเปิดรอยแตกในแบบจำลอง FEM</h1>
    <aside>ยังไม่ยืนยัน Global FS ค่า 6.717 เป็นผลอ้างอิงจาก PLAXIS ตามข้อมูลผู้ใช้ ไม่ใช้รับรองการออกแบบ</aside>
    <p>ฐาน 1.30 ม. แบ่ง 64 ช่วง μ = 0.30 คงระดับน้ำ 1.40 ม. นาน 120 วันหลังเตรียม 90 วันและเพิ่มระดับน้ำ 1 วัน แล้วตรึงแรงดันน้ำก่อนลดกำลัง ค่าลบหมายถึงยอดเคลื่อนไปทางซ้าย</p>
    <h2>01 &nbsp; ผลเทียบกันที่วันที่ 211 และตัวคูณ 2.50</h2>
    {table(["กรณี", "เซลล์", "ปรับทิศ", "ยอด มม.", "ยอด 2.50 มม.", "รอยแยก มม.", "หยุด"], rows)}
    <p>zero1 และ zero2 คือดินชั้นบนไม่รับแรงดึง ใช้ช่วงเวลาเดิมและครึ่งหนึ่งหลังลงน้ำหนัก ส่วน tip ใช้ขีดดึง 64.335 kPa แบ่ง Mesh ชิดมุมโดยคงโหนดเดิมไว้ ส่วน patch ขยายบริเวณละเอียดจาก tip3 โดยไม่ลดขนาดเซลล์เล็กสุด halo1 และ halo2 แบ่งแถบรอยต่อเพิ่ม ผลต่างคู่นี้สะท้อนความไวเฉพาะจุด ปรับทิศนับก้าวย่อยของ Newton ที่ใช้เมทริกซ์ปรับค่าแล้วลดความคลาดเคลื่อนสำเร็จ สมดุลสุดท้ายตรวจด้วยสมการเดิม</p>
    <p>closed และ controlFine ไม่มีรอยแตก shallow และ deep กำหนดรอยแตกลึก 0.35 และ 0.70 ม. ส่วน deepFine เพิ่มความละเอียดรอบมุม คอลัมน์รอยแยกแสดงช่องเปิดมากสุดวันที่ 211 ขีดว่างคือไม่มีผลให้เทียบ</p>
    <h2>02 &nbsp; ความต่างสัมบูรณ์เทียบกรณีหลัง (%)</h2>
    {table(["คู่กรณี", "ยอดวันที่ 211", "ทรุดวันที่ 211", "ยอด 2.50", "ทรุด 2.50"], changes)}
    <p>ความต่างของกรณีมีและไม่มีรอยแตกวัดผลของสมมติฐาน เกณฑ์การลู่เข้า 1% ใช้กับคู่ที่เปลี่ยนเฉพาะความละเอียดของ Mesh หรือเวลาเท่านั้น</p></section>
    <section><header>GEOFLOW AI · NAVANAKORN · 52 / 02</header><h1>การหมุนและการยกตัวของฐาน</h1>
    <p>แสดงตัวคูณสุดท้าย ช่องเปิดใต้ฐานมากสุด ตำแหน่งแรงกดลัพธ์วัดจากซ้าย และสัดส่วนกำลังเสียดทานที่ใช้ในก้าวสุดท้าย สามคอลัมน์ท้ายเป็นจำนวนก้าวที่มีสัญญาณตามเกณฑ์</p>
    {table(["กรณี", "ตัวคูณ", "เปิด มม.", "แรงที่ มม.", "ใช้ %", "หมุน", "ไถล", "ร่วม"], mech)}
    <p>นับการหมุนเมื่อมุมเอียงและช่องเปิดปลายฐานเพิ่มไปทางเดียวกันสองก้าว นับการไถลเมื่อใช้แรงเสียดทานลัพธ์ถึง 99.9% พร้อมเคลื่อนต่อเนื่อง เกณฑ์ร่วมต้องพบแถบเฉือนครบสามระดับพร้อมการไถลหรือการหมุนที่แรงลัพธ์ถึงขอบฐานสองก้าว</p>
    <p>budget คือครบจำนวนก้าว cutback คือหยุดเมื่อแบ่งก้าวถึงขีดจำกัด detached คือสูญเสียแรงกดทั้งฐาน การหยุดคำนวณกับสัญญาณการหมุนเพียงอย่างเดียวไม่ยืนยันการวิบัติรวม ผลการเคลื่อนตัวมากอยู่ภายใต้สมมติฐานความเครียดขนาดเล็ก</p>
    <h2>03 &nbsp; ตรวจอิสระด้วยฐานแข็งเอียงบนสปริงรับแรงอัด</h2>
    <p>เมื่อฐานเอียง 0.002 เรเดียนและสัมผัสครึ่งฐาน แรงกดรวมจาก FEM เท่ากับ {fmt(a["normal"], 0.001)} kN/m สมการสามเหลี่ยมให้ {fmt(a["expectedForce"], 0.001)} kN/m ตำแหน่งลัพธ์ {fmt(a["center"], 1000)} เทียบกับ {fmt(a["expectedCenter"], 1000)} มม. การตรวจนี้ครอบคลุมแรงสัมผัสและแขนโมเมนต์</p>
    <h2>04 &nbsp; น้ำในรอยแตก</h2>
    <p>รอยแตกอยู่ที่ x = 2.229 ม. ปลายล่างร่วมกัน สองฝั่งแยกและกลับมารับแรงกดได้ กำหนดแรงดันน้ำเท่ากับน้ำท่วมตลอดแนว กรณี deep มีน้ำในช่องเปิด {fmt(gap.get("crackVolume"), 1000)} ลิตรต่อเมตรที่วันที่ 211 ปริมาตรนี้แยกจากน้ำที่ซึมเข้าเนื้อดิน</p>
    <aside>ตำแหน่งและความลึกรอยแตกเป็นสมมติฐาน แบบจำลองยังไม่ทำนายการเริ่มหรือการขยายรอยแตก และไม่ได้จำลองการสูญเสียแรงดันตามแนวรอยแตก</aside></section>"""
    (root / "Round52.html").write_text(html + viewer(raw), encoding="utf-8")


def viewer(raw):
    return (
        """<section id="live"><header>GEOFLOW AI · CONTACT</header>
    <h2>แรงกดและช่องเปิดตามแนวฐาน</h2>
    <label>กรณี <select id="case"></select></label> · ตัวคูณ <output id="factor"></output>
    <input id="step" type="range" min="0" step="1" aria-label="ก้าวลดกำลัง">
    <p id="values" aria-live="polite"></p>
    <svg viewBox="0 0 750 330" role="img" aria-label="แรงกดและช่องเปิดใต้ฐาน"><g id="diagram"></g></svg>
    <p>กราฟแต่ละแถบปรับสเกลตามค่าสูงสุดในก้าวนั้น เส้นประแสดงตำแหน่งแรงกดลัพธ์</p>
    </section><script>
    const paths="""
        + json.dumps(raw, allow_nan=False).replace("<", r"\u003c")
        + """;
    const el=id=>document.getElementById(id),sel=el("case"),step=el("step");
    for(const name in paths) sel.add(new Option(name,name));
    function render(){
    const t=paths[sel.value][+step.value];
    el("factor").value=t.factor.toFixed(4);
    el("values").textContent="ยอด "+(t.crestUx*1000).toFixed(2)+" มม.  ·  แรงเสียดทาน "+(t.frictionUse*100).toFixed(1)+"%  ·  จุดแรงกดลัพธ์ "+(t.center*1000).toFixed(1)+" มม.";
    let out="";
    for(const [label,values,y,color] of [["แรงกด (kPa)",t.pressure.map(v=>v/1000),139,"#08796a"],["ช่องเปิด (มม.)",t.gap.map(v=>1000*v),291,"#ca6426"]]){
    const max=Math.max(...values);
    const points=values.map((v,i)=>(40+670*i/(values.length-1))+","+(y-96*v/(max||1))).join(" ");
    out+='<text x="40" y="'+(y-111)+'" font-size="19" fill="'+color+'">'+label+' · สูงสุด '+max.toFixed(3)+'</text><polygon points="40,'+y+' '+points+' 710,'+y+'" fill="'+color+'" opacity=".8"/><path d="M40 '+y+'h670" stroke="#16364b"/>';
    }
    out+='<path d="M'+(40+670*t.center/1.3)+' 38V291" stroke="#16364b" stroke-dasharray="5 5" stroke-width="2"/>';
    for(let i=0;i<=4;i++)out+='<text x="'+(40+i*167.5)+'" y="318" font-size="17" text-anchor="middle">'+(325*i)+' มม.</text>';
    el("diagram").innerHTML=out;
    }
    function reset(){step.max=paths[sel.value].length-1;step.value=0;render()}
    sel.onchange=reset;step.oninput=render;sel.value="deep";reset();
    </script></html>"""
    )
