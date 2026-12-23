"""Structure lists (Beta): Plan Set Import reads the roadway / drainage / lighting & ITS structure lists, and the
Structure Lists page shows each note with its bid items. tests/data/sample_structlists.pdf is MADE UP
(tools/make_structlist_sample.py): 3 structure list sheets, then a general notes sheet that only mentions them."""
import os
from conftest import export_list, DATA, open_beta_with_sample

PDF = os.path.join(DATA, 'sample_structlists.pdf')
P = 'struct_test'


def import_sample(pg):
    open_beta_with_sample(pg)
    pg.evaluate(f"ftSaveProject({{ id: '{P}', name: 'Structure list test', contractNumber: '3999', created: Date.now() }})")
    pg.goto(pg.base + f'beta/planset.html?project={P}')
    pg.wait_for_function(f"document.getElementById('projSel').value === '{P}'")
    pg.set_input_files('#pdfInput', PDF)
    pg.wait_for_function("/Found/.test(document.getElementById('scanStatus').textContent)", timeout=60000)


def test_finds_reads_and_saves_structure_lists(new_page):
    pg = new_page(); import_sample(pg)
    assert pg.input_value('#slPages') == '1-3'          # the general notes page only mentions the lists
    assert pg.input_value('#lcPages') == '' and pg.input_value('#schPages') == ''
    assert 'Drainage Structure List' in pg.inner_text('#slList')
    pg.click('#readBtn')
    pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    txt = pg.inner_text('#results')
    assert 'Roadway Structure List × 5' in txt and 'Drainage Structure List × 4' in txt and 'Lighting & ITS Structure List × 2' in txt
    assert 'Every TOTAL on the sheets matches the notes read' in txt
    pg.click('#saveBtn')
    pg.wait_for_selector('#step4:not(.hidden)')
    assert all(t in pg.inner_text('#doneLinks') for t in ('Quantities', 'Roadway', 'SLI structure list'))
    rec = pg.evaluate(f"ftGetStructureLists('{P}')")
    lists = {L['kind']: L for L in rec['lists']}
    assert list(lists) == ['roadway', 'drainage', 'lighting']
    rd = lists['roadway']
    assert [i['no'] for i in rd['items']] == ['623 1820', '623 1300', '406 0010', '613 0110', '201 0100']
    assert rd['items'][1]['desc'] == 'PULL BOX, TYPE 7' and rd['items'][4]['unit'] == 'LS'
    n3 = next(r for r in rd['rows'] if r['note'] == '3')
    assert n3['sheet'] == '5' and n3['q'] == {'4060010': 12.5, '6231820': 13}   # the quantity-only line joins note 3
    n2 = next(r for r in rd['rows'] if r['note'] == '2')
    assert n2['sta'] == "'S1' 14+00 TO 'S1' 14+85"                            # two-line station range
    n5 = next(r for r in rd['rows'] if r['note'] == '5')                       # a wide description stays whole
    assert n5['desc'].endswith('AS DIRECTED BY THE RESIDENT ENGINEER.') and n5['sta'] == "'S1' 20+00 to 'S1' 21+50"
    dr = lists['drainage']
    d1 = dr['rows'][0]
    assert (d1['sheet'], d1['note'], d1['county']) == ('6', 'D1', 'LYON')
    assert d1['desc'] == 'INSTALL 18-INCH RCP WITH FLARED END SECTIONS' and d1['q'] == {'6090220': 64, '2060110': 22}
    assert [(r['sheet'], r['note'], r['county']) for r in dr['rows'][2:]] == [('6', 'D3', 'LYON'), ('D2', 'D1', 'MINERAL')]
    assert dr['items'][0]['desc'] == '18-INCH RCP, CLASS III'
    lt = lists['lighting']
    # the sheet's Total and USE TOTAL rows, with the county they cover
    assert [(t['label'], t['scope'], t['sheet'], t['q'], t['use']) for t in lt['totals']] == [('TOTAL', 'LYON', 'SL3', {'6230100': 4, '6231820': 405, '6240500': 1}, {'6230100': 4, '6231820': 446, '6240500': 1})]
    assert [t['scope'] for t in lists['drainage']['totals']] == ['LYON', 'MINERAL', ''] and 'use' not in lists['drainage']['totals'][0]
    assert [(r['sheet'], r['group'], r['note'], r['desc']) for r in lt['rows']] == [('', 'LIGHTING', 'LT03', ''), ('', 'ITS', 'ITS05', '')]
    assert lt['rows'][1]['sta'] == "'S1' 20+00 to 'S1' 20+40" and lt['rows'][1]['county'] == 'LYON'
    assert not any(L['warnings'] for L in rec['lists'])


