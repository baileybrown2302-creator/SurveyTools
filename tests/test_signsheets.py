"""Sign summaries and striping quantities (Beta): Plan Set Import reads them (lib/signsheets.js), Roadway shows them under Signs and
Striping, each has its own export, and the breakout workbook has their lines. tests/data/sample_signs.pdf is MADE UP
(tools/make_signs_sample.py)."""
import csv, io, os, zipfile
import pytest
from conftest import DATA, export_list, open_beta_with_sample

PDF = os.path.join(DATA, 'sample_signs.pdf')
P = 'sign_test'


@pytest.fixture
def pg(new_page):
    pg = new_page(width=390, downloads=True); open_beta_with_sample(pg)
    pg.evaluate(f"ftSaveProject({{ id: '{P}', name: 'Sign test', contractNumber: '3999', created: Date.now() }})")
    pg.evaluate("ftSetSetting('ftInitials', 'BB')")
    pg.goto(pg.base + f'beta/planset.html?project={P}')
    pg.wait_for_function(f"document.getElementById('projSel').value === '{P}'")
    pg.set_input_files('#pdfInput', PDF)
    pg.wait_for_function("/Found/.test(document.getElementById('scanStatus').textContent)", timeout=60000)
    return pg


def save(pg):
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    txt = pg.inner_text('#results')
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    return txt


def test_reads_signs_and_striping(pg):
    assert pg.input_value('#slPages') == '1-4'
    found = pg.inner_text('#slList')
    assert 'sheet TS2' in found and 'county totals' in found      # the sheet numbers come from the bookmarks
    txt = save(pg)
    assert 'Sign Summary × 6 sign locations' in txt and 'Striping Quantities × 5 rows' in txt
    assert 'LYON County total (page 2): 627 0190 shows 27.19, the signs read add up to 26.19' in txt
    assert '1 total on the sheets' in txt
    lists = {L['kind']: L for L in pg.evaluate(f"ftGetStructureLists('{P}')")['lists']}
    assert list(lists) == ['sign', 'striping']
    s = lists['sign']['rows']
    assert [(r['sheet'], r['county'], r['note'], r['sta']) for r in s] == [
        ('TS2', 'LYON', '', 'VARIES'), ('TS2', 'LYON', '4-1', '"S1" 12+42 RT'), ('TS2', 'LYON', '4-2 / 1-1R', '"S1" 13+05 LT'),
        ('TS2', 'LYON', '4-3 / 1-2R', '"S1" 14+90 RT'), ('TS2', 'MINERAL', '5-1', '"S1" 20+10 LT'), ('TS3', 'MINERAL', '5-2 / 2-1R', '"S1" 22+60 RT')]
    assert s[2]['q'] == {'6270190': 6, '6270240': 12} and s[3]['q'] == {'6270190': 11.33, '6270240': 7.5}
    assert s[4]['panels'][0]['n'] == {'size': '36 x 36 x 36', 'area': 3.9, 'bid': '6270190'}
    assert s[1]['panels'][1]['post'] == {'inner': '10\' 10"', 'count': '1', 'type': '2.5" SQ 12 GA POST', 'height': '6', 'slope': '10:1', 'curb': 'Y'}
    assert s[3]['panels'][0]['r'] == {'size': '', 'area': None, 'bid': '6270240'} and s[3]['panels'][0]['remark'] == 'MOUNT BACK TO BACK'
    assert any(n.startswith('1 sign panel has a bid item but no area') for n in lists['sign']['notes'])
    assert [i['desc'] for i in lists['sign']['items']] == ['PERMANENT SIGNS (GROUND MOUNTED) (METAL SUPPORTS)', 'PERMANENT SIGNS, REMOVE']
    st = lists['striping']
    # the numbers typed over by the addendum count, and the project total is checked against them
    assert [(r['county'], r['note'], list(r['q'].values())[0]) for r in st['rows']] == [
        ('MINERAL', '632 0920', 2), ('MINERAL', '632 0980', 0.75), ('MINERAL', '634 1030', 1096), ('LYON', '632 0920', 1.25), ('LYON', '634 1030', 42)]
    assert not st['warnings'] and '1.25 (was 1.50)' in st['notes'][0]


