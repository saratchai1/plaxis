"""Exercise live H27 via the Workbench and the real Python solver."""

import json
import shutil
import subprocess
import time
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
out = root / "runs/browser-contact"
out.mkdir(exist_ok=True, parents=True)
base = "http://127.0.0.1:3897"
server = subprocess.Popen(["node", "scripts/dev.mjs", "--port", "3897"], cwd=root)
try:
    for _ in range(60):
        if server.poll() is not None:
            raise RuntimeError("Server failed to start")
        try:
            with urlopen(base, timeout=1):
                break
        except OSError:
            time.sleep(0.2)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"))
        page = browser.new_page(viewport={"width": 1200, "height": 1000})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base)
        page.locator("nav a[href='./contact.html']").click()
        page.locator("#solve").click()
        expect(page.locator("#result")).to_be_visible(timeout=50000)
        expect(page.locator("#label")).to_contain_text("64 / 96")
        page.screenshot(path=out / "contact.png", full_page=True)
        expect(page.locator("#pressure tr")).to_have_count(6)
        page.locator("#fields button").nth(4).click()
        expect(page.locator("#explain")).to_contain_text("ขนาดแรงเฉือน")
        page.screenshot(path=out / "friction.png", full_page=True)
        original = page.locator("#metrics").inner_text()
        page.locator("[name=side]").fill("1.2")
        expect(page.locator("#result")).to_be_hidden()
        expect(page.locator("#save")).to_be_disabled()
        for name, value in {
            "depth": "2.5",
            "E": "28",
            "nu": "0.3",
            "mu": "0.2",
        }.items():
            page.locator("[name=" + name + "]").fill(value)
        page.locator("[name=n]").select_option("2")
        page.locator("#solve").click()
        expect(page.locator("#result")).to_be_visible(timeout=50000)
        assert page.locator("#metrics").inner_text() != original
        with page.expect_download() as download:
            page.locator("#save").click()
        packet = json.loads(download.value.path().read_text())
        assert packet["inputs"]["side"] == 1.2 and len(packet["rock"]) == 96
        assert packet["audit"]["travel"]["states"] > 904
        assert packet["audit"]["rock"]["states"] > 384
        assert abs(packet["rock"][63]["shear_kN"] + 1.348734) < 0.0001
        assert abs(packet["rock"][63]["normal_kN"] - 139.04250) < 0.001
        page.locator("#mode").select_option("travel")
        page.locator("#fields button").nth(1).click()
        page.locator("#stops button").nth(3).click()
        expect(page.locator("#metrics")).to_contain_text("0 kN")
        page.set_viewport_size({"width": 375, "height": 812})
        page.locator("#step").press("End")
        expect(page.locator("#label")).to_contain_text("113 / 113")
        assert page.evaluate("document.documentElement.scrollWidth") <= 375
        page.screenshot(path=out / "mobile.png", full_page=True)
        api = base + "/api/contact"
        assert (
            page.request.post(
                api, data=packet["inputs"], headers={"Origin": "http://example.org"}
            ).status
            == 403
        )
        assert (
            page.request.post(
                api, data=packet["inputs"] | {"n": 7}, headers={"Origin": base}
            ).status
            == 422
        )
        page.route("**/api/contact", lambda route: route.fulfill(status=422, body="{}"))
        page.locator("#solve").click()
        expect(page.locator("#message")).to_contain_text("ไม่สำเร็จ")
        expect(page.locator("#result")).to_be_hidden()
        assert not errors, errors
        browser.close()
        print(
            "PASS contact, live changes, export, mobile, rejection and stale result guards"
        )
finally:
    server.terminate()
    server.wait(timeout=10)