def test_structure_lists_page_and_transfer(new_page):
    pg = new_page(); import_sample(pg)
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    pg.click('#doneLinks a[href*="area=roadway"]'); pg.wait_for_selector('.note-card')
    assert pg.locator('.list-head h2').all_inner_texts() == ['Roadway Structure List']
    pg.goto(pg.base + f'beta/structures.html?project={P}')           # every list together
    pg.wait_for_selector('.note-card')
    out = pg.inner_text('#out')
    for t in ['Roadway Structure List', 'Drainage Structure List', 'Lighting & ITS Structure List', 'SHEET 6', 'LYON COUNTY']:
        assert t in out.upper() or t in out, t
    card = pg.locator('.note-card', has_text='Sheet 6 · Note D1')
    card.locator('.note-header').click()
    body = card.locator('.note-body').inner_text()
    assert '609 0220' in body and '64 LINFT' in body and '22 CUYD' in body
    # search
    pg.fill('#q', 'riprap')
    assert pg.locator('.note-card').count() == 1 and '1 found' in pg.inner_text('#qCount')
    pg.fill('#q', '')
    # by bid item: 3-inch conduit adds up over the roadway (120 + 13) and lighting (310 + 95) lists
    pg.click('#viewSeg button[data-v="item"]')
    c = pg.locator('.note-card', has_text='623 1820')
    assert '538 LINFT' in c.inner_text()
    # the lists travel with the project in a backup / Send to crew
    pkg = pg.evaluate("ftBackupEverything()")
    pd = next(p for p in pkg['projects'] if p['project']['id'] == P)
    assert len(pd['structureLists']['lists']) == 3
    pg.evaluate(f"ftSetSetting('ftStructLists:{P}', null)")
    pg.evaluate("pkg => ftImportSelected(pkg, null)", pkg)
    assert len(pg.evaluate(f"ftGetStructureLists('{P}')")['lists']) == 3


def test_beta_sample_lists_match_the_aeb(new_page):
    pg = new_page(1280)
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/structures.html?project=beta_test')
    pg.wait_for_selector('.note-card')
    pg.click('#viewSeg button[data-v="item"]')
    c = pg.locator('.note-card', has_text='603 0170')
    c.locator('.note-header').click()
    t = c.inner_text()
    assert '240 LINFT' in t and 'matches the structure lists' in t


