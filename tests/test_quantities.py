"""Quantities (beta/quantities.html): the areas Roadway / SLI / Structures, search across every list, the Bid Items tabs
(bidestimate.html + breakouts.html) and the Export page (export.html), all on the same project. Data from test_breakouts.py."""
import openpyxl
from conftest import open_beta_with_sample
from test_breakouts import P, SEED


def start(pg):
    open_beta_with_sample(pg); pg.evaluate(SEED, P)
    pg.goto(pg.base + f'beta/quantities.html?project={P}'); pg.wait_for_selector('.trow')


def test_home_page_leads_to_every_tool(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    hrefs = pg.eval_on_selector_all('#homeGroups a', 'e => e.map(a => a.getAttribute("href"))')
    assert len(hrefs) == len(set(hrefs)) == 18   # sync.html is beta only
    assert {'sync.html', 'quantities.html', 'planset.html', 'project_manager.html', 'schedules.html', 'structures.html?area=roadway', 'structures.html?area=structures'} <= set(hrefs)
    for h in hrefs:
        assert pg.request.get(pg.base + 'beta/' + h).ok, h
    assert pg.locator('#guideList #manualCard').is_visible() and pg.locator('#guideList #quickCard').is_visible()


def test_areas_keep_the_project(new_page):
    pg = new_page(); start(pg)
    assert 'Structure list: 5 notes' in pg.inner_text('.trow >> nth=0')
    pg.click('.trow:has-text("Roadway")'); pg.wait_for_selector('.note-card')
    assert pg.inner_text('#navTitle') == 'Roadway' and pg.input_value('#projSel') == P
    assert [t.split('\n')[0].rstrip('0123456789') for t in pg.locator('#areaTabs > *').all_inner_texts()] == ['Structure list', 'Drainage', 'Signs', 'Striping', '3-Sheets']
    pg.click('#areaTabs [data-tab="drainage"]'); assert 'No drainage structure list has been read' in pg.inner_text('#out')
    pg.click('#navBack'); pg.wait_for_url(f'**/quantities.html?project={P}'); pg.wait_for_selector('.trow')
    pg.click('.trow:has-text("SLI")'); pg.wait_for_selector('.sc-card, #cardList > *')
    pg.click('#areaTabs [data-tab="lighting"]'); pg.wait_for_url('**/structures.html*area=sli*'); pg.wait_for_selector('#out .empty')
    pg.click('#areaTabs [data-tab="sched"]'); pg.wait_for_url('**/schedules.html*'); assert pg.input_value('#projSel') == P
    pg.goto(pg.base + f'beta/structures.html?area=structures&project={P}'); pg.wait_for_selector('.note-card')
    assert pg.locator('.note-card').count() == 1 and 'G-9002' in pg.inner_text('.note-card')


def test_search_covers_lists_and_schedules(new_page):
    pg = new_page(); start(pg)
    pg.fill('#q', '203 0140'); pg.wait_for_selector('.hit'); assert pg.locator('.hit').count() == 4
    pg.fill('#q', 'pull box 01c'); pg.click('.hit:has-text("Pull box 01c")'); pg.wait_for_url('**/schedules.html*'); pg.wait_for_function("document.querySelector('#fSearch').value === '01c'")
    pg.goto(pg.base + f'beta/quantities.html?project={P}'); pg.wait_for_selector('.trow')
    pg.fill('#q', 'G-9002'); pg.click('.hit'); pg.wait_for_url('**/structures.html*area=structures*'); pg.wait_for_selector('.note-card')
    pg.goto(pg.base + f'beta/quantities.html?project={P}'); pg.wait_for_selector('.trow')
    pg.fill('#q', 'zzz'); pg.wait_for_selector('#hits:has-text("Nothing found")')
    pg.fill('#q', ''); pg.wait_for_selector('.trow')


def test_bid_items_breakouts_and_check_are_tabs(new_page):
    pg = new_page(); start(pg)
    pg.click('.trow:has-text("Bid Items")'); pg.wait_for_selector('#contractDetailView:not(.hidden)')       # the project's only AEB opens
    pg.click('#contractDetailView [data-tab="breakouts"]'); pg.wait_for_selector('#main:not(.hidden)')
    assert pg.is_visible('#mode') and not pg.is_visible('#vf') and pg.input_value('#projSel') == P
    pg.click('#aebTabs [data-tab="check"]'); assert pg.is_visible('#vf') and not pg.is_visible('#mode')
    pg.click('[data-vf="2030140"]'); assert pg.is_visible('#mode') and pg.locator('.grp.open').count() == 1     # its lines, on Breakouts
    pg.click('#aebTabs [data-tab="items"]'); pg.wait_for_selector('#contractDetailView:not(.hidden)')
    pg.click('#contractDetailView .nav-back'); assert pg.is_visible('#contractList')
    # an AEB with no project: the tabs offer to link it instead of opening another project's breakouts
    pg.evaluate("ftSaveBidContract({ id: 'lone', contractNo: '7777', breakouts: [] })")
    pg.goto(pg.base + 'beta/bidestimate.html?contract=lone'); pg.wait_for_selector('#contractDetailView button[data-tab="breakouts"]')
    pg.click('#contractDetailView [data-tab="breakouts"]'); pg.wait_for_selector('#pmSyncSheet.open')
    pg.click('#pmSyncActions .btn-primary'); pg.wait_for_selector('#contractDetailView a[data-tab="breakouts"]')


def test_export_page_has_every_file(new_page):
    pg = new_page(1280, downloads=True); start(pg)
    pg.on('dialog', lambda d: d.accept())
    pg.click('.trow:has-text("Export")'); pg.wait_for_selector('#bkExp:enabled')
    assert 'without a breakout' in pg.inner_text('#bkWarn')
    names = []
    for sel in ('#bkExp', '#expBtns [data-d="Lighting"]', '[data-list="roadway"] [data-fmt="xlsx"]', '[data-list="bridge"] [data-fmt="csv"]', '[data-list="all"] [data-fmt="xlsx"]'):
        with pg.expect_download() as d:
            pg.click(sel)
        names.append(d.value.suggested_filename); last = d.value.path()
    assert [n.split('_20')[0].split('Sample_')[1] for n in names] == ['breakouts', 'SLI_Lighting', 'structures_Roadway', 'structures_Bridge', 'structures']
    assert openpyxl.load_workbook(open(last, 'rb')).sheetnames == ['Roadway', 'Bridge', 'Items by structure', 'Bid item totals']
    # only rows with …
    pg.fill('#lq', '45+00')
    with pg.expect_download() as d:
        pg.click('[data-list="roadway"] [data-fmt="csv"]')
    assert len(open(d.value.path(), encoding='utf-8-sig').read().splitlines()) == 3 + 1 + 1
    # a project with nothing read yet says what to import
    pg.evaluate("ftSaveProject({ id: 'bare', name: 'Bare', created: '2026-12-01' })")
    pg.goto(pg.base + 'beta/export.html?project=bare'); pg.wait_for_selector('#bkWarn .box')
    assert pg.locator('#bkExp').is_disabled() and 'No AEB' in pg.inner_text('#bkWarn') and not pg.is_visible('#sliPanel')
