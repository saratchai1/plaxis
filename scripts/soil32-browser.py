"""Exercise the offline report and exported histories."""

import csv
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "runs"
with sync_playwright() as engine:
    browser = engine.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto((root / "soil32.html").as_uri())
    page.set_default_timeout(5000)
    for width in (1080, 375):
        page.set_viewport_size({"width": width, "height": 900})
        for index in range(3):
            page.select_option("#metric", index=index)
            page.locator("#step").press("Home")
            assert "1 / 116" in page.inner_text("#label")
            page.locator("#step").press("End")
            assert "116 / 116" in page.inner_text("#label")
            assert page.locator("#plot polyline").count() == 2
            assert "NaN" not in page.inner_text("#values")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.screenshot(path=root / f"soil32-{width}.png", full_page=True)
    with page.expect_download() as event:
        page.click("#csv")
    event.value.save_as(root / "soil32.csv")
    with (root / "soil32.csv").open() as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 232 and len(rows[0]) == 9
    assert float(rows[-1]["time_s"]) == 125000
    assert not errors, errors
    browser.close()
    print("PASS desktop/mobile, three plots, two soil histories, 232 CSV rows")
