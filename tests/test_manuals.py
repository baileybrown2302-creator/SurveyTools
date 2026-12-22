"""NDOT Manuals (beta/manuals.html, lib/manuals.js): the DESIGN CRITERIA list on the title sheet read in Plan Set Import (text and
scanned), saved with the project, shown and corrected in Project Manager, and the links to each edition.
tests/data/sample_titlesheet*.pdf are MADE UP (tools/make_titlesheet_sample.py)."""
import os
from conftest import open_beta_with_sample

DATA = os.path.join(os.path.dirname(__file__), 'data')
P = 'beta_test'
WANT = [['2018', 'AASHTO Policy on Geometric Design of Highways and Streets', ''], ['2023', 'MUTCD 11th Edition', 'mutcd'], ['2020', 'Roadside Design Guide', ''],
        ['2019', 'NDOT Design Guide', 'ndotrdg'], ['2024', 'NDOT Standard Plans for Road and Bridge Construction', 'stdplans'],
        ['2014', 'NDOT Standard Specifications for Road and Bridge Construction', 'stdspecs']]
COVER = 'cover.items.map(i => [i.year, i.title, i.kind])'


def opened(pg, pdf):
    open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/planset.html?project={P}')
    pg.wait_for_function("projId === 'beta_test'")
    pg.locator('#pdfInput').set_input_files(os.path.join(DATA, pdf))
    pg.wait_for_function("cover && !busy", timeout=60000)


def test_title_sheet_to_project(new_page):
    pg = new_page(); opened(pg, 'sample_titlesheet.pdf')
    assert pg.evaluate(COVER) == WANT        # the county name beside the list and the traffic count under it are left out
    pg.evaluate('readAll()'); pg.wait_for_selector('#incMan')          # nothing else to read in this file
    assert pg.locator('#incMan').is_checked(); pg.wait_for_selector('#coverPic canvas')
    pg.locator('.man-y').nth(2).fill('')
    pg.locator('#saveBtn').click()
    assert 'four-digit year for Roadside' in pg.locator('#toast').inner_text()
    pg.locator('.man-y').nth(2).fill('2011')
    pg.locator('#saveBtn').click(); pg.wait_for_selector('#step4:not(.hidden)')
    assert '6 manual editions' in pg.locator('#doneSummary').inner_text()
    pg.locator('#doneLinks a', has_text='NDOT Manuals').click(); pg.wait_for_selector('#projList .data-item')
    assert pg.locator('#projList .data-item').count() == 6
    r = pg.locator('#projList .data-item', has_text='MUTCD')
    assert '2023' in r.inner_text() and r.locator('a').get_attribute('href').endswith('mutcd11thedition.pdf')
    assert pg.locator('#projList .data-item', has_text='Roadside').locator('a').count() == 0

    # Project Manager: shown, corrected, and kept when the project itself is edited
    pg.goto(pg.base + 'beta/project_manager.html'); pg.wait_for_function("document.querySelector('.project-card')")
    pg.evaluate(f"openDetailView('{P}')"); pg.wait_for_selector('#detailManuals .data-item')
    assert '2011 \u00b7 Roadside Design Guide' in pg.locator('#detailManuals').inner_text()
    pg.locator('#manEdit').click(); pg.locator('.man-y').nth(4).fill('2022'); pg.locator('#manSave').click()
    pg.wait_for_selector('#manEdit')
    assert '2022 \u00b7 NDOT Standard Plans' in pg.locator('#detailManuals').inner_text()
    pg.evaluate(f"(async () => {{ await openProjectModal('{P}'); await saveProject(); }})()")
    pg.wait_for_function("document.getElementById('projectModal').classList.contains('hidden')")
    assert pg.evaluate(f"ftGetAllProjects().then(a => a.find(p => p.id === '{P}').manuals.items.length)") == 6


def check_scan(pg):
    got = pg.evaluate(COVER)
    assert len(got) == 6 and [g[2] for g in got] == [w[2] for w in WANT]
    assert all(g[0] in (w[0], '') for g, w in zip(got, WANT))           # a year it can't read is left blank, not guessed
    assert 'read with OCR' in pg.locator('#manCard').inner_text(); pg.wait_for_selector('#coverPic canvas')


def test_scanned_title_sheet(new_page):
    """No list in the text: the title sheet is read with OCR without asking."""
    pg = new_page(); opened(pg, 'sample_titlesheet_scan.pdf')
    assert pg.evaluate('cover.ocr')
    pg.evaluate('readAll()'); pg.wait_for_selector('#incMan')
    assert pg.locator('#incMan').is_checked() and pg.locator('#coverOcrBtn').count() == 0
    check_scan(pg)


def test_scan_without_ocr_engine(new_page):
    """The OCR engine can't load (no signal): the import goes on, and the card has a button to try again."""
    pg = new_page(); pg.route('**/ocr/*', lambda r: r.abort()); opened(pg, 'sample_titlesheet_scan.pdf')
    assert pg.evaluate('!cover.ocr && !cover.items.length')
    pg.evaluate("res = { plans: 1, aebs: [], lcPages: [], schPages: [], slPages: [], errors: [], points: [], items: [], have: { aligns: [], schProj: {} } }; renderResults(); show('step3')")
    assert not pg.locator('#incMan').is_checked()
    pg.unroute('**/ocr/*'); pg.locator('#coverOcrBtn').click()
    pg.wait_for_function('cover.ocr && cover.items.length', timeout=60000)
    check_scan(pg)


def test_links_and_escaping(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/manuals.html'); pg.wait_for_selector('#groups .data-item')
    for a in pg.evaluate("[...document.querySelectorAll('#groups a')].map(a => [a.href, a.target, a.rel])"):
        assert a[0].startswith('https://') and a[1:] == ['_blank', 'noopener']
    assert all(l['url'].startswith('https://') and l['year'].isdigit() for l in pg.evaluate('FTManuals.DOCS.flatMap(d => d.editions)'))
    row = pg.locator('#groups details', has_text='Chapters').first; row.locator('summary').click()
    assert row.locator('a', has_text='Surveying').get_attribute('href') == 'https://constructionkb.dot.nv.gov/knowledgebase/topics/construction_manual/surveying.htm'
    assert '&lt;b&gt;' in pg.evaluate("FTManuals.rowsHtml([{ year: '2024', title: '<b>x</b>', kind: '' }])")
    for y, t in [('2014', 'NDOT Standard Specifications for Road and Bridge Construction'), ('2022', 'NDOT Standard Plans for Road and Bridge Construction'), ('2024', 'NDOT Standard Plans'), ('2019', 'NDOT Design Guide'),
                 ('2017', 'NDOT Construction Survey Manual'), ('2026', 'NDOT Field Inspection Guide')]:
        assert pg.evaluate("([year, t]) => FTManuals.linkFor({ year, kind: FTManuals.kindOf(t) }).exact", [y, t]), t
    assert pg.evaluate("FTManuals.DOCS.every(d => new Set(d.editions.map(e => e.year)).size === d.editions.length)")
    # an edition with no PDF of its own goes to NDOT's page and says so
    l = pg.evaluate("FTManuals.linkFor({ year: '1901', kind: 'stdplans' })")
    assert not l['exact'] and 'standard-specifications-and-plans' in l['url']
