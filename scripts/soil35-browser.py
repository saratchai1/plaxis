"""Check the offline study and numerical evidence at two viewport widths."""

import json
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path("runs/soil35")
for name in ("wall", "transverse"):
    r = json.loads((root / (name + ".json")).read_text())
    assert r["globalFS"] is None and not r["designApproval"]
    assert max(abs(s["water"]["cumulativeError"]) for s in r["states"]) < 1e-8
    for s in r["states"]:
        if "staticReduction" in s:
            t = s["staticReduction"]
            assert 0 < t["upper"] - t["lower"] < 0.005
            assert max(a["dualResidual"] for a in t["trials"]) < 1e-6

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(offline=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto((root / "report.html").resolve().as_uri())
    page.set_default_timeout(4000)
    for width in (375, 1080):
        page.set_viewport_size({"width": width, "height": 900})
        for i, value in enumerate(["6.730", "6.692", "6.657", "6.717"], 1):
            page.select_option("#month", str(i))
            assert value in page.inner_text("#ref")
            assert page.locator("#wall tr").count() == 4
        assert "4.660" in page.inner_text("#extra")
        for pressure, error in zip(
            ["50", "100", "200"], ["4.76", "7.99", "5.42"], strict=True
        ):
            page.select_option("#pressure", pressure)
            assert error in page.inner_text("#bars")
            assert page.locator("#lab tr").count() == 5
            assert "NaN" not in page.inner_text("body")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.screenshot(path=str(root / f"screen-{width}.png"), full_page=True)
    assert not errors, errors
    browser.close()
print("Offline report passed at 375 and 1080 px")
