"""Exercise the self-contained Thai report without network access."""

import json
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

data = json.loads(Path("runs/soil34/data.json").read_text())
assert len(data["cells"]) == 15
for row in data["cells"]:
    for key in ("limit", "coarse"):
        assert abs(row["prepared"] - row[key]) < 1e-4
for rows in data["cases"].values():
    assert max(abs(r["balance"]) for r in rows) < 1e-8
    assert rows[-1]["day"] == 60
    assert abs(rows[-1]["shear"] + 0.7848) < 1e-10
    assert abs(rows[-1]["moment"] + 0.654) < 1e-10

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(offline=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(Path("runs/soil34/report.html").resolve().as_uri())
    page.set_default_timeout(4000)
    for width in (375, 1080):
        page.set_viewport_size({"width": width, "height": 900})
        for i in range(6):
            page.select_option("#hole", str(i))
            assert page.locator("#lab tr").count() == (3 if i else 15)
            if not i:
                assert "12.37" in page.inner_text("#summary")
            if i == 3:
                assert "144.56" in page.inner_text("#lab")
        for case in ("slow", "time", "coarse", "fine", "lumped"):
            page.select_option("#compare", case)
            assert page.locator("#plot polyline").count() == 2
            assert "-0.654" in page.inner_text("#wall")
            assert "NaN" not in page.inner_text("body")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
print("Offline report passed at 375 and 1080 px")
