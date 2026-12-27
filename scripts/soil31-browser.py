"""Smoke test the self-contained Round 31 report and both CSV layouts."""

import csv
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / "runs"
with sync_playwright() as engine:
    browser = engine.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(viewport={"width": 1080, "height": 950})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto((root / "soil31.html").as_uri())
    page.set_default_timeout(4000)
    for mode, count, columns in [("strip", 120, 4), ("cell", 36, 5)]:
        page.select_option("#mode", mode)
        if mode == "cell":
            page.set_viewport_size({"width": 375, "height": 812})
            for index in range(3):
                page.select_option("#cell", index=index)
                assert page.locator("#plot polyline").count() == 2
        else:
            assert "9.4063" in page.inner_text("#values")
        page.screenshot(path=root / f"soil31-{mode}.png", full_page=True)
        page.locator("#step").press("End")
        assert f"{count} / {count}" in page.inner_text("#label")
        with page.expect_download() as event:
            page.click("#csv")
        with event.value.path().open() as f:
            rows = list(csv.reader(f))
        assert len(rows) == count + 1 and all(len(v) == columns for v in rows)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
    print(
        "PASS offline strip, three confinements, desktop/mobile, stage selection, two CSV downloads"
    )