def test_list_tabs_hide_and_csv_export(new_page):
    pg = new_page(1280, downloads=True)
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/structures.html?project=beta_test')
    pg.wait_for_selector('.note-card')
    tabs = pg.locator('#tabs .tab').all_inner_texts()
    assert tabs[0].startswith('All') and any(t.startswith('Drainage') for t in tabs)
    heads = pg.locator('.list-head h2').all_inner_texts()
    assert 'Roadway Structure List' in heads and 'Drainage Structure List' in heads
    # hide a list in the All tab: header stays, its notes go; remembered after a reload
    n = pg.locator('.note-card').count()
    pg.click('.list-head[data-list="roadway"]')
    assert 'hidden' in pg.inner_text('.list-head[data-list="roadway"]') and pg.locator('.note-card').count() < n
    pg.wait_for_timeout(300); pg.reload(); pg.wait_for_selector('.list-head')
    assert pg.locator('.list-head.shut[data-list="roadway"]').count() == 1
    # one list's tab shows only that list
    pg.click('#tabs .tab[data-tab="drainage"]')
    assert pg.locator('.list-head h2').all_inner_texts() == ['Drainage Structure List']
    dl = export_list(pg, 'csv')
    d = dl
    assert '_structures_Drainage_' in d.suggested_filename and d.suggested_filename.endswith('.csv')
    rows = open(d.path(), encoding='utf-8-sig').read().splitlines()
    # like the plan sheet: item number / description / unit header rows, a row per note, a TOTAL row
    assert rows[0] == 'County,Sheet,Note,Description,Station,Offset,202 0285,603 0170'   # offset: 60' LT to 60' RT
    assert rows[1] == ',,,,,,REMOVAL OF CULVERT PIPE,"18-INCH RCP, CLASS III"' and rows[2] == ',,,,,Unit,LINFT,LINFT'
    assert rows[3].startswith('Carson City,3,D1,REMOVE AND REPLACE') and rows[3].endswith(',60,120')
    assert "60' LT to 60' RT" in rows[3]
    assert rows[-1] == ',,,,,TOTAL,120,240' and len(rows) == 6
    # by bid item: one row per item, with the AEB quantity
    pg.click('#viewSeg button[data-v="item"]')
    pg.click('#tabs .tab[data-tab="all"]')
    dl = export_list(pg, 'csv')
    rows = open(dl.path(), encoding='utf-8-sig').read().splitlines()
    assert rows[0].startswith('Bid Item,Description,Unit,Structure List Qty')
    r = next(r for r in rows if r.startswith('603 0170') or '6030170' in r.replace(' ', '')[:8])
    assert ',240,' in r


def test_excel_export_tab_per_list(new_page):
    import openpyxl
    pg = new_page(1280, downloads=True)
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/structures.html?project=beta_test')
    pg.wait_for_selector('.note-card')
    # By list, All tab: one sheet per list, then the bid item totals
    dl = export_list(pg, 'xlsx')
    d = dl
    assert '_structures_' in d.suggested_filename and d.suggested_filename.endswith('.xlsx') and '_by_item' not in d.suggested_filename
    wb = openpyxl.load_workbook(open(d.path(), 'rb'))
    names = wb.sheetnames
    assert 'Roadway' in names and 'Drainage' in names and names[-1] == 'Bid item totals'
    dr = list(wb['Drainage'].iter_rows(values_only=True))
    assert dr[0] == ('County', 'Sheet', 'Note', 'Description', 'Station', 'Offset', '202 0285', '603 0170')
    assert dr[1][6:] == ('REMOVAL OF CULVERT PIPE', '18-INCH RCP, CLASS III') and dr[2][5:] == ('Unit', 'LINFT', 'LINFT')
    assert dr[3][:3] == ('Carson City', '3', 'D1') and dr[3][6:] == (60, 120)      # quantities are numbers, sheet stays text
    assert dr[-1][5:] == ('TOTAL', 120, 240)
    rd = list(wb['Roadway'].iter_rows(values_only=True))
    assert rd[0][:5] == ('Sheet', 'Note', 'Description', 'Station', 'Offset') and rd[3][4:] == ('RT', 1200, None)   # no County column; side only
    assert wb['Drainage'].freeze_panes == 'A4'
    tot = list(wb['Bid item totals'].iter_rows(values_only=True))
    assert tot[0][:4] == ('Bid Item', 'Description', 'Unit', 'Structure List Qty')
    r = next(r for r in tot[1:] if str(r[0]).replace(' ', '') == '6030170')
    assert r[3] == 240
    # By bid item, one list's tab: a single sheet
    pg.click('#viewSeg button[data-v="item"]')
    pg.click('#tabs .tab[data-tab="drainage"]')
    dl = export_list(pg, 'xlsx')
    assert '_structures_Drainage_by_item_' in dl.suggested_filename
    wb = openpyxl.load_workbook(open(dl.path(), 'rb'))
    assert wb.sheetnames == ['By bid item']


