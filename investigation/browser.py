"""Validate the offline solved-state comparison with Python Playwright."""
from pathlib import Path
import shutil
import subprocess
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
directory = root / 'runs' / 'r17'
subprocess.run(['node', 'investigation/view.mjs'], cwd=root, check=True)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width': 1350, 'height': 990})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content((directory / 'comparison.html').read_text(encoding='utf-8'))
    page.set_default_timeout(5000)
    assert page.locator('tbody tr').count() == 6
    for i, days in enumerate([1, 3, 7, 15, 30, 60]):
        page.locator('#cases button').nth(i).click()
        assert int(page.locator('#day').input_value()) == days
        assert len(page.locator('#bank circle').all()) > 5
    page.locator('#axis').select_option(index=1)
    page.locator('#metric').select_option('5')
    page.locator('#scale').select_option('1')
    actual = page.locator('#bank polyline').last.get_attribute('points')
    page.locator('#scale').select_option('250')
    assert page.locator('#bank polyline').last.get_attribute('points') != actual
    page.screenshot(path=directory / 'comparison.png', full_page=True)
    page.locator('#play').click()
    page.wait_for_function("Number(document.querySelector('#day').value) > 0")
    page.locator('#play').click()
    assert not errors, errors
    with page.expect_download() as download:
        page.locator('#download').click()
    assert len(download.value.path().read_text().splitlines()) == 165
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    browser.close()
print('All six scenarios, activation, scale, animation, CSV and mobile width passed.')
