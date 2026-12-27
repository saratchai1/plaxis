"""Offline browser regression. Requires Python Playwright, Chromium and Node 20+."""
from pathlib import Path
import csv
import json
import os
import shutil
import subprocess
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
artifacts = root / 'runs' / 'browser'
artifacts.mkdir(parents=True, exist_ok=True)
port = int(os.environ.get('WORKBENCH_TEST_PORT', '3748'))
url = f'http://127.0.0.1:{port}/'
subprocess.run(['node', 'scripts/workbench.mjs'], cwd=root, check=True)
server = subprocess.Popen(['node', 'scripts/dev.mjs', '--host', '127.0.0.1', '--port', str(port)], cwd=root)


def exercise(browser):
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(15000)
    page.goto(url)
    pick = lambda name: page.locator(f'nav [href="#{name}"]').click()
    shot = lambda name: page.screenshot(path=artifacts / (name + '.png'))
    page.locator('#phase').select_option('high')
    page.locator('#mesh').check()
    page.click('#cut')
    page.click('#orbit')
    page.wait_for_timeout(300)
    shot('dashboard')
    pick('site')
    page.click('#bore-example')
    source = page.locator('#bore-csv').input_value()
    page.locator('#bore-file').set_input_files({
        'name': 'borelogs.csv', 'mimeType':'text/csv','buffer':source.encode()})
    page.click('#bore-plot')
    expect(page.locator('#intervals tbody tr')).to_have_count(4)
    page.click('#bore-project')
    expect(page.locator('#mapping-status')).to_contain_text('datum')
    page.fill('#datum','Trial-MSL')
    with page.expect_download() as evt:
        page.click('#bore-project')
    bore_path=artifacts / evt.value.suggested_filename
    evt.value.save_as(bore_path)
    assert json.loads(bore_path.read_text())['project']['layers'][-1]['bottomElevation']==78
    page.click('#member-example')
    page.click('#member-plot')
    expect(page.locator('#members tbody tr')).to_have_count(2)
    shot('site')
    pick('benchmarks')
    for tier, count in [('',54), ('B',6), ('C',3), ('A',45), ('TEAMG',80)]:
        page.select_option('#tier', tier)
        expect(page.locator('#tasks tbody tr')).to_have_count(count)
    data = json.loads((root/'web/workbench-data/summary.json').read_text())
    release = data.get('v7-development', {})
    full = release.get('trackA') or data.get('benchmark-summary')
    numeric = full or data.get('numerical-tier-a')
    if numeric:
        page.select_option('#tier','' if full else 'A')
        expect(page.locator('#tasks tbody tr:has-text("GRADED")')).to_have_count(
            sum(t['status']=='GRADED' for t in numeric['tasks']))
        assert numeric['timestamp'] in page.locator('#bench-note').inner_text()
        if not full:
            assert page.locator('#scores b').first.inner_text() == '—'
        shot('benchmarks')
    if 'v6-track-b' in data:
        page.select_option('#track','B')
        expect(page.locator('#tasks tbody tr')).to_have_count(54)
        assert release.get('trackB', data['v6-track-b'])['timestamp'] in page.locator('#bench-note').inner_text()
        if release:
            expect(page.locator('#bench-note')).to_contain_text(release['release'])
        page.select_option('#track','C')
        expect(page.locator('#scores')).to_be_hidden()
        expect(page.locator('#tasks tbody tr')).to_have_count(len(data['v6-isolation']['rows']))
        expect(page.locator('#bench-note')).to_contain_text('No live AI provider score')
        page.select_option('#track','A')
    # Schema-only fixture with no grades or trial data.
    page.locator('#comparison').set_input_files({
        'name':'comparison.json', 'mimeType':'application/json',
        'buffer':b'{"overall":{"agents":{},"comparisons":[]}}'})
    expect(page.locator('#compared')).to_contain_text('bootstrap interval')
    pick('drawdown')
    page.select_option('#scenario', index=4)
    expect(page.locator('#history tbody tr')).to_have_count(31)
    shot('drawdown')
    if (root / 'web/workbench-data/day30.html').exists():
        with page.expect_popup() as popup:
            page.locator('#playback a').click()
        playback=popup.value
        playback.on('pageerror', lambda error: errors.append(str(error)))
        expect(playback.locator('#timeFrameLabel')).to_contain_text('Saved FEM result · day 1')
        playback.locator('#timeNext').click()
        expect(playback.locator('#timeFrameLabel')).to_contain_text('Saved FEM result · day 2')
        playback.locator('#timePlay').click()
        expect(playback.locator('#timeFrameLabel')).to_contain_text('Visual interpolation')
        playback.locator('#timePlay').click()
        playback.locator('#timeSlider').evaluate('e=>{e.value=30;e.dispatchEvent(new Event("input"))}')
        expect(playback.locator('#timeFrameLabel')).to_contain_text('Saved FEM result · day 30')
        playback.screenshot(path=artifacts/'day30.png')
        playback.close()
    page.select_option('#scenario', index=7)
    expect(page.locator('#history')).to_contain_text('line search')
    page.select_option('#scenario', index=12)
    expect(page.locator('#history')).to_contain_text('Krylov target')
    expect(page.locator('#history tbody tr')).to_have_count(4)
    pick('verification')
    page.click('#verify')
    expect(page.locator('#checks tbody tr:has-text("Pass")')).to_have_count(5)
    pick('assistant')
    initial = page.locator('#prompt').input_value()
    page.fill('#prompt','วิเคราะห์การทรุดตัวของดิน')
    expect(page.locator('#solve')).to_be_disabled()
    page.fill('#prompt',initial)
    page.click('#solve')
    expect(page.locator('#evidence')).to_be_visible(timeout=30000)
    shot('assistant')
    pick('studio')
    studio = page.frame_locator('#studio')
    studio.locator('#project-file').set_input_files(bore_path)
    expect(studio.locator('[data-select-layer="logged-1"]').first).to_be_visible()
    studio.locator('[data-mode="mesh"]').click()
    studio.locator('input[value="coarse"]').check()
    studio.locator('#run-analysis').click()
    expect(studio.locator('#export-json')).to_be_enabled(timeout=90000)
    studio.locator('#projection').select_option('perspective')
    studio.locator('[data-view-field]').select_option('syy')
    studio.locator('[data-action="actual"]').click()
    studio.locator('#view-basis').select_option('increment')
    studio.locator('#toggle-vectors').check()
    studio.locator('#deform-scale').press('End')
    studio.locator('#section-z').select_option(index=1)
    expect(studio.locator('#amplification')).to_contain_text('increment ×200')
    studio.locator('#phase-play').click()
    before = studio.locator('#scene-phase').text_content()
    page.wait_for_timeout(1500)
    studio.locator('#phase-play').click()
    assert before != studio.locator('#scene-phase').text_content()
    shot('results')
    for item in ['save-png','save-section','export-json','export-csv','export-english','export-report','save-project']:
        with page.expect_download() as evt:
            studio.locator('#'+item).click()
        path = artifacts / evt.value.suggested_filename
        evt.value.save_as(path)
        assert path.stat().st_size > 128, path
        if item == 'save-section':
            rows = list(csv.DictReader(path.open()))
            assert len(rows)>10 and len({r['z_m'] for r in rows}) == 1
        if item == 'export-json':
            results = json.loads(path.read_text())
            assert all(c['solver']['relativeResidual'] < 1e-8 for c in results['cases'])
        if item == 'export-english':
            assert results['projectHash'] in path.read_text()
            report = browser.new_page()
            report.set_content(path.read_text())
            report.pdf(path=artifacts / 'report.pdf', format='A4')
            report.close()
    studio.locator('#project-file').set_input_files(path)
    expect(studio.locator('#export-json')).to_be_disabled()
    pick('records')
    expect(page.locator('#trail')).to_contain_text('Solved')
    page.set_viewport_size({'width':390,'height':844})
    pick('project')
    page.wait_for_function('''() => {
      const c = document.getElementById("preview");
      return c.width > 300 && c.getContext("2d").getImageData(c.width/2,c.height/2,1,1).data[3]>0;
    }''')
    shot('mobile')
    assert page.evaluate('document.body.scrollWidth <= window.innerWidth')
    assert not errors, errors
    print('PASS dashboard, borehole mapping, member register, 54+80 catalog, day 30, plastic retry, verification, column, 3D solve, playback, section, exports, PDF, import, audit and mobile')


try:
    for _ in range(60):
        if server.poll() is not None:
            raise RuntimeError('Dev server failed to start')
        try:
            with urlopen(url, timeout=2):
                break
        except OSError:
            time.sleep(0.1)
    with sync_playwright() as playwright:
        instance = playwright.chromium.launch(executable_path=shutil.which('chromium'))
        exercise(instance)
        instance.close()
finally:
    server.terminate()
    server.wait(timeout=8)
