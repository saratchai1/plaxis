"""Thai wall report and SI outputs for the seepage study."""

import csv
import json

from crossv6.report51 import fmt, table


def chart(root):
    lines = []
    for i, color in enumerate(["#8a3b0b", "#0f6689", "#128364"]):
        r = json.loads((root / f"flow{i}6.json").read_text())
        points = " ".join(
            f"{44 + x * 210:.2f},{162 - 100 * y:.2f}"
            for x, y in zip(r["distance"], r["trace"], strict=True)
        )
        lines.append(
            f'<polyline points="{points}" fill="none" stroke="{color}" stroke-width="2"/><text x="{65 + 180 * i}" y="14" fill="{color}">flow{i}6</text>'
        )
    return f"""<svg viewBox="0 0 650 197" role="img" aria-label="ความสูงแรงดันน้ำส่วนเกินตามระยะสัมผัส"><rect x="191" y="22" width="273" height="140" fill="#e2eff6"/><path d="M44 22V162H611M44 92H611M44 22H611" fill="none" stroke="#a4bcca"/><text x="5" y="26">1.4</text><text x="5" y="96">0.7</text><text x="5" y="164">0</text><text x="45" y="183">ซ้าย</text><text x="238" y="183">ใต้ฐาน 1.30 ม.</text><text x="571" y="183">ขวา</text>{"".join(lines)}</svg>"""


