"""Rebar lists (Beta): Plan Set Import reads the Bill of Materials sheets of bridge plans, checks every bar against its mark, its
weight and the totals on the sheet, and rebar.html shows and exports the bars by abutment, pier and deck.
tests/data/sample_rebar.pdf is MADE UP (tools/make_rebar_sample.py)."""
import io, os
from conftest import DATA, open_beta_with_sample

P = 'rebar_test'


def read(pg, pdf='sample_rebar.pdf'):
    if not pg.url.startswith(pg.base):
        open_beta_with_sample(pg)
        pg.evaluate(f"ftSaveProject({{ id: '{P}', name: 'Rebar test', contractNumber: '3998', created: Date.now() }})")
    pg.goto(pg.base + f'beta/planset.html?project={P}')
    pg.wait_for_function(f"document.getElementById('projSel').value === '{P}'")
    pg.set_input_files('#pdfInput', os.path.join(DATA, pdf))
    pg.wait_for_function("/Found/.test(document.getElementById('scanStatus').textContent)", timeout=60000)


def save(pg):
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    card = pg.inner_text('#results')
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    return card, pg.evaluate(f"ftGetStructureLists('{P}')")


def test_reads_and_checks_every_bar(new_page):
    pg = new_page(); read(pg)
    assert pg.input_value('#slPages') == '1-3' and pg.input_value('#lcPages') == '' and pg.input_value('#schPages') == ''
    assert 'Rebar lists of G-9001 N' in pg.inner_text('#slList')
    card, rec = save(pg)
    assert 'No structure list table' not in card
    n, i = rec['rebar']
    assert (n['label'], n['sheets'], i['label']) == ('G-9001 N', ['B20', 'B21'], 'I-9002')
    assert [(p['name'], p['each'], len(p['bars'])) for p in n['parts']] == [
        ('ABUTMENT 1N & 2N FOOTING', 2, 6), ('ABUTMENT 1N WINGWALL 3', 1, 3), ('PIER 1N WALL', 1, 5), ('DECK', 1, 3), ('BARRIER RAIL WEST', 1, 2)]
    # everything adds up: marks, weights, part totals (the continued wall too) and the structure's totals with (each) counted twice
    assert n['warnings'] == [] and n['ok'] == 19 + 8 + 5      # bars, part totals, structure totals
    assert len(n['notes']) == 1 and 'See Revised Sheets 01/02/2030' in n['notes'][0]
    foot, wing, deck = n['parts'][0]['bars'], n['parts'][1]['bars'], n['parts'][3]['bars']
    assert foot[0] == {'pre': '', 'mark': '4203', 'suf': '', 'size': 4, 'ft': 20, 'in': 3, 'n': 11, 'wt': 148.8}
    assert foot[4]['suf'] == 'D' and (foot[5]['pre'], foot[5]['ft'], foot[5]['in']) == ('F', 7, 10)
    assert (wing[2]['sets'], wing[2]['per'], wing[2]['n'], wing[2]['to']['mark'], wing[2]['to']['in']) == (1, 14, 14, '71010', 10)
    assert (deck[1]['size'], deck[1]['ft'], deck[1]['in']) == (10, 40, 0)
    # the three mistakes on the other sheet
    assert len(i['warnings']) == 3, i['warnings']
    assert '99.99' in i['warnings'][0] and 'what the mark says' in i['warnings'][1] and 'Reinforcing Steel shows' in i['warnings'][2]


def test_other_lists_and_structures_stay(new_page):
    pg = new_page(); read(pg, 'sample_bridgeplans.pdf'); save(pg)
    read(pg); _, rec = save(pg)
    assert [len(L['rows']) for L in rec['lists']] == [3] and len(rec['rebar']) == 2
    pg.evaluate(f"""ftGetStructureLists('{P}').then(r => {{ r.rebar[0].label = 'G-7777'; return ftSaveStructureLists(r); }})""")
    read(pg); _, rec = save(pg)
    assert sorted(s['label'] for s in rec['rebar']) == ['G-7777', 'G-9001 N', 'I-9002']
    read(pg, 'sample_bridgeplans.pdf'); _, rec = save(pg)
    assert len(rec['rebar']) == 3


