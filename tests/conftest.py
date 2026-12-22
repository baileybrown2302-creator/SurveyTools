"""Shared fixtures for the SurveyTools browser tests (pytest + Playwright).

- `server`: serves the repo root over http://127.0.0.1:<port>/ (the app is plain static files).
- `new_page(width=430)`: a page in a fresh, isolated browser context (empty IndexedDB / localStorage),
  service workers blocked, requests to other hosts (map tiles, CDNs) aborted. Page errors are collected
  and the test fails at teardown if any occurred, unless the test sets `page.allow_errors = True`.
  Pass `downloads=True` to capture downloads.

Set CHROME_PATH to use an installed Chrome instead of Playwright's Chromium.
"""
import functools, http.server, os, socketserver, threading
import pytest
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@pytest.fixture(scope='session')
def server():
    handler = functools.partial(_Quiet, directory=ROOT)
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f'http://127.0.0.1:{httpd.server_address[1]}/'
    httpd.shutdown()


@pytest.fixture(scope='session')
def browser():
    with sync_playwright() as p:
        kw = {'args': ['--no-sandbox']}
        if os.environ.get('CHROME_PATH'):
            kw['executable_path'] = os.environ['CHROME_PATH']
        b = p.chromium.launch(**kw)
        yield b
        b.close()


@pytest.fixture
def new_page(browser, server):
    made = []

    def make(width=430, height=900, downloads=False):
        ctx = browser.new_context(viewport={'width': width, 'height': height}, service_workers='block', accept_downloads=downloads)
        ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(server) else r.abort())
        pg = ctx.new_page()
        pg.errors = []
        pg.allow_errors = False
        pg.on('pageerror', lambda e: pg.errors.append(f'{pg.url}: {e}'))
        pg.base = server
        made.append((ctx, pg))
        return pg

    yield make
    errs = []
    for ctx, pg in made:
        if not pg.allow_errors:
            errs += pg.errors
        ctx.close()
    assert not errs, 'JavaScript errors on the page:\n' + '\n'.join(errs)


def open_beta_with_sample(pg):
    """Open Beta's home page and wait until the sample project ("TEST – Beta Sample") is in storage."""
    pg.goto(pg.base + 'beta/index.html')
    # wait_for_function doesn't await a returned Promise (a Promise is truthy), so poll the flag from Python.
    for _ in range(80):
        if pg.evaluate("window.ftGetSetting ? ftGetSetting('betaSeed', null).then(v => !!v) : false"):
            return
        pg.wait_for_timeout(250)
    raise AssertionError('Beta sample project was not seeded within 20 s')


def export_list(pg, fmt):
    """From a structure list on screen: its Export button, then Excel / CSV of the row the Export page marks. Returns the download, back on the list."""
    pg.click('#expBtn'); pg.wait_for_selector('.xr.hit')
    with pg.expect_download() as d:
        pg.click(f'.xr.hit [data-fmt="{fmt}"]')
    d.value.path(); pg.go_back(); pg.wait_for_selector('.note-card')
    return d.value
