"""Plan Set Import with several PDFs at once (beta/planset.html): two plan sets and the AEB together, each told apart and read by its
own reader (lib/aebread.js for the AEB, shared with Bid Items); the same sheet in two sets is only counted once; and reading goes on
while other tools are open over the page. tests/data/sample_aeb.pdf is MADE UP (tools/make_aeb_sample.py)."""
import os, shutil
import pytest
from conftest import DATA, open_beta_with_sample
from test_planset import P, open_planset

PLAN, LISTS, AEB = (os.path.join(DATA, f) for f in ('sample_planset.pdf', 'sample_structlists.pdf', 'sample_aeb.pdf'))


def pick(pg, *files):
    pg.set_input_files('#pdfInput', list(files))
    pg.wait_for_function(f"files.length >= {len(files)} && !busy && (cur >= 0 || res)", timeout=60000)


def test_two_plan_sets_and_the_aeb(new_page):
    pg = new_page(); open_planset(pg)
    pick(pg, PLAN, AEB, LISTS)
    assert pg.evaluate("files.map(f => f.kind)") == ['plans', 'aeb', 'plans']
    rows = pg.locator('.file-row')
    assert '2 breakouts, 4 bid items' in rows.nth(1).inner_text() and pg.input_value('#lcPages') == '2-3'
    # the other plan set's sheets, and a tick taken off there is remembered
    rows.nth(2).locator('.f').click(); all_sl = pg.input_value('#slPages'); assert all_sl and pg.input_value('#lcPages') == ''
    rows.nth(0).locator('.f').click(); assert pg.input_value('#lcPages') == '2-3'
    rows.nth(2).locator('.f').click(); assert pg.input_value('#slPages') == all_sl
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=120000)
    txt = pg.inner_text('#results')
    assert '4 of 4 points' in txt and 'Roadway Structure List' in txt and 'of sample_structlists.pdf' in txt.lower()
    assert '1 item needs checking' in txt and '1 of 2 breakout totals' in txt
    # correct the amount that was read wrong
    pg.click('button[onclick="reviewAeb(0)"]'); pg.fill('.ftrv-f input[data-k="itemCost"]', '3,050'); pg.click('.ftrv [data-a="save"]')
    assert 'still doesn' in pg.inner_text('.ftrv-err')
    pg.fill('.ftrv-f input[data-k="itemCost"]', '3,000'); pg.click('.ftrv [data-a="save"]'); pg.wait_for_selector('.ftrv', state='detached')
    assert 'All 2 breakout totals match' in pg.inner_text('#results')
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    assert pg.locator('#doneSummary .bad').count() == 0, pg.inner_text('#doneSummary')
    bids = pg.evaluate(f"ftGetBidContractsForProject('{P}')")
    assert len(bids) == 1 and bids[0]['contractNo'] == '3999' and bids[0]['pmProjectId'] == P
    assert [(b['no'], len(b['items'])) for b in bids[0]['breakouts']] == [('01', 2), ('03', 2)] and bids[0]['breakouts'][1]['items'][0]['itemCost'] == 3000
    proj = pg.evaluate(f"ftGetAllProjects().then(a => a.find(p => p.id === '{P}'))")
    assert proj['contractor'] == 'EXAMPLE PAVING INC' and proj['name'] == 'Plan set test'
    # each record names its own PDF, with that PDF's page numbers
    items = pg.evaluate(f"ftGetScheduleItems('{P}')")
    assert {i['source']['file'] for i in items} == {'sample_planset.pdf'} and {i['source']['page'] for i in items} <= {5, 6, 7}
    lists = pg.evaluate(f"ftGetStructureLists('{P}')")['lists']; n = pg.evaluate("files[2].doc.numPages")
    assert lists and all(L['source']['file'] == 'sample_structlists.pdf' and all(1 <= p['page'] <= n for p in L['pages']) for L in lists)
    assert {'Bid Items (AEB)', 'Breakouts', 'Quantities'} <= set(pg.locator('#doneLinks b').all_inner_texts())
    # Bid Items opens it
    pg.click('#doneLinks a[href^="bidestimate"]'); pg.wait_for_selector('#contractDetailView:not(.hidden)')


def test_the_same_sheets_in_two_sets_count_once(new_page, tmp_path):
    old, new = tmp_path / 'bid set.pdf', tmp_path / 'updated set.pdf'
    for f, t in ((old, 1700000000), (new, 1750000000)):
        shutil.copy(LISTS, f); os.utime(f, (t, t))
    pg = new_page(); open_planset(pg)
    pick(pg, str(new), str(old))
    assert pg.evaluate("files.map(f => f.pages.sl === '')") == [pg.evaluate("files[0].at < files[1].at"), pg.evaluate("files[0].at >= files[1].at")]
    assert pg.locator('.file-row .warn').count() == 1 and 'which is newer' in pg.inner_text('.file-row .warn')
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    two = pg.evaluate("res.sl.map(L => [L.kind, L.rows.length])")
    pg.evaluate("startOver(true)"); pick(pg, LISTS); pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    assert two == pg.evaluate("res.sl.map(L => [L.kind, L.rows.length])")


