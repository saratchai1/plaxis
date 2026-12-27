"""Check the offline Thai study in Chromium."""

import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path("runs/soil33").resolve()
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto((root / "report.html").as_uri())
    page.set_default_timeout(4000)
    for width in (1080, 375):
        page.set_viewport_size({"width": width, "height": 900})
        for hole in range(1, 6):
            page.select_option("#hole", str(hole))
            for i in range(3):
                page.select_option("#load", index=i)
                assert page.locator("#plot polyline").count() == 2
                assert "NaN" not in page.inner_text("#values")
        for case in ["low", "mid", "high"]:
            page.select_option("#case", case)
            page.locator("#month").press("Home")
            for i in range(1, 5):
                assert f"{30 * i} วัน" in page.inner_text("#when")
                assert "NaN" not in page.inner_text("#wall")
                if i < 4:
                    page.locator("#month").press("ArrowRight")
        assert page.locator("#study tr").count() == 10
        assert "11.216" in page.inner_text("#wall")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.select_option("#hole", "3")
        page.select_option("#load", index=1)
        page.screenshot(path=root / f"screen-{width}.png", full_page=True)
    assert not errors, errors
    browser.close()
    print(
        "PASS offline desktop/mobile, 15 CU curves, 12 water-level/month combinations"
    )