def export(data, root):
    cases = data["cases"]
    flow = []
    static = []
    arcs = []
    recover = []
    with (root / "service.csv").open("w", newline="") as out:
        w = csv.writer(out)
        w.writerow(
            [
                "case",
                "day",
                "dt_s",
                "head_m",
                "crest_m",
                "uplift_N_per_m",
                "leftOut_m2",
                "rightIn_m2",
                "waterError_m2",
                "residual",
            ]
        )
        for n in cases:
            d = json.loads((root / f"{n}.json").read_text())
            for t in d["history"]:
                w.writerow(
                    [
                        n,
                        t["day"],
                        t["dt"],
                        t["head"],
                        t["crest"],
                        t["uplift"],
                        t["water"]["leftOut"],
                        t["water"]["rightIn"],
                        t["water"]["cumulativeError"],
                        t["residual"],
                    ]
                )
    with (root / "strength.csv").open("w", newline="") as out:
        w = csv.writer(out)
        cols = [
            "factor",
            "crestUx",
            "settlement",
            "normal",
            "center",
            "frictionUse",
            "maxGap",
            "bands",
            "residual",
        ]
        w.writerow(["case", "phase", *cols])
        for n in cases:
            d = json.loads((root / f"{n}.json").read_text())
            for phase in ["reduction", "arc"]:
                for t in d.get(phase, []):
                    w.writerow([n, phase, *[t.get(k) for k in cols]])
    for n, v in data["flow"].items():
        c = cases[n]
        flow.append(
            [
                n,
                f"{v['T']:.0e}",
                fmt(v["outlet"], 86400000),
                fmt(v["steady"]["outlet"], 86400000),
                fmt(v["uplift"], 0.001),
                fmt(c["service"]["crestUx"], 1000),
                fmt(c["final"]["crestUx"], 1000),
            ]
        )
        static.append(
            [
                n,
                fmt(v["toe"]),
                fmt(v["heel"]),
                f"{v['static'][0]:.5f} – {v['static'][1]:.5f}",
                fmt(v["dualPa"], 0.001),
            ]
        )
        if c["arcStop"]:
            q = c["arc"]
            a = q[-1] if q else {}
            arcs.append(
                [
                    n,
                    len(q),
                    fmt(a.get("factor")),
                    fmt(a.get("crestUx"), 1000),
                    fmt(a.get("maxGap"), 1000),
                    fmt(a.get("frictionUse"), 100),
                    sum(all(t["bands"]) for t in q),
                    c["arcStop"],
                ]
            )
    for k, ok in data["recovery"].items():
        if not ok:
            recover.append([k, 0, "—", "—", "—", "—"])
            continue
        n = min(ok, key=lambda label: (len(cases[label]["schedule"]), label))
        u = [cases[j]["service"]["crestUx"] * 1000 for j in ok]
        recover.append(
            [k, len(ok), n, len(cases[n]["schedule"]), fmt(min(u)), fmt(max(u))]
        )
    delta = []
    for k, info in data["paired"].items():
        final = info["last"] if info["complete"] else None
        delta.append(
            [
                f"paired{k}",
                *[
                    fmt(v["crestUx"], 1000) if final else "—"
                    for v in (final["values"] if final else [None, None])
                ],
                fmt(final["change"] if final else None),
                fmt(info["service"]["change"] if info["service"] else None),
                *["ครบ" if final else "หยุด"] * 2,
            ]
        )
    for label, val in data["sensitivity"].items():
        a, b = (cases[label[:-1] + str(k) + "_" + label[-1]] for k in (128, 256))
        delta.append(
            [
                label,
                *[fmt((x["final"] or {}).get("crestUx"), 1000) for x in (a, b)],
                fmt(val),
                fmt(data["matchedPrefix"][label].get("1.0")),
                a["stop"],
                b["stop"],
            ]
        )
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>GeoFlow 55 · น้ำใต้ฐานนวนคร</title>
<style>
body{{font:16px/1.5 "Noto Sans Thai",Tahoma,sans-serif;color:#163853;max-width:980px;margin:auto;padding:3vw}}small,h2{{color:#006864}}aside{{background:#fff3db;border-left:4px solid #b7670b;padding:10px}}svg{{width:100%;max-width:710px;display:block;margin:auto;font-size:15px}}div{{overflow:auto}}table{{white-space:nowrap;font-variant-numeric:tabular-nums;border-collapse:collapse;width:100%}}td,th{{text-align:right;padding:5px}}th{{background:#163853;color:white}}tr:nth-child(even){{background:#eef6f8}}td:first-child,th:first-child{{text-align:left}}
@media print{{body{{font-size:11px;padding:0}}td,th{{padding:3px}}section+section{{break-before:page}}div{{overflow:visible}}h1,h2,p{{margin:8px 0}}}}
</style><section><small>GEOFLOW / ROUND 55 · BH-3 · TYPE 3</small>
<h1>กำแพงนวนคร · การซึมตามแนวสัมผัสใต้ฐาน</h1>
<p>ดิน +3.80 ม.รทก. ตามสมมติฐาน เพิ่มระดับน้ำถึง +5.20 แล้วคงไว้ 120 วัน ค่า T คือสัมประสิทธิ์การส่งผ่านน้ำตามแนวสัมผัสที่ใช้ทดสอบ หน่วย ม²/วินาที ยังไม่มีค่าที่วัดได้จากหน้างาน</p>
<h2>ผลวันที่ 211 และหลังลดกำลัง</h2>
{table(["ชุด", "T", "ไหลออก", "คงตัว", "ยก kN/m", "ยอด มม.", "ยอด 2.50 มม."], flow)}
<p>ไหลออกเฉลี่ยก้าวสุดท้ายและค่าคงตัวคำนวณแยก หน่วยลิตร/วัน/เมตร แรงยกคิดเฉพาะแรงดันน้ำส่วนเกิน การเคลื่อนตัวติดลบคือไปทางซ้าย เลขท้ายชื่อคือระดับ Mesh</p>
<h2>ความสูงแรงดันน้ำส่วนเกิน (ม.) บน Mesh 6</h2>{chart(root)}
<h2>ตรวจสมดุลสถิตที่ตัวคูณ 6.717</h2>
{table(["ชุด", "ซ้าย ม.", "ขวา ม.", "ช่วงตัวคูณสถิต", "ขอบเขตคู่ควบ kPa"], static)}
<aside>ขอบเขตคู่ควบเป็นบวกเกิน 0.0001 kPa ทุกกรณี แบบจำลองสถิตฐานแข็งไม่รองรับตัวคูณจากงานวิจัย ยังไม่ยืนยัน Global FS ของโครงการ</aside></section>
<section><small>GEOFLOW / ROUND 55 · 02</small><h2>กรณีเดิมที่หยุดก่อนวัน 211</h2>
{table(["กรณี", "ผ่าน (วิธี)", "ตัวอย่างก้าวน้อยสุด", "ก้าว", "ยอดต่ำสุด มม.", "สูงสุด มม."], recover)}
<p>แสดงช่วงการเคลื่อนตัวของวิธีที่ผ่านถึงวัน 211 รวมวิธีที่แบ่งก้าวเวลาต่างกัน การผ่านช่วงน้ำท่วมไม่ได้หมายความว่าผ่านช่วงลดกำลัง</p>
<h2>ความไวต่อความยาวควบคุมที่ 2.50</h2>
{table(["ชุด", "ยอด 128*", "ยอด 256*", "ต่าง 2.50 %", "ต่างวัน 211 %", "หยุด 128", "หยุด 256"], delta)}
<p>* คอลัมน์แสดงระยะเคลื่อนตัวที่ยอดกำแพง (มม.) ที่ความยาวควบคุม 1/128 และ 1/256 ของช่วงฐาน 20.3125 มม. ตามลำดับ ดินชั้นบนไม่รับแรงดึง คิดผลต่างเฉพาะคู่ที่ก้าวเวลาและก้าวลดกำลังตรงกัน หารด้วยขนาดค่าที่ 1/128</p>
<p>paired ลดก้าวทั้งคู่เมื่อฝ่ายใดฝ่ายหนึ่งไม่ผ่าน ส่วนชุดอื่นลดก้าวแยกกัน budget ถึงเป้าหมาย service หยุดช่วงน้ำท่วม reduction หยุดช่วงลดกำลัง ขีดแสดงว่าไม่มีค่าหรือก้าวไม่ตรงกัน</p>
<h2>ติดตามกลไกการวิบัติด้วย Arc-Length</h2>
{table(["ชุด", "ก้าว", "ตัวคูณ", "ยอด มม.", "ช่องเปิด มม.", "เสียดทาน %", "แถบเฉือน", "หยุด"], arcs)}
<p>แถบเฉือนนับก้าวที่ผ่านทั้งสามเกณฑ์ หยุดเมื่อครบจำนวนก้าว ลดก้าวจนถึงขีดจำกัด หรือยอดกำแพงเคลื่อนเกิน 10% ของความกว้างฐาน</p>
<aside>ตัวคูณปลายทางใช้แสดงขอบเขตการคำนวณ ยังไม่ใช้รับรองการออกแบบ</aside><p><a href="https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748">งานวิจัยนวนคร</a> · ดูสมมติฐานและข้อจำกัดใน V8_ROUND55.md</p></section></html>"""
    (root / "Round55.html").write_text(html, encoding="utf-8")