def test_only_the_aeb(new_page):
    """Goes straight to the check; for another contract it isn't ticked; imported again it keeps the notes; a new project is made from it."""
    pg = new_page(); open_planset(pg)
    pick(pg, AEB); pg.wait_for_selector('#step3:not(.hidden)')
    assert pg.is_checked('#incAeb0') and pg.locator('#incMan').count() == 0
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    pg.evaluate(f"ftGetBidContractsForProject('{P}').then(([c]) => {{ c.breakouts[0].items[0].note = 'keep me'; return ftSaveBidContract(c); }})")
    pg.click('#step4 .btn-full'); pick(pg, AEB); pg.wait_for_selector('#step3:not(.hidden)')
    assert 'already in Bid Items' in pg.inner_text('#results')
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    bids = pg.evaluate(f"ftGetBidContractsForProject('{P}')"); assert len(bids) == 1 and bids[0]['breakouts'][0]['items'][0]['note'] == 'keep me'
    pg.evaluate("ftSaveProject({ id: 'other', name: 'Other', contractNumber: '4000', created: '2026-12-01' })")
    pg.goto(pg.base + 'beta/planset.html?project=other'); pg.wait_for_function("projId === 'other'")
    pick(pg, AEB); pg.wait_for_selector('#step3:not(.hidden)')
    assert not pg.is_checked('#incAeb0') and 'project is contract 4000' in pg.inner_text('#results')
    pg.evaluate("ftDeleteBidContract(res.have.contracts.find(c => c.contractNo === '3999').id)")
    pg.goto(pg.base + 'beta/planset.html'); pg.wait_for_selector('#projSel option[value="__new"]', state='attached'); pg.select_option('#projSel', '__new')
    pick(pg, AEB); pg.wait_for_selector('#step3:not(.hidden)'); pg.click('#saveBtn'); pg.wait_for_selector('#newProjBox')
    assert pg.input_value('#npContract') == '3999' and pg.input_value('#npName') == 'SAMPLE HIGHWAY'
    pg.click('#npOk'); pg.wait_for_selector('#step4:not(.hidden)')
    assert len(pg.evaluate("ftGetBidContractsForProject(projId)")) == 1


def test_change_what_a_pdf_is_and_take_one_out(new_page):
    pg = new_page(); open_planset(pg)
    pick(pg, LISTS, AEB)
    pg.select_option('.file-row[data-i="1"] select', 'plans'); pg.wait_for_function("files[1].kind === 'plans' && files[1].st && !busy && cur >= 0")
    assert pg.evaluate("files[1].aeb") is None
    pg.click('.file-row[data-i="1"] .x'); assert pg.locator('.file-row').count() == 0 and pg.input_value('#slPages')
    pg.click('#step2 .btn-secondary:has-text("Back")'); assert pg.is_visible('#step1') and pg.evaluate('files.length') == 0


@pytest.mark.parametrize('width', [390, 1280])
def test_reading_goes_on_while_other_tools_are_open(new_page, width):
    pg = new_page(width); open_planset(pg)
    # hold the search on a page until told to go on
    pg.evaluate("() => { const f = FTPlans.pageTextItems; window.go = null; FTPlans.pageTextItems = async (...a) => { if (a[2] === 3 && !window.held) { window.held = true; await new Promise(r => { window.go = r; }); } return f(...a); }; }")
    pg.set_input_files('#pdfInput', PLAN); pg.wait_for_function('!!window.go')
    pg.click('#navBack')                                      # Menu doesn't leave the page while it is reading
    fr = pg.frame_locator('#bgView iframe'); fr.locator('a[href="area.html"]').first.click(); fr.locator('.nav-title, .top-nav').first.wait_for()
    assert 'page 1 of' in pg.inner_text('#bgText') and 'planset.html' in pg.url
    pg.click('#bgBar button'); assert not pg.is_visible('#bgView')
    pg.click('#bgBtn'); assert pg.evaluate("document.querySelector('#bgView iframe').contentWindow.location.pathname").endswith('area.html')      # as it was left
    pg.evaluate('() => { go(); }'); pg.wait_for_selector('#bgBar.done'); assert 'Finished' in pg.inner_text('#bgText')
    pg.click('#bgBar button'); assert pg.input_value('#lcPages') == '2-3' and pg.locator('#bgView iframe').count() == 0 and not pg.is_visible('#bgBtn')
    # Plan Set Import from the menu is this page
    pg.evaluate("setBusy(true)"); pg.click('#bgBtn'); fr.locator('a[href="planset.html"]').first.click()
    pg.wait_for_selector('#bgView', state='hidden'); pg.evaluate("setBusy(false)")
