"""Exercise the layered site and monitoring UI against a fresh real solver process."""
import csv
import io
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from general import solve

out = root / "runs/browser-v7"
out.mkdir(parents=True, exist_ok=True)
port = int(os.getenv("GEOFLOW_SITE_TEST_PORT", "3874"))
origin = f"http://127.0.0.1:{port}"


def exercise(browser):
    page = browser.new_page(viewport={"width": 1470, "height": 1080})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(15000)
    page.goto(origin + "/#calculate")
    page.click('nav a[href="./site.html"]')
    state = page.locator("#site-state")
    expect(state).to_have_attribute("data-state", "ready")

    def download(button):
        with page.expect_download() as event:
            page.click("#" + button)
        return event.value.path().read_text(encoding="utf-8")

    def run():
        page.click("#site-run")
        page.wait_for_selector("#site-state:is([data-state=solved],[data-state=error])", timeout=120000)
        assert state.get_attribute("data-state") == "solved", state.inner_text()
        evidence = json.loads(download("site-evidence"))
        r = evidence["result"]
        assert evidence["model"] == r["model"]
        replay = solve(evidence["model"])
        assert r["sha256"] == replay["sha256"]
        for a, b in zip(r["history"], replay["history"], strict=True):
            for k in ["settlement", "pressure", "time"]:
                assert math.isclose(a[k], b[k], rel_tol=1e-10, abs_tol=1e-12)
        final_mm = float(page.get_attribute("#site-output", "data-final"))
        assert math.isclose(final_mm, replay["history"][-1]["settlement"] * 1000)
        print(r["model"]["mode"], r["mesh"]["dof"], "DOF", final_mm, "mm", flush=True)
        return r

    def capture(name):
        page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.screenshot(path=out / (name + ".png"))

    model = json.loads(download("site-json"))
    assert model == json.loads((root / "examples/v7-site.json").read_text())
    for data, source, status in [
        ({"model": model}, "https://example.org", 403),
        ({"model": {**model, "units": "mm"}}, origin, 422),
        ({"model": {**model, "nx": 99999}}, origin, 422),
        ({"model": model, "file": "/tmp/private"}, origin, 422),
    ]:
        assert page.request.post(origin + "/api/site", data=data, headers={"Origin": source}).status == status
    first = run()
    capture("site")
    exported = list(csv.DictReader(io.StringIO(download("site-csv"))))
    assert len(exported) == 20 and all(row["model_sha256"] == first["sha256"] for row in exported)
    page.press("#site-time", "Home")
    assert page.input_value("#site-time") == "0"
    page.click("#next")
    assert page.input_value("#site-time") == "1"
    page.press("#site-time", "End")
    page.click("#monitoring summary")
    form = list(csv.DictReader(io.StringIO(download("monitor-template"))))
    assert len(form) == 40 and all(not x["value"] for x in form)
    data = io.StringIO()
    writer = csv.DictWriter(data, fieldnames=form[0].keys())
    writer.writeheader()
    for i, row in enumerate(form):
        writer.writerow(dict(row, value=i / 4, uncertainty=0.25, classification="SYNTHETIC",
                             split="calibration" if i < 4 else "validation"))

    def upload(content):
        page.set_input_files("#monitor-file", {"name": "demo.csv", "mimeType": "text/csv", "buffer": content.encode()})

    upload(data.getvalue().replace("SYNTHETIC-LOCAL-01", "OTHER-DATUM"))
    expect(page.locator("#monitor-message")).to_contain_text("rejected")
    expect(page.locator("#monitor-save")).to_be_disabled()
    upload(data.getvalue())
    expect(page.locator("#monitor-save")).to_be_enabled(timeout=60000)
    report = json.loads(download("monitor-save"))
    assert report["modelSha256"] == first["sha256"] and report["classification"] == "SYNTHETIC"
    assert all(c["samples"] == 18 for c in report["channels"])
    page.select_option("#site-lang", "th")
    expect(page.locator("#monitor-stats p")).to_have_count(2)
    page.locator("#monitoring").screenshot(path=out / "instruments.png")
    pdf = page.pdf(path=out / "report.pdf", format="A4")
    assert pdf.startswith(b"%PDF")
    page.set_viewport_size({"width": 390, "height": 844})
    capture("mobile")
    page.set_viewport_size({"width": 1470, "height": 1080})
    page.fill("#site-layer-0-E", "-1")
    expect(page.locator("#site-output")).to_be_hidden()
    expect(page.locator("#monitor-save")).to_be_disabled()
    expect(page.locator("#site-run")).to_be_disabled()
    page.fill("#site-layer-0-E", "18")
    page.fill("#site-stage-1-surcharge", "100")
    page.click("#site-add-layer")
    page.click('[data-remove=layer][data-index="2"]')
    page.click("#site-add-stage")
    page.click('[data-remove=stage][data-index="2"]')
    edited = run()
    assert edited["history"][-1]["settlement"] > first["history"][-1]["settlement"]
    page.select_option("#site-mode", "3d")
    solid = run()
    assert solid["model"]["mode"] == "3d"
    capture("site-th")
    page.set_input_files("#site-open", root / "examples/v7-site.json")
    expect(page.locator("#site-mode")).to_have_value("plane_strain")
    assert run()["sha256"] == first["sha256"]
    assert not errors, errors
    print("PASS v7 browser · exports, replay, invalidation, monitoring, TH/EN and origin checks")
    page.close()


subprocess.run(["node", "scripts/workbench.mjs"], cwd=root, check=True)
server = subprocess.Popen(["node", "scripts/dev.mjs", "--port", str(port)], cwd=root,
                          env=dict(os.environ, GEOFLOW_PYTHON=sys.executable))
try:
    for _ in range(100):
        if server.poll() is not None:
            raise RuntimeError("Server exited before startup")
        try:
            with urlopen(origin + "/site.html", timeout=1):
                break
        except OSError:
            time.sleep(.1)
    else:
        raise RuntimeError("No server")
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
        exercise(browser)
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
