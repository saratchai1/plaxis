"""Pressure preparation and two-sided drawdown sensitivity, Nava Nakorn screen."""

import csv
import json
from pathlib import Path
from statistics import mean

from general import solve
from .soil33 import material, run_cell, wall

DAY = 86400
ROOT = Path("runs/soil34")


def cu(hole=3, p=200, steps=40):
    return dict(
        units="SI", analysis="cu_path", material=material(hole, 50000.0),
        pressurePath=[dict(pressure=p * 1000, duration=3600, steps=12)],
        shear=dict(strain=0.1, duration=3600, steps=steps),
    )


def drawdown(days=1, n=4, side=6, vertical=2, transfer="consistent"):
    m = wall(side=side, base=side, vertical=vertical, steps=n)
    m.update(hydraulicTransfer=transfer, reduction=[1.25, 1.5])

    def leg(h, d):
        return dict(head=h, insideHead=0.4, ramp=True, duration=d * DAY, steps=n)

    m["stages"] += [leg(1.4, 1), leg(0, days)]
    if days < 30:
        m["stages"].append(leg(0, 30 - days))
    m["stages"].append(leg(0, 30))
    return m


def cells():
    for i in range(1, 6):
        for p in (50, 100, 200):
            old = run_cell(i, p)
            new = solve(cu(i, p))
            coarse = solve(cu(i, p, 20))
            # Independent constant-volume expression with the prepared OCR.
            ref = run_cell(i, p, ocr=new["shearStartOCR"])
            yield dict(hole=i, p=p, plot=old["peak_plot_kPa"],
                       reset=old["peak_kPa"], prepared=new["peakQ"]/1000,
                       coarse=coarse["peakQ"]/1000, limit=ref["limit_kPa"],
                       ocr=new["shearStartOCR"], sha256=new["sha256"])


def history(m):
    r = solve(m)
    if not all(row["converged"] for row in r["strengthPath"]):
        raise ValueError(r["strengthPath"])
    rows = []
    for s in r["states"]:
        rows.append(dict(
            day=s["time"]/DAY - 212, outer=s["head"], inner=s["insideHead"],
            uplift=s["baseUplift"]/1000, crest=s["crestUx"]*1000,
            shear=s["stemShear"]/1000, moment=s["stemMoment"]/1000,
            base=max(abs(x) for f in s["baseEndForces"] for x in f[1::2])/1000,
            balance=s["water"]["cumulativeError"],
            rightIn=s["water"]["rightIn"], leftOut=s["water"]["leftOut"],
            residual=s["equilibriumResidual"],
        ))
    return rows


def save(name, rows):
    with (ROOT / name).open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    ROOT.mkdir(exist_ok=True, parents=True)
    results = list(cells())
    save("cu_kPa.csv", results)
    for p in (50, 100, 200, None):
        print(p, [mean(abs(a[k]-a["plot"]) for a in results if not p or a["p"] == p)
                  for k in ("reset", "prepared")], flush=True)
    for k in ("limit", "coarse"):
        print(k, max(abs(a[k]-a["prepared"]) for a in results), flush=True)
    cases = {}
    for name, args in [
        ("fast", {}), ("slow", dict(days=30)), ("time", dict(n=8)),
        ("coarse", dict(side=4, vertical=1)), ("fine", dict(side=8, vertical=3)),
        ("lumped", dict(transfer="lumped")),
    ]:
        rows = history(drawdown(**args))
        cases[name] = rows
        save(name+".csv", rows)
        print(name, [(a["day"], round(a["uplift"], 5), round(a["crest"], 5))
                     for a in rows if a["day"] in (-1, 0, 1, 30, 60)],
              max(abs(a["balance"]) for a in rows), flush=True)
    data = json.dumps(dict(cells=results, cases=cases), allow_nan=False)
    (ROOT/"data.json").write_text(data)
    page = Path(__file__).with_name("soil34.html").read_text(encoding="utf8")
    (ROOT/"report.html").write_text(page.replace("__DATA__", data), encoding="utf8")


if __name__ == "__main__":
    main()
