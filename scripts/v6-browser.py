"""Playwright smoke and numerical workflow checks against a fresh local server."""
from pathlib import Path
import io
import json
import os
import shutil
import subprocess
import time
from urllib.error import HTTPError
from urllib.request import urlopen, Request
from xml.etree import ElementTree
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
out = root / 'runs' / 'browser-v6'
out.mkdir(parents=True, exist_ok=True)
port = int(os.environ.get('GEOFLOW_TEST_PORT','3767'))
origin = f'http://127.0.0.1:{port}'
subprocess.run(['node','scripts/workbench.mjs'], cwd=root, check=True)
server = subprocess.Popen(['node','scripts/dev.mjs','--port',str(port)], cwd=root)


def exercise(browser,key,edited,value):
    page = browser.new_page(viewport={'width':1440,'height':1030})
    # The PDF preview calls print() on load. Headless Chromium 158 keeps that print job
    # open, so Page.printToPDF fails with "already being printed". Record the call instead.
    page.add_init_script("""(() => {
      const open = window.open;
      window.open = function (...args) {
        const preview = open.apply(this, args);
        if (preview) preview.print = () => { preview.__geoflowPrints = (preview.__geoflowPrints || 0) + 1; };
        return preview;
      };
    })()""")
    errors = []
    page.on('pageerror', lambda e:errors.append(str(e)))
    page.goto(origin+'/#calculate')
    page.set_default_timeout(25000)
    page.select_option('#calc-template',key)
    def run():
        page.click('#calc-run')
        page.wait_for_selector('#calc-state:is([data-state=solved],[data-state=error])',timeout=120000)
        state=page.locator('#calc-state')
        assert state.get_attribute('data-state')=='solved', (key,state.inner_text())
        return float(page.locator('#calc-stats').get_attribute('data-final'))
    if key=='clay':
        page.click('#calc-assist summary')
        page.fill('#calc-assist-text','อัดตัวคายน้ำ กว้าง=4 เมตร หนา=10 เมตร E=10 MPa nu=0.30 q=51 kPa k=1e-8 m/s alpha=0.9 storage=2e-8 1/Pa ระยะเวลา=30 วัน')
        page.click('#calc-assist-button')
        expect(page.locator('#calc-value-load')).to_have_value('51')
        page.click('#calc-reset')
        page.click('#calc-assist summary')
        page.click('#calc-mcp')
        expect(page.locator('#calc-status')).to_contain_text('Registered tools',timeout=20000)
    if key=='drains':
        page.select_option('#calc-lang','1')
    initial=run()
    page.fill('#calc-value-'+edited,value)
    expect(page.locator('#calc-output')).to_be_hidden()
    expect(page.locator('#calc-export')).to_be_hidden()
    updated=run()
    assert abs(initial-updated)>1e-6, (initial,updated)
    print(key,'mm before/after edit',initial,updated,flush=True)
    expect(page.locator('#calc-compare')).to_be_visible()
    page.screenshot(path=out/(key+'.png'),full_page=True)
    page.select_option('#calc-series','2')
    page.uncheck('#calc-overlay')
    for fmt in ['JSON','CSV','HTML','DOCX','PNG','VTK']:
        with page.expect_download() as event:
            page.locator('#calc-export button',has_text=fmt).click()
        download=event.value
        data=download.path().read_bytes()
        if fmt=='JSON':
            record=json.loads(data)
            assert record['values'][edited]==float(value)
            assert record['rows'][-1][1]==updated
            assert record['residual']<2e-6
            print(key,'peak balance error',record['balance']['maxAbs'],record['balance']['unit'],flush=True)
            assert record['balance']['maxAbs']<1e-4
            assert len(record['hash'])==64
        if fmt=='CSV': assert float(data.decode().splitlines()[-1].split(',')[1])==updated
        if fmt=='HTML': assert record['hash'].encode() in data
        if fmt=='PNG': assert data.startswith(b'\x89PNG')
        if fmt=='DOCX':
            with ZipFile(io.BytesIO(data)) as docx:
                assert docx.testzip() is None
                for name in docx.namelist(): ElementTree.fromstring(docx.read(name))
        if fmt=='VTK':
            lines=data.decode().splitlines()
            assert 'NaN' not in lines and 'undefined' not in lines
            count=int(lines[4].split()[1])
            cells=int(lines[5+count].split()[1])
            assert cells==record['elements']
            for line in lines[6+count:6+count+cells]:
                n,*nodes=map(int,line.split())
                assert len(nodes)==n and all(0<=i<count for i in nodes)
    with page.expect_popup() as opened:
        page.locator('#calc-export button',has_text='PDF').click()
    preview=opened.value
    expect(preview.locator('body')).to_contain_text(record['hash'])
    preview.wait_for_function('window.__geoflowPrints === 1')
    assert preview.pdf()[:4]==b'%PDF'
    preview.close()
    if key=='clay':
        with page.expect_download() as event: page.click('#calc-save')
        project=event.value.path()
        page.click('#calc-reset')
        page.locator('#calc-file').set_input_files(project)
        expect(page.locator('#calc-value-load')).to_have_value(value)
        page.set_viewport_size({'width':390,'height':850})
        assert run()==updated
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.wait_for_function("document.querySelector('#calc-plot').width < 800")
        assert page.locator('#calc-plot').bounding_box()['height']>225
        page.screenshot(path=out/'mobile.png',full_page=True)
    if key=='bank':
        with page.expect_popup() as opened:
            page.click('#calc-bank-link')
        comparison=opened.value
        comparison.wait_for_load_state()
        comparison.screenshot(path=out/'comparison.png')
        comparison.close()
    assert not errors, errors
    page.close()


try:
    for _ in range(60):
        if server.poll() is not None: raise RuntimeError('Server failed to start')
        try:
            with urlopen(origin,timeout=2): break
        except OSError: time.sleep(.1)
    for headers,payload,status in [
        ({'Origin':'https://external.invalid'},b'{}',403),
        ({'Origin':origin,'Host':'external.invalid'},b'{}',403),
        ({'Origin':origin},b'{"id":"clay","values":{}}',422),
        ({'Origin':origin},b'0'*9000,413)
    ]:
        try:
            with urlopen(Request(origin+'/api/solve',payload,{'Content-Type':'application/json',**headers}),timeout=5):
                raise AssertionError('API accepted invalid request')
        except HTTPError as error:
            assert error.code==status,error
    with sync_playwright() as driver:
        browser=driver.chromium.launch(executable_path=shutil.which('chromium'))
        for case in [('clay','load','60'),('wall','load','30'),('drains','vacuum','40'),('pile','load','600'),('bank','end','88')]:
            exercise(browser,*case)
        browser.close()
    print('PASS five editable projects, controls, API restrictions, live MCP, seven exports, mobile')
finally:
    server.terminate()
    server.wait(timeout=8)