def test_page_by_abutment_search_and_export(new_page):
    import openpyxl
    pg = new_page(downloads=True); read(pg); save(pg)
    pg.click('#doneLinks a[href^="rebar.html"]'); pg.wait_for_selector('.note-card[data-id]')
    assert pg.locator('#structs .tab').all_inner_texts() == ['G-9001 N', 'I-9002']
    assert pg.locator('#locs .tab').all_inner_texts() == ['All', 'Abutment 1N', 'Abutment 2N', 'Pier 1N', 'Deck, rails and other']
    assert pg.locator('.note-card[data-id]').count() == 5
    all_conc = pg.locator('#totals tr', has_text='Concrete').inner_text()
    assert '150.35' in all_conc                                   # 2 footings + wingwall + wall + deck + rail
    pg.click('#locs .tab:has-text("Abutment 2N")')
    assert pg.locator('.note-card[data-id]').count() == 1 and '12.25' in pg.inner_text('#totals')
    pg.click('#locs .tab:has-text("Abutment 1N")')
    assert pg.locator('.note-card[data-id]').count() == 2 and '21.75' in pg.inner_text('#totals')
    pg.click('.note-card:has-text("Wingwall 3") .note-header')
    t = pg.inner_text('.note-card.open')
    assert 'W 7204 to W 71010' in t and '1 set of 14' in t and "to 10'-10\"" in t and 'Bent' in t
    # search: only the bars that match
    pg.click('#locs .tab:has-text("All")'); pg.fill('#q', '#10')
    assert pg.inner_text('#qCount') == '2 found'
    pg.fill('#q', 'epoxy dowel'); assert pg.inner_text('#qCount') == '1 found' and 'P 5010 ED' in pg.inner_text('#out')
    pg.fill('#q', 'zzz'); assert 'Nothing matches' in pg.inner_text('#out')
    pg.fill('#q', ''); pg.click('#locs .tab:has-text("Abutment 1N")')
    pg.click('#expBtn'); pg.wait_for_selector('.xr.hit[data-list="rebar"]')
    with pg.expect_download() as d:
        pg.click('.xr.hit [data-fmt="xlsx"]')
    assert '_rebar_' in d.value.suggested_filename
    wb = openpyxl.load_workbook(io.BytesIO(open(d.value.path(), 'rb').read()))
    rows = list(wb['Rebar'].iter_rows(values_only=True))
    assert wb.sheetnames == ['Rebar', 'Totals by part'] and len(rows) == 1 + 9 and {r[0] for r in rows[1:]} == {'G-9001 N'}
    assert rows[1][4:8] == ('4203', None, '#4', '20\'-3"') and rows[1][11:13] == (11, 148.8)
    pg.fill('#lq', '')
    with pg.expect_download() as d:
        pg.click('.xr[data-list="rebar"] [data-fmt="csv"]')
    assert len(open(d.value.path(), encoding='utf-8-sig').read().splitlines()) == 1 + 19 + 7


def test_bridges_page_links_to_the_rebar_lists(new_page):
    pg = new_page(); read(pg); save(pg)
    pg.goto(pg.base + f'beta/structures.html?project={P}&area=structures')
    pg.wait_for_selector('#areaTabs a[data-tab="rebar"]')
    assert 'Nothing here yet' in pg.inner_text('#out') or 'No structure lists yet' in pg.inner_text('#out')
    pg.click('#areaTabs a[data-tab="rebar"]'); pg.wait_for_selector('.note-card[data-id]')
    pg.click('#areaTabs a[data-tab="bridge"]'); pg.wait_for_url('**/structures.html*')
