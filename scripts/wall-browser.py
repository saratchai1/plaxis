"""Exercise the bilingual wall studio on a real loopback server."""

import csv
import json
import os
import shutil
import subprocess
import time
from pathlib import Path
from urllib.request import urlopen

from openpyxl import load_workbook
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = root / "runs/wall-studio"
out.mkdir(exist_ok=True, parents=True)
port = int(os.getenv("WALL_PORT", "3897"))
origin = f"http://127.0.0.1:{port}"


def exercise(browser):
    page = browser.new_page(viewport={"width": 1500, "height": 960})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    page.goto(origin + "/wall.html")

    def download(key):
        with page.expect_download(timeout=20000) as d:
            page.click("#" + key)
        path = out / d.value.suggested_filename
        d.value.save_as(path)
        return path

    def wait():
        page.wait_for_selector(
            "#status:is([data-state=done],[data-state=error])", timeout=180000
        )
        assert page.locator("#status").get_attribute("data-state") == "done", (
            page.inner_text("#status")
        )

    def shot(name):
        page.screenshot(path=str(out / (name + ".png")), full_page=True)

    page.wait_for_selector("#solve")
    assert page.locator("[data-drag]").count() >= 4
    h = page.locator('[data-drag="height"]').bounding_box()
    page.mouse.move(h["x"] + 8, h["y"] + 8)
    page.mouse.down()
    page.mouse.move(h["x"] + 8, h["y"] - 5, steps=3)
    page.mouse.up()
    assert float(page.input_value('[data-path="wall.height"]')) > 1.7
    page.click("#reset")
    page.click("#add")
    assert page.locator("[data-stage]").count() == 7
    page.click("#drop")
    layers = download("csv")
    page.set_input_files("#soilFile", str(layers))
    page.click("#apply")
    page.click("#draftBtn")
    page.click("#apply")
    assert "1.8" in page.input_value("#widths")
    project = download("save")
    page.click("#solve")
    wait()
    assert page.locator("#comparison tbody tr").count() == 3
    page.select_option("#second", "2")
    for name in ("stress", "pressure", "vertical", "flux", "shear", "displacement"):
        page.select_option("#field", name)
        assert page.locator("#scene polygon").count() >= 100
    page.select_option("#scale", "5")
    page.click("#zoom")
    page.click("#play")
    page.wait_for_function("document.querySelector('#time').value==='0'")
    page.click("#play")
    page.click('[data-stage="5"]')
    page.click("#verify")
    wait()
    assert page.locator("#comparison table").count() == 2
    shot("desktop")
    record = json.loads(download("evidence").read_text())
    assert len(record["cases"]) == 3 and len(record["checks"]) == 2
    assert record["cases"][0]["model"] == json.loads(project.read_text())
    assert all(c["globalFS"] is None for c in record["cases"])
    wb = load_workbook(download("excel"), read_only=True)
    assert wb.sheetnames == ["Alternatives", "Steps", "Checks", "Scope"]
    assert wb["Alternatives"].max_row == 4
    assert wb["Checks"].max_row == 3
    assert wb["Alternatives"]["I2"].value == record["cases"][0]["sha256"]
    assert wb["Steps"].max_row == 46
    wb.close()
    with download("history").open() as file:
        assert len(list(csv.DictReader(file))) == 45
    page.evaluate("window.print=()=>{window.called=true}")
    page.click("#pdf")
    assert page.evaluate("window.called")
    pdf = page.pdf(
        path=str(out / "GeoFlow.pdf"),
        format="A4",
        print_background=True,
        margin={"top": "10mm", "left": "10mm", "right": "10mm", "bottom": "10mm"},
    )
    assert len(pdf) > 20000
    page.click("#lang")
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    shot("mobile")
    page.fill('[data-path="wall.width"]', "1.45")
    assert not page.locator("#evidence").count()
    page.set_input_files("#open", str(project))
    page.wait_for_function(
        "document.querySelector('[data-path=\"wall.width\"]').value=='1.3'"
    )
    page.check("#search")
    page.check("#static")
    page.click("#solve")
    wait()
    page.select_option("#field", "zones")
    assert page.locator("#factor option").count() > 1
    assert page.locator("#time").is_disabled()
    shot("zones")
    page.click("#solve")
    page.click("#cancel")
    assert page.locator("#status").get_attribute("data-state") == "ready"
    assert not errors, errors
    print(
        "Passed: drawing, stages, CSV, TH/EN, 3 sections, mesh/time, playback, fields, zones, cancellation, JSON, Excel, print"
    )


server = subprocess.Popen(["node", "scripts/dev.mjs", "--port", str(port)], cwd=root)
try:
    for _ in range(60):
        if server.poll() is not None:
            raise RuntimeError("Server exited")
        try:
            with urlopen(origin + "/wall.html", timeout=1):
                break
        except OSError:
            time.sleep(0.1)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        exercise(browser)
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