def test_offsets_from_plan_sheet_notes(new_page):
    """Plan Set Import finds each note on its plan sheet (sample pages 5-6, made up) by station, then number and
    words, and takes the offset from there; the Structure Lists page and its export show it."""
    pg = new_page(downloads=True); import_sample(pg)
    pg.click('#readBtn'); pg.wait_for_selector('#step3:not(.hidden)', timeout=60000)
    assert 'found on their plan sheet' in pg.inner_text('#results')
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    rec = pg.evaluate(f"ftGetStructureLists('{P}')")
    rows = {(L['kind'], r['sheet'], r['note']): r for L in rec['lists'] for r in L['rows']}
    loc = lambda k: pg.evaluate('r => { const l = FTStruct.locate(r); return l && [l.pts.map(p => [p.sta, p.off]), l.from, FTStruct.offText(l)]; }', rows[k])
    n1 = rows[('roadway', '4', '1')]
    assert n1['plan']['note'] == '1' and n1['plan']['sta'] == "'S1' 10+50 to 'S1' 12+10"
    assert loc(('roadway', '4', '1')) == [[[1050, 18.5], [1210, 18.5]], 'plan', "18.5' RT"]
    # the plan sheet numbers it 3; found by its station
    n2 = rows[('roadway', '4', '2')]
    assert n2['plan']['note'] == '3' and loc(('roadway', '4', '2'))[2] == "24' LT"
    # station, offset pairs: a drop inlet, and riprap from one offset to another (one station: drawn as a line)
    assert loc(('drainage', '6', 'D2')) == [[[1610, 22.5]], 'plan', "22.5' RT"]
    assert loc(('drainage', '6', 'D3')) == [[[1640, 30], [1640, 45]], 'plan', "30' RT to 45' RT"]
    # the list's own station offsets stay
    assert loc(('drainage', '6', 'D1'))[2] == "64' LT to 64' RT"
    # notes with no plan sheet in the PDF have no plan note
    assert 'plan' not in rows[('roadway', '5', '3')]
    pg.goto(pg.base + f'beta/structures.html?project={P}')
    pg.wait_for_selector('.note-card')
    card = pg.locator('.note-card', has_text='Sheet 4 · Note 2')
    assert "24' LT" in card.locator('.note-sta').inner_text()
    card.locator('.note-header').click()
    assert 'Plan sheet 4, note 3' in card.locator('.note-body').inner_text()
    pg.fill('#q', 'SHT6-D3')
    assert pg.locator('.note-card').count() == 1


