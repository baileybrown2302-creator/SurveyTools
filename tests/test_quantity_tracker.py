"""Quantity Tracker Exports (desktop/pages/quantity_tracker.html, Office version only): the AEB and the plan sheets go in on the page
(read by Plan Set Import in a frame over it), the SLI files come out, the same as from the Export page. Made-up PDFs from tests/data/."""
import os
import pytest
from conftest import DATA, ROOT
from test_schedules import TEXT_PDF
from test_sli_export import P, SEED, setup, sheets

AEB = os.path.join(DATA, 'sample_aeb.pdf')
PAGE = 'desktop/app/quantity_tracker.html'


def test_only_the_office_version_has_it():
    for d in ('', 'beta', 'demo/app'):
        assert not os.path.exists(os.path.join(ROOT, d, 'quantity_tracker.html'))
        assert 'Quantity Tracker Exports' not in open(os.path.join(ROOT, d, 'quantities.html'), encoding='utf-8').read()


def test_upload_both_then_export(new_page):
    """No project yet: both PDFs in one go make it, and the page is ready to export"""
    pg = new_page(1280, downloads=True); pg.goto(pg.base + 'desktop/index.html')
    pg.click('#nav a[data-page="quantity_tracker.html"]')
    f = pg.frame_locator('#frame')
    f.locator('#projSel').wait_for(); assert f.locator('#projSel').input_value() == '__new' and f.locator('#readBtn').is_disabled()
    f.locator('#aebInput').set_input_files(AEB); f.locator('#plansInput').set_input_files(TEXT_PDF)
    assert f.locator('.pick').count() == 2 and f.locator('#readBtn').inner_text() == 'Read the 2 PDFs'
    f.locator('#readBtn').click()
    r = f.frame_locator('#reader iframe')
    r.locator('#readBtn:enabled').wait_for(timeout=60000); r.locator('#schPages').fill('1-2'); r.locator('#readBtn').click()
    r.locator('#saveBtn').click(timeout=60000)
    r.locator('#npContract').fill('3999'); r.locator('#npName').fill('Tracker Sample'); r.locator('#npOk').click()
    f.locator('#savedBox').wait_for(timeout=30000)
    assert 'schedules:' in f.locator('#savedBox').inner_text() and f.locator('.pick').count() == 0
    assert 'Tracker Sample' in f.locator('#projSel').evaluate('s => s.selectedOptions[0].textContent')
    assert '2 breakouts' in f.locator('#haveAeb').inner_text() and os.path.basename(TEXT_PDF) in f.locator('#havePlans').inner_text()
    f.locator('#bkArea .box').wait_for(); assert not f.locator('#reader').is_visible()
    pg.once('dialog', lambda d: d.accept())
    with pg.expect_download() as d: f.locator('#expBtns [data-d="Lighting"]').click()
    assert d.value.suggested_filename.startswith('3999') and '_SLI_Lighting_' in d.value.suggested_filename


def test_same_file_as_the_export_page(new_page):
    """Same project, same choices: the workbook is the one the Export page makes (the tracker's macros read it)"""
    pg = new_page(1280, downloads=True); setup(pg)
    pg.on('dialog', lambda d: d.accept())
    got = []
    for page in ('desktop/app/export.html', PAGE):
        pg.goto(pg.base + page + f'?project={P}'); pg.locator('#expBtns [data-d="Lighting"]').wait_for()
        with pg.expect_download() as d: pg.click('#expBtns [data-d="Lighting"]')
        _, sh = sheets(d.value.path()); sh['INFO'] = [r for r in sh['INFO'] if not any(':' in str(c) and '/' in str(c) for c in r)]     # the time of export
        got.append(sh)
    assert got[0] == got[1] and len(got[0]['QUANTITIES']) > 5
    # only SLI: none of the Export page's other files
    assert pg.locator('#bkExp, #singles').count() == 0


def test_back_without_saving_and_wrong_files(new_page):
    pg = new_page(1280); pg.goto(pg.base + 'project_manager.html'); pg.evaluate(SEED)
    pg.goto(pg.base + PAGE + f'?project={P}'); pg.wait_for_function("document.getElementById('haveAeb').textContent.includes('3999')")
    assert 'None' in pg.inner_text('#havePlans') and not pg.is_visible('#mainArea')
    pg.set_input_files('#plansInput', os.path.join(DATA, 'lois_sample.csv')); assert pg.locator('.pick').count() == 0
    pg.set_input_files('#plansInput', TEXT_PDF); pg.click('.pick button'); assert pg.is_disabled('#readBtn')
    pg.set_input_files('#plansInput', TEXT_PDF); pg.click('#readBtn')
    pg.frame_locator('#reader iframe').locator('#readBtn:enabled').wait_for(timeout=60000)
    assert pg.frame_locator('#reader iframe').locator('#projSel').input_value() == P
    pg.click('#readerClose')
    assert not pg.is_visible('#reader') and pg.locator('.pick').count() == 1          # still there, to try again


def test_keeps_reading_behind_other_tools(new_page):
    """Like Plan Set Import itself: the shell keeps the page loaded while the PDFs are read"""
    pg = new_page(1280); pg.goto(pg.base + 'desktop/index.html#quantity_tracker.html')
    f = pg.frame_locator('#frame'); f.locator('#plansInput').set_input_files(TEXT_PDF)
    f.locator('#readBtn').click(); f.frame_locator('#reader iframe').locator('#readBtn:enabled').wait_for(timeout=60000)
    pg.evaluate("document.getElementById('frame').contentWindow.ftReader().setBusy(true)")
    pg.click('#nav a[data-page="export.html"]')
    assert pg.is_visible('#readBox') and pg.evaluate("document.getElementById('readFrame').contentWindow.ftReader().document.title").startswith('Plan Set')
    pg.click('#nav a[data-page="quantity_tracker.html"]')
    assert not pg.is_visible('#readBox') and f.locator('#reader').is_visible()
    assert pg.evaluate('location.hash').startswith('#quantity_tracker.html') and pg.title().startswith('Quantity Tracker Exports')
