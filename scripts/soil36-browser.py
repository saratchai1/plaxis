"""Validate the Round 36 evidence and offline Thai views."""

import csv
import itertools
import json
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path("runs/soil36")
m = json.loads((root / "mesh.json").read_text())
assert m["globalFS"] is None and not m["designApproval"]
assert m["model"] == json.loads(Path("examples/v7-footing.json").read_text())
assert len(m["refinement"]) == 7
assert max(abs(s["water"]["cumulativeError"]) for s in m["states"]) < 1e-8
x, y = zip(*m["mesh"]["nodes"], strict=True)
for axis in (
    sorted({v for v in x if v >= 0}),
    sorted({-v - 0.7 for v in y if v <= -0.7}),
):
    assert max(b - a for a, b in itertools.pairwise(axis) if a < 1.3) < 0.21000001
with (root / "contact.csv").open() as f:
    contacts = list(csv.DictReader(f))
assert len({r["sha256"] for r in contacts}) == 9
assert all(
    float(r["maxWaterError"]) < 1e-8 and float(r["frictionUse"]) <= 1.000001
    for r in contacts
)
paths = json.loads((root / "searches.json").read_text())
assert [r["status"] for r in paths] == [
    "drift_limit",
    "base_friction_limit",
    "base_friction_limit",
]
for r in paths:
    lo, hi = r["interval"]
    assert not r["collapseConfirmed"] and 0 < hi - lo <= r["controls"]["tolerance"]
    assert r["lastAccepted"] == lo
    assert r["trials"][-1]["event"] == r["status"]
    last = 1.0
    for t in r["trials"]:
        assert t["fromFactor"] == last
        if t["accepted"]:
            assert t["converged"] and t["event"] is None
            last = t["factor"]
        if t["converged"]:
            assert t["modeResidual"] < 1e-7 and t["residual"] <= 1e-8
assert max(r["interval"][0] for r in paths[1:]) <= min(
    r["interval"][1] for r in paths[1:]
)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(offline=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto((root / "report.html").resolve().as_uri())
    page.set_default_timeout(4000)
    for width in (375, 1080):
        page.set_viewport_size({"width": width, "height": 900})
        assert page.locator("#mesh tr").count() == 7
        assert page.locator("#contact tr").count() == 9
        for i in (2, 1, 0):
            page.select_option("#case", str(i))
            assert ("5.406" if i else "2.734") in page.inner_text("#event")
            assert page.locator("#path tr").count() >= 2
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        for pressure in ("50", "200", "100"):
            page.select_option("#p", pressure)
            assert page.locator("#lab tr").count() == 5
            assert "NaN" not in page.inner_text("body")
        assert "1.59" in page.inner_text("#error")
        page.screenshot(path=str(root / f"screen-{width}.png"), full_page=True)
    assert not errors, errors
    browser.close()
print("Evidence and offline desktop/mobile report passed")
