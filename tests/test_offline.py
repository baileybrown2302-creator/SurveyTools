"""Offline copy (sw.js): a fresh install or update, then no signal. Pages opened for the first time offline must still save and read data."""
import functools, socketserver, threading
import pytest
from conftest import ROOT, _Quiet


@pytest.mark.parametrize('scope', ['', 'beta/'])
def test_saved_data_works_offline_right_after_install(browser, scope):
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(_Quiet, directory=ROOT))
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{httpd.server_address[1]}/{scope}'
    ctx = browser.new_context(viewport={'width': 430, 'height': 900})
    try:
        pg = ctx.new_page()
        pg.goto(base)
        pg.evaluate("navigator.serviceWorker.ready.then(r => r.active.state === 'activated' || new Promise(ok => r.active.onstatechange = e => e.target.state === 'activated' && ok()))")
        httpd.shutdown()
        httpd.server_close()
        errors = []
        pg.on('pageerror', lambda e: errors.append(f'{pg.url}: {e}'))
        for page in ('project_manager.html', 'controlpoints.html', 'leveling.html'):
            pg.goto(base + page)
            assert pg.evaluate("typeof ftSetSetting") == 'function', f'{page}: db.js is not in the offline copy'
        pg.evaluate("ftSetSetting('offlineTest', 'kept')")
        pg.reload()
        assert pg.evaluate("ftGetSetting('offlineTest')") == 'kept'
        assert not errors, errors
    finally:
        ctx.close()
        httpd.server_close()