def test_roadway_sections_and_exports(pg):
    save(pg)
    pg.goto(pg.base + f'beta/quantities.html?project={P}')
    pg.wait_for_function("/Signs: 6 sign locations/.test(document.getElementById('areas').textContent)")
    assert 'Striping: 5 rows' in pg.inner_text('#areas')
    pg.goto(pg.base + f'beta/structures.html?project={P}&area=roadway&tab=sign'); pg.wait_for_selector('.note-card')
    assert pg.locator('#areaTabs [data-tab]').all_inner_texts()[2].startswith('Signs')
    # five tabs slide on a phone instead of running into each other
    assert pg.evaluate("[...document.querySelectorAll('#areaTabs > *')].every(b => b.scrollWidth <= b.clientWidth + 1)")
    card = pg.locator('.note-card').nth(3); assert 'Sign 4-3 / 1-2R' in card.inner_text()
    card.locator('.note-header').click()
    t = card.inner_text(); assert 'no area on the sheet' in t and '36 x 36' in t and 'MOUNT BACK TO BACK' in t and "10' 10\" long" in t
    # new and removed panels are done one at a time
    card.locator('.tickbox input').first.click()
    pg.wait_for_function("/1 of 2 done/.test(document.querySelectorAll('.note-card')[3].textContent)")
    d = export_list(pg, 'csv'); assert '_Signs_' in d.suggested_filename
    rows = list(csv.DictReader(io.StringIO(open(d.path(), encoding='utf-8-sig').read())))
    assert len(rows) == 9 + 1 and rows[3]['Removal Sign'] == '1-1R' and rows[3]['New Sign'] == '4-2' and rows[3]['Removal Panel Area (SQFT)'] == '12' and rows[3]['Side'] == 'LT'
    assert rows[-1]['New Panel Area (SQFT)'] == '46.09'
    d = export_list(pg, 'xlsx'); wb = zipfile.ZipFile(d.path()).read('xl/workbook.xml').decode()
    assert 'name="Signs"' in wb and 'name="Sign totals"' in wb
    pg.click('[data-tab="striping"]'); pg.wait_for_function("/632 0980/.test(document.getElementById('out').textContent)")
    d = export_list(pg, 'csv'); assert '_Striping_' in d.suggested_filename
    assert open(d.path(), encoding='utf-8-sig').read().splitlines()[:2] == ['Item No.,Description,Unit,Mineral,Lyon,Project Total', '632 0920,EPOXY PAVEMENT STRIPING (6-INCH SOLID WHITE),MILE,2,1.25,3.25']


def test_breakouts_by_county(pg):
    save(pg)
    pg.evaluate(f"""(async () => {{ const it = (bidItem, description, unitMeas, quantity) => ({{ bidItem, description, unitMeas, quantity }});
      const b = (no, description, items) => ({{ no, description, constructionType: '', fromStation: '', toStation: '', items }});
      await ftSaveBidContract({{ id: 'signaeb', contractNo: '3999', pmProjectId: '{P}', breakouts: [b('02', 'SIGNS LYON', [it('6270190', 'SIGNS', 'SQFT', 26.19)]), b('06', 'SIGNS MINERAL', [it('6270190', 'SIGNS', 'SQFT', 19.9)]),
        b('05', 'ROADWAY LYON', [it('6320920', 'STRIPING', 'MILE', 1.25)]), b('03', 'ROADWAY MINERAL', [it('6320920', 'STRIPING', 'MILE', 2)])] }}); }})()""")
    pg.goto(pg.base + f'beta/export.html?project={P}'); pg.wait_for_selector('.xr[data-list="sign"]')
    got = pg.evaluate(f"""FTBreak.load('{P}').then(c => ({{ by: c.lines.filter(l => l.bid === '6270190' || l.bid === '6320920').map(l => [l.name, l.bid, c.res.get(l.id).parts.map(p => p.b.no).join()]),
      ok: FTBreak.verify(c).filter(v => v.key === '6270190' || v.key === '6320920').map(v => v.status), totals: FTBreak.sheetTotals(c).filter(t => t.check).map(t => [t.list, t.county, t.total, t.check]) }}))""")
    assert [x[2] for x in got['by']] == ['02'] * 4 + ['06'] * 2 + ['03', '05'] and got['by'][1][0] == 'Sign 4-1'
    assert got['ok'] == ['ok', 'ok'] and got['totals'] == [['Sign Summary', 'LYON', 27.19, 'The notes read add up to 26.19']]