def test_locate_and_project_wide(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/structures.html')
    pg.wait_for_function("typeof FTStruct !== 'undefined'")
    loc = lambda r: pg.evaluate('r => FTStruct.locate(r)', r)
    # stations on two alignments, or more than a mile apart: a project-wide note
    assert loc({'sta': "'S1' 10+00 to 'X' 90+00", 'desc': 'IF SOFT SUBGRADE IS FOUND'})['wide']
    assert loc({'sta': "'S1' 10+00 to 'S1' 70+00", 'desc': ''})['wide']
    assert not loc({'sta': '"LE" 99+45 to "LE" 106+76', 'desc': ''})['wide']
    # one station on the list, the description runs FROM one point TO another (with a note in brackets between)
    l = loc({'sta': '"S1" 21+10', 'desc': 'REMOVE EXISTING 18" X 50\' CMP FROM "S1" 21+10, 24.5\' LT (IE = 1.0) TO "S1" 21+40, 26.0\' RT.'})
    assert l['range'] and [(p['sta'], p['off']) for p in l['pts']] == [(2110, -24.5), (2140, 26.0)]
    # a single offset in the description; side only; nothing
    assert loc({'sta': "'S1' 12+40.50", 'desc': 'ADJUST MANHOLE COVER 14.25 RT.'})['pts'][0]['off'] == 14.25
    p = loc({'sta': "'S1' 18+20", 'desc': 'RECONSTRUCT DRIVEWAY, RT.'})['pts'][0]
    assert p.get('off') is None and p['side'] == 'RT'
    assert pg.evaluate("FTStruct.tag({ sheet: '6', note: 'D1' })") == 'SHT6-D1'
    assert pg.evaluate("FTStruct.tag({ sheet: '', note: 'LT03' })") == 'LT03'


def test_sli_list_under_any_title(new_page):
    """The title names the work in it, in any mix and order; every one is the same SLI list, Total rows included"""
    pg = new_page(); pg.goto(pg.base + 'planset.html')
    got = pg.evaluate("""async titles => {
      const lib = await FTPlans.loadPdfJs(), doc = await lib.getDocument({ data: await (await fetch('tests/data/sample_structlists.pdf')).arrayBuffer() }).promise;
      const run = async (n, t, plain) => {
        const px = await FTStruct.pageItems(lib, await doc.getPage(n)), old = px.words.filter(w => w.h > 11 && w.y < 120);
        const h = old[0].h, y0 = Math.min(...old.map(w => w.y)), xc = (Math.min(...old.map(w => w.x0)) + Math.max(...old.map(w => w.x1))) / 2;
        px.words = px.words.filter(w => !old.includes(w));
        if (plain) for (const w of px.words) { if (/^(LT|ITS)\\d/.test(w.s)) w.s = w.s.replace(/\\D+/, ''); if (/^(LIGHTING|ITS)$/.test(w.s)) w.s = 'WORK'; }
        t.split('|').forEach((line, i) => { let x = xc - line.length * h * 0.3; for (const s of line.split(' ')) { const x1 = x + s.length * h * 0.6; px.words.push({ ...old[0], s, x0: x, x1, xc: (x + x1) / 2, y: y0 + i * h * 1.25 }); x = x1 + h * 0.3; } });
        const r = FTStruct.readItems(px, n); return r && [r.kind, r.rows.length, r.totals.length && r.totals[r.totals.length - 1].use ? 1 : 0];
      };
      const out = {}; for (const t of titles) out[t] = await run(3, t, true);
      return { out, plain: await run(3, 'STRUCTURE LIST'), road: await run(1, 'STRUCTURE LIST'), road2: await run(1, 'ROADWAY|STRUCTURE LIST'), drain: await run(2, 'DRAINAGE|STRUCTURE LIST'), sign: await run(1, 'SIGN STRUCTURE LIST') };
    }""", SLI_TITLES)
    assert {t: v for t, v in got['out'].items() if v != ['lighting', 2, 1]} == {}
    assert got['plain'] == ['lighting', 2, 1]                       # told by its notes (LT03, ITS05)
    assert (got['road'][0], got['road2'][0], got['drain'][0], got['sign'][0]) == ('roadway', 'roadway', 'drainage', 'other')


SLI_TITLES = ['LIGHTING STRUCTURE LIST', 'ITS STRUCTURE LIST', 'SIGNAL STRUCTURE LIST', 'SIGNALS STRUCTURE LIST', 'TRAFFIC SIGNAL|STRUCTURE LIST', 'LIGHTING AND ITS|STRUCTURE LIST', 'ITS AND LIGHTING|STRUCTURE LIST',
              'SIGNAL AND LIGHTING|STRUCTURE LIST', 'LIGHTING, SIGNALS, AND ITS|STRUCTURE LIST', 'SIGNALS, LIGHTING & ITS|STRUCTURE LIST', 'ITS/SIGNAL|STRUCTURE LIST', 'LIGHTING/ITS/SIGNALS|STRUCTURE LIST', 'I.T.S. STRUCTURE LIST',
              'SLI STRUCTURE LIST', 'SLI|STRUCTURES LIST', 'S.L.I.|STRUCTURE LIST', 'INTELLIGENT TRANSPORTATION SYSTEMS|STRUCTURE LIST', 'INTELLIGENT TRANSPORTATION SYSTEM (ITS)|STRUCTURE LIST', 'SIGNALS, LIGHTING, AND|INTELLIGENT TRANSPORTATION|SYSTEMS (ITS)|STRUCTURE LIST',
              'LIGHTING, TRAFFIC SIGNALS AND INTELLIGENT TRANSPORTATION SYSTEMS|STRUCTURE LIST', 'STREET LIGHTS|STRUCTURE LIST', 'ELECTRICAL STRUCTURE LIST', 'STRUCTURE LIST - ITS', 'STRUCTURE LIST|(LIGHTING AND SIGNALS)']
