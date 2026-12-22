"""Bridge / structure plans (Beta): Plan Set Import reads the quantity tables of each structure into the Bridge list and
the Structure Lists page shows and exports the items sorted by structure. tests/data/sample_bridgeplans.pdf is MADE UP
(tools/make_bridgeplan_sample.py)."""
import os
from conftest import DATA, open_beta_with_sample

PDF = os.path.join(DATA, 'sample_bridgeplans.pdf')
P = 'bridge_test'


def read_sample(pg):
    open_beta_with_sample(pg)
    pg.evaluate(f"ftSaveProject({{ id: '{P}', name: 'Bridge test', contractNumber: '3999', created: Date.now() }})")
    pg.goto(pg.base + f'beta/planset.html?project={P}')
    pg.wait_for_function(f"document.getElementById('projSel').value === '{P}'")
    pg.set_input_files('#pdfInput', PDF)
    pg.wait_for_function("/Found/.test(document.getElementById('scanStatus').textContent)", timeout=60000)


def save(pg):
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    return pg.evaluate(f"ftGetStructureLists('{P}')")


def test_reads_items_per_structure(new_page):
    pg = new_page(); read_sample(pg)
    # not the layout and striping sheets (no quantities), nor the roadway sheet (names no structure)
    assert pg.input_value('#slPages') == '2-3, 5' and pg.input_value('#lcPages') == ''
    assert 'G-9001S, G-9001N' in pg.inner_text('#slList')
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    txt = pg.inner_text('#results')
    assert '3 structures' in txt and '1 total on the sheets' in txt and '506 0810 shows a total of 800' in txt
    assert 'No note legends' not in txt
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    lists = pg.evaluate(f"ftGetStructureLists('{P}')")['lists']
    assert [L['kind'] for L in lists] == ['bridge']
    s, n, i = lists[0]['rows']
    assert [r['struct'] for r in (s, n, i)] == ['G-9001S', 'G-9001N', 'I-9002']
    assert s['desc'] == 'US 50 - LY 12.34 SAMPLE CREEK BRIDGE' and s['sheets'] == 'B10 to B11'
    assert s['q'] == {'2020120': 1455, '2020125': 1, '2060110': 1485, '5060810': 406}      # a 0 is left out
    assert n['q']['5030420'] == 12 and n['q']['6320930'] == 1336.5 and n['src'] == {'6320930': 'ST2'}
    # the striping summary says H-9002: same structure
    assert i['desc'] == 'I-80 - LY 1.23 SAMPLE ROAD GRADE SEPARATION' and i['sheets'] == 'B20, ST1'
    assert i['q'] == {'2020160': 445, '4960130': 30, '5020360': 0, '5021990': 226, '6320930': 358, '6321020': 356}
    items = {x['key']: x for x in lists[0]['items']}
    assert items['4960130']['desc'] == 'BRIDGE DECK PREPARATION AND CONCRETE PLACEMENT' and items['2020120']['unit'] == 'SQYD'
    notes = ' '.join(lists[0]['notes'])
    assert 'H-9002' in notes and '502 0360' in notes


def test_other_structures_stay_when_another_pdf_is_read(new_page):
    pg = new_page(); read_sample(pg)
    pg.evaluate(f"""ftSaveStructureLists({{ projectId: '{P}', lists: [
      {{ kind: 'bridge', label: 'Bridge Structure List', title: '', pages: [], warnings: [], totals: [],
        items: [{{ key: '6110120', no: '611 0120', desc: 'SLOPE PAVEMENT', unit: 'CUYD' }}, {{ key: '2020160', no: '202 0160', desc: 'X', unit: 'LINFT' }}],
        rows: [{{ id: 'bridge_1', struct: 'B-9100', note: 'B-9100', sheet: 'B1', desc: 'OLD', sta: '', county: '', group: '', q: {{ '6110120': 9 }} }},
               {{ id: 'bridge_2', struct: 'I-9002', note: 'I-9002', sheet: 'B20', desc: 'OLD', sta: '', county: '', group: '', q: {{ '2020160': 1 }} }}] }}] }})""")
    L = save(pg)['lists'][0]
    assert [r['struct'] for r in L['rows']] == ['B-9100', 'G-9001S', 'G-9001N', 'I-9002']
    assert L['rows'][3]['q']['2020160'] == 445 and any(i['key'] == '6110120' for i in L['items'])
    assert len({r['id'] for r in L['rows']}) == 4


def test_revised_sheet_replaces_the_first_one(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/structures.html'); pg.wait_for_function("typeof FTStruct !== 'undefined'")
    L = pg.evaluate("""() => {
      const pgOf = (p, q) => ({ page: p, sheet: 'B1', kind: 'bridge', label: 'Bridge', title: 'x', tb: { no: 'I-900', label: 'I-900', title: 'I-80 X', sheet: 'B1' }, ok: 0, warnings: [], notes: [],
        columns: [{ key: '2020120', no: '202 0120', desc: 'A', unit: 'SQFT' }], structs: [{ no: 'I-900', q: { '2020120': q } }], rows: [], totals: [] });
      return FTStruct.combine([pgOf(1, 10), pgOf(5, 12)], [])[0]; }""")
    assert L['rows'][0]['q'] == {'2020120': 12} and 'page 5 is used' in L['notes'][0]


def test_page_and_exports_sorted_by_structure(new_page):
    import openpyxl
    pg = new_page(downloads=True); read_sample(pg); save(pg)
    pg.goto(pg.base + f'beta/structures.html?project={P}')
    pg.wait_for_selector('.note-card')
    assert pg.locator('.note-badge').all_inner_texts() == ['G-9001S', 'G-9001N', 'I-9002']
    card = pg.locator('.note-card', has_text='G-9001N'); card.locator('.note-header').click()
    body = card.locator('.note-body').inner_text()
    assert '503 0420' in body and '12 EACH' in body and 'sheet ST2' in body
    pg.fill('#q', 'I9002'); assert pg.locator('.note-card').count() == 1
    pg.fill('#q', '')
    with pg.expect_download() as dl:
        pg.click('#xlsxBtn')
    wb = openpyxl.load_workbook(open(dl.value.path(), 'rb'))
    assert wb.sheetnames == ['Bridge', 'Items by structure', 'Bid item totals']
    rows = list(wb['Items by structure'].iter_rows(values_only=True))
    assert rows[0] == ('Structure', 'Name', 'Sheet', 'Bid Item', 'Description', 'Unit', 'Quantity')
    assert [r[0] for r in rows[1:]] == ['G-9001S'] * 4 + ['G-9001N'] * 6 + ['I-9002'] * 6
    assert rows[1][2:] == ('B11', '202 0120', 'REMOVAL OF PORTION OF BRIDGE DECK', 'SQYD', 1455)
    assert len(list(wb['Bridge'].iter_rows(values_only=True))) == 3 + 3 + 1
    with pg.expect_download() as dl:
        pg.click('#csvBtn')
    csv = open(dl.value.path(), encoding='utf-8-sig').read().splitlines()
    assert csv[0].startswith('Structure,Name,Sheet,Bid Item') and len(csv) == 17
    # by bid item: each structure that uses it
    pg.click('#viewSeg button[data-v="item"]')
    c = pg.locator('.note-card', has_text='632 0930'); c.locator('.note-header').click()
    assert 'Sh ST2 · G-9001N' in c.inner_text() and '1,694.5 LINFT' in c.inner_text()
