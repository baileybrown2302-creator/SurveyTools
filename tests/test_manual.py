"""How-To Manual card on the home page: one PDF at manual/, reachable from main, beta, demo and the Office copy."""
import os
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = os.path.join(ROOT, 'manual', 'Field_Tools_Manual.pdf')


def test_manual_pdf_is_a_pdf():
    with open(PDF, 'rb') as f:
        assert f.read(5) == b'%PDF-'


@pytest.mark.parametrize('path', ['index.html', 'beta/index.html', 'demo/app/index.html', 'desktop/app/index.html'])
def test_manual_card_points_at_the_one_pdf(new_page, path):
    pg = new_page()
    pg.goto(pg.base + path)
    pg.wait_for_selector('#manualCard')
    url = pg.evaluate('MANUAL_URL')
    assert url == pg.base + 'manual/Field_Tools_Manual.pdf'
    status = pg.evaluate('u => fetch(u).then(r => r.status + " " + r.headers.get("content-type"))', url)
    assert status == '200 application/pdf'


def test_open_and_save(new_page):
    pg = new_page(downloads=True)
    pg.goto(pg.base + 'index.html')
    with pg.context.expect_page() as pop:
        pg.click('#manualCard button.primary')
    assert pop.value.url.endswith('/manual/Field_Tools_Manual.pdf')
    with pg.expect_download() as dl:
        pg.click('#manualSaveBtn')
    assert dl.value.suggested_filename == 'Field_Tools_Manual.pdf'
    pg.wait_for_function('!document.getElementById("manualSaveBtn").disabled')
    assert 'Save' in pg.inner_text('#manualSaveBtn')


QUICK = os.path.join(ROOT, 'manual', 'Field_Tools_Quick_Start.pdf')


def test_quick_start_pdf_is_a_pdf():
    with open(QUICK, 'rb') as f:
        assert f.read(5) == b'%PDF-'


@pytest.mark.parametrize('path', ['index.html', 'beta/index.html', 'demo/app/index.html', 'desktop/app/index.html'])
def test_quick_start_card_points_at_the_one_pdf(new_page, path):
    pg = new_page()
    pg.goto(pg.base + path)
    pg.wait_for_selector('#quickCard')
    url = pg.evaluate('QUICK_URL')
    assert url == pg.base + 'manual/Field_Tools_Quick_Start.pdf'
    status = pg.evaluate('u => fetch(u).then(r => r.status + " " + r.headers.get("content-type"))', url)
    assert status == '200 application/pdf'


def test_quick_start_open_and_save(new_page):
    pg = new_page(downloads=True)
    pg.goto(pg.base + 'index.html')
    with pg.context.expect_page() as pop:
        pg.click('#quickCard button.primary')
    assert pop.value.url.endswith('/manual/Field_Tools_Quick_Start.pdf')
    with pg.expect_download() as dl:
        pg.click('#quickSaveBtn')
    assert dl.value.suggested_filename == 'Field_Tools_Quick_Start.pdf'
    pg.wait_for_function('!document.getElementById("quickSaveBtn").disabled')
    assert 'Save' in pg.inner_text('#quickSaveBtn')
