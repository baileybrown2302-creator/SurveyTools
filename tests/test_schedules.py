"""Schedules (beta/schedules.html, beta/lib/schedules.js): reading lighting / signal / ITS schedule sheets from a
plan PDF into a project checklist.  The PDFs in tests/data are MADE UP (tools/make_schedule_samples.py)."""
import base64, csv, io, os
from conftest import DATA, open_beta_with_sample

TEXT_PDF = os.path.join(DATA, 'sample_schedules_text.pdf')
SCAN_PDF = os.path.join(DATA, 'sample_schedules_scanned.pdf')
P = 'beta_test'


def read_pdf(pg, name, pages):
    """Run the reader in the page on tests/data/<name> (pages: list, or 'find')."""
    return pg.evaluate("""async ([url, pages]) => {
      const lib = await FTPlans.loadPdfJs(), pdf = await lib.getDocument(url).promise;
      if (pages === 'find') return await FTSched.findSheets(pdf, {});
      return await FTSched.readSheets(pdf, pages, { fileName: 'sample.pdf' }); }""", [pg.base + 'tests/data/' + name, pages])


def by(items, kind, no, schedule=None):
    hits = [i for i in items if i['kind'] == kind and i['itemNo'] == no and (schedule is None or i['schedule'] == schedule)]
    assert len(hits) == 1, f'{kind} {no}: {len(hits)} found'
    return hits[0]


def open_schedules(pg, width=430):
    open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/schedules.html?project={P}')
    pg.wait_for_selector('#mainArea:not(.hidden)')


def import_pdf(pg, path, pages=None):
    pg.click('text=Import plan PDF')
    pg.set_input_files('#pdfInput', path)
    pg.wait_for_function("document.getElementById('readBtn') && !document.getElementById('readBtn').disabled && document.getElementById('pageInput').value !== ''", timeout=30000)
    if pages:
        pg.fill('#pageInput', pages)
    pg.click('#readBtn')
    pg.wait_for_selector('#impStep3:not(.hidden)', timeout=120000)


def items_in_db(pg):
    return pg.evaluate(f"ftGetScheduleItems('{P}')")


# ── Reader ───────────────────────────────────────────────────────────────

def test_finds_schedule_sheets_in_text_pdf(new_page):
    pg = new_page(); open_schedules(pg)
    r = read_pdf(pg, 'sample_schedules_text.pdf', 'find')
    assert not r['scanned']
    assert [(p['page'], p['sheet'], p['schedule']) for p in r['pages']] == [(1, 'LT01', 'Lighting'), (2, 'ITS01', 'ITS')]
    assert sorted(r['pages'][0]['tables']) == ['conduit', 'lightpole', 'pedestal', 'pullbox']


def test_reads_text_pdf_exactly(new_page):
    pg = new_page(); open_schedules(pg)
    r = read_pdf(pg, 'sample_schedules_text.pdf', [1, 2, 3])
    items = r['items']
    assert not r['usedOCR']
    count = lambda k, s: len([i for i in items if i['kind'] == k and i['schedule'] == s])
    assert (count('conduit', 'Lighting'), count('pullbox', 'Lighting'), count('lightpole', 'Lighting'), count('pedestal', 'Lighting')) == (6, 5, 4, 1)
    assert (count('conduit', 'ITS'), count('itspole', 'ITS')) == (4, 2)
    assert not [i for i in items if i['flags']], [i['flags'] for i in items if i['flags']]
    # pull boxes: label, station, offset, side, existing (EX. column), type, comments
    pb = by(items, 'pullbox', '01b')
    assert (pb['align'], pb['sta'], pb['offAbs'], pb['off'], pb['side'], pb['existing'], pb['type']) == ('S1', 1395, 34, 34, 'RT', True, 'NO. 3 1/2')
    assert 'PROTECT IN PLACE' in pb['comments']
    pc = by(items, 'pullbox', '01c')
    assert (pc['sta'], pc['off'], pc['side'], pc['existing']) == (1655, -36, 'LT', False)
    assert by(items, 'pullbox', '01d')['removeExisting']
    # luminaires: pole type and luminaire type are separate columns
    lp = by(items, 'lightpole', '0104')
    assert (lp['sta'], lp['offAbs'], lp['side'], lp['type'], lp['lumType']) == (1905, 40, 'LT', '30-A', 'LED-2')
    assert by(items, 'pedestal', 'SP-01a')['sta'] == 1100
    # conduit runs: one item per run, its sub-rows (one per conduit) kept, From / To / length / drill
    c3 = by(items, 'conduit', '0103', 'Lighting')
    assert (c3['from'], c3['to'], c3['lengthFt']) == ('PULL BOX (01a)', 'PULL BOX (01b)', 250)
    assert c3['dirDrill'] and len(c3['sub']) == 3
    assert by(items, 'conduit', '0105', 'Lighting')['existing']        # EX. column and green row
    c23 = by(items, 'conduit', '0203', 'ITS')
    assert (c23['from'], c23['to'], c23['lengthFt'], len(c23['sub'])) == ('ITS VAULT (02a)', 'ITS VAULT (02b)', 410, 4)
    its = by(items, 'itspole', '02B')
    assert (its['sta'], its['offAbs'], its['side']) == (2390, 58, 'LT')
    # the notes sheet has no tables
    assert any('Page 3' in w for w in r['warnings'])


def test_reads_scanned_pdf_with_ocr(new_page):
    pg = new_page(); open_schedules(pg)
    r = read_pdf(pg, 'sample_schedules_scanned.pdf', [1, 2, 3])
    items = r['items']
    assert r['usedOCR']
    want = {('signalpole', '01A'): (2050, 42, 'RT'), ('signalpole', '01B'): (2055, 44, 'LT'), ('signalpole', '01C'): (2120, 46, 'LT'),
            ('signalpole', '01D'): (2125, 45, 'RT'), ('pullbox', '01a'): (2040, 50, 'RT'), ('pullbox', '01b'): (2048, 52, 'LT'),
            ('pullbox', '01c'): (2080, 55, 'RT'), ('pullbox', '01d'): (2118, 54, 'LT'), ('pullbox', '01e'): (2130, 53, 'RT'), ('pullbox', '01f'): (2160, 48, 'RT')}
    got = {(i['kind'], i['itemNo']): (i.get('sta'), i.get('offAbs'), i.get('side')) for i in items if i['kind'] in ('signalpole', 'pullbox')}
    right = [k for k, v in want.items() if got.get(k) == v]
    assert len(right) >= 9, f'only {len(right)} of 10 read right: {got}'
    # every offset read wrong carries a check mark; and not too many right ones do
    full = {(i['kind'], i['itemNo']): i for i in items if i['kind'] in ('signalpole', 'pullbox')}
    off_flag = lambda i: any('offset' in f for f in i['flags'])
    for k, v in want.items():
        if k in full and full[k].get('offAbs') != v[1]:
            assert off_flag(full[k]), f'{k}: offset {full[k].get("offAbs")} (should be {v[1]}) not flagged'
    assert sum(off_flag(full[k]) for k in want if k in full) <= 3
    assert all(i['schedule'] == 'Signal' for i in items)
    assert by(items, 'signalpole', '01D')['existing']              # green row + X
    # signal heads: one item per vehicle-head line, placed at the pole
    heads = [i for i in items if i['kind'] == 'head']
    assert len(heads) >= 8
    h = [i for i in heads if i['parentNo'] == '01A']
    assert len(h) == 3 and h[0]['sta'] == 2050
    # conduit runs continue over two sheets
    runs = sorted(i['itemNo'] for i in items if i['kind'] == 'conduit')
    assert runs == ['0101', '0102', '0103', '0104', '0105', '0106', '0107']
    assert by(items, 'conduit', '0103')['lengthFt'] == 95


def test_offset_doubt(new_page):
    """Scanned sheets: each offset is read twice; different numbers, or letters in the cell, mean "check it"."""
    pg = new_page(); pg.goto(pg.base + 'beta/schedules.html')
    d = lambda a, b: pg.evaluate('([a, b]) => FTSched.offsetDoubt(a, b)', [a, b])
    assert d("55'", '59') == {'read': 55, 'alt': 59}
    assert d("53'", '53') is None and d('53"', "53'") is None
    assert d('Is', '77') == {'read': 1, 'alt': None}            # letters turned into a number
    assert d('11', '111') == {'read': 11, 'alt': 111}           # a dropped digit
    assert d("60'", '') == {'read': 60, 'alt': None}             # second read found nothing
    assert d("53'", None) is None and d('', '5') is None


# ── Page: import, checklist, status, re-import ───────────────────────────

def test_import_saves_items_and_maps_alignment(new_page):
    pg = new_page(); open_schedules(pg)
    before = len(items_in_db(pg))
    import_pdf(pg, TEXT_PDF)
    assert pg.locator('#pvTable tbody tr').count() > 20
    # "S1" is matched to the sample project's only alignment
    assert pg.evaluate("document.querySelector('#pvAlignMap select').value") != ''
    # fix a value in the preview before saving
    row = pg.locator('#pvTable tr', has=pg.locator('input[value="01e"]'))
    row.locator('input[type=text]').nth(2).fill('21+55'); row.locator('input[type=text]').nth(2).dispatch_event('change')
    pg.click('#saveImpBtn')
    pg.wait_for_selector('#importModal.hidden', state='attached')
    items = items_in_db(pg)
    assert len(items) == before + 22 - 9     # the sample project already has poles 0101-0103, boxes 01a-01c, SP-01a and runs 0101-0102 (same ids)
    e = by(items, 'pullbox', '01e', 'Lighting')
    assert e['sta'] == 2155 and e['source']['sheet'] == 'LT01' and e['source']['page'] == 1
    sp = pg.evaluate(f"ftGetScheduleProject('{P}')")
    al = pg.evaluate(f"FTAlign.getForProject('{P}').then(a => a[0].id)")
    assert sp['alignMap']['S1'] == al
    # conduit runs are linked to the items they connect (for the map)
    c = by(items, 'conduit', '0103', 'Lighting')
    assert c['fromId'] == f'{P}|Lighting|pullbox|01a' and c['toId'] == f'{P}|Lighting|pullbox|01b'
    assert by(items, 'conduit', '0102', 'Lighting')['toId'] == f'{P}|Lighting|lightpole|0101'


def test_status_note_and_reimport_keeps_them(new_page):
    pg = new_page(); open_schedules(pg)
    import_pdf(pg, TEXT_PDF)
    pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal.hidden', state='attached')
    pg.fill('#fSearch', '01 d')
    pg.click('#cardList .card >> nth=0')
    assert '01d' in pg.inner_text('#itemSheet .modal-title')
    pg.fill('#initials', 'qa')
    pg.click('#itemSheet .stbtn:has-text("Installed")')
    pg.wait_for_function("document.querySelector('#itemSheet .hist').textContent.includes('Installed')")
    pg.fill('#noteBox', 'Lid cracked'); pg.dispatch_event('#noteBox', 'change')
    pg.wait_for_timeout(300)
    it = pg.evaluate(f"ftGetScheduleItem('{P}|Lighting|pullbox|01d')")
    assert it['status'] == 'installed' and it['history'][-1]['by'] == 'QA' and it['note'] == 'Lid cracked'
    # an item that is not in the next import gets flagged, never deleted
    pg.evaluate(f"""ftSaveScheduleItem({{ id: '{P}|Lighting|pullbox|01z', projectId: '{P}', schedule: 'Lighting', kind: 'pullbox', itemNo: '01z', flags: [], status: 'not_started', history: [] }})""")
    pg.click('#itemModal .x')
    pg.reload(); pg.wait_for_selector('#mainArea:not(.hidden)')
    import_pdf(pg, TEXT_PDF, '1')
    pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal.hidden', state='attached')
    it = pg.evaluate(f"ftGetScheduleItem('{P}|Lighting|pullbox|01d')")
    assert it['status'] == 'installed' and it['note'] == 'Lid cracked' and len(it['history']) == 1
    gone = pg.evaluate(f"ftGetScheduleItem('{P}|Lighting|pullbox|01z')")
    assert gone and gone['missing']
    # ITS was not imported this time: its items are not touched
    assert not pg.evaluate(f"ftGetScheduleItem('{P}|ITS|itspole|02A')")['missing']


def test_filters_search_and_bulk_status(new_page):
    pg = new_page(); open_schedules(pg)
    import_pdf(pg, TEXT_PDF)
    pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal.hidden', state='attached')
    cards = lambda: pg.locator('#cardList .card').count()
    total = cards()
    pg.click('#schChips button:has-text("ITS")')
    assert cards() == 6
    pg.click('#schChips button:has-text("All schedules")')
    # station range (conduits have no station and drop out)
    pg.fill('#fFrom', '13+00'); pg.dispatch_event('#fFrom', 'change')
    pg.fill('#fTo', '17+00'); pg.dispatch_event('#fTo', 'change')
    nos = pg.eval_on_selector_all('#cardList .card .t1', 'els => els.map(e => e.textContent.trim().split(/\\s+/)[0])')
    assert sorted(nos) == sorted(['0102', '0103', '01b', '01c'])
    # existing off
    pg.uncheck('#fExisting')
    assert '01b' not in pg.inner_text('#cardList')
    pg.check('#fExisting')
    pg.fill('#fFrom', ''); pg.dispatch_event('#fFrom', 'change'); pg.fill('#fTo', ''); pg.dispatch_event('#fTo', 'change')
    # search ignores spaces, dashes and case
    for q in ('01-C', '01 c', '01c'):
        pg.fill('#fSearch', q)
        assert pg.locator('#cardList .card').count() == 1 and '01c' in pg.inner_text('#cardList')
    pg.fill('#fSearch', '')
    assert cards() == total
    # bulk: select the ITS items and mark them Staked out
    pg.evaluate("ftSetSetting('ftInitials', 'BB')")
    pg.click('#schChips button:has-text("ITS")')
    pg.click('#selectBtn')
    pg.click('#bulkBar button:has-text("All")')
    pg.click('#bulkBar button:has-text("Staked out")')
    pg.wait_for_function("!document.querySelector('#statusChips') || document.querySelector('#statusChips').textContent.includes('Staked out6')")
    its = [i for i in items_in_db(pg) if i['schedule'] == 'ITS']
    assert len(its) == 6 and all(i['status'] == 'staked' and i['history'][-1]['by'] == 'BB' for i in its)


def export(pg, what, fmt):
    """Open Export, pick 'Plan list only' / 'With inspection markups', save as 'Excel' / 'CSV'; returns the download."""
    pg.click('#mainArea button:has-text("Export")')
    pg.wait_for_selector('#exportModal:not(.hidden)')
    pg.click(f'#exportModal .expopt[data-w="{what}"]')
    with pg.expect_download() as d:
        pg.click('#expXlsx' if fmt == 'xlsx' else '#expCsv')
    pg.wait_for_selector('#exportModal', state='hidden')
    return d.value


def csv_rows(dl):
    return list(csv.DictReader(io.StringIO(open(dl.path(), encoding='utf-8-sig').read())))


def xlsx_sheets(dl):
    import openpyxl
    wb = openpyxl.load_workbook(open(dl.path(), 'rb'))
    return {ws.title: [[c if c is not None else '' for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}


APP_COLS = {'Status', 'Status date', 'Initials', 'Note', 'Photos', 'Needs check', 'History'}


def test_csv_export_with_markups(new_page):
    pg = new_page(downloads=True); open_schedules(pg)
    pg.click('#statusChips button:has-text("Installed")')
    dl = export(pg, 'markups', 'csv')
    rows = csv_rows(dl)
    assert dl.suggested_filename.startswith('0000_TEST_Beta_Sample_schedules_Installed_markups_') and dl.suggested_filename.endswith('.csv')
    assert [r['Item'] for r in rows] == ['0102']
    r = rows[0]
    assert (r['Schedule'], r['Kind'], r['Alignment'], r['Station'], r['Offset'], r['LT/RT'], r['Status'], r['Initials']) == ('Lighting', 'Light pole', 'S1', '14+00', '38', 'RT', 'Installed', 'BB')
    assert r['Type'] == 'TYPE 30-A' and r['Status date'] and r['History'].startswith('Installed ') and r['History'].endswith(' BB')


def test_csv_plan_list_has_no_app_markups(new_page):
    pg = new_page(downloads=True); open_schedules(pg)
    dl = export(pg, 'plan', 'csv')
    rows = csv_rows(dl)
    assert '_plan_list_' in dl.suggested_filename
    assert not APP_COLS & set(rows[0].keys()), rows[0].keys()
    assert len(rows) == 13
    pb = [r for r in rows if r['Item'] == '01b'][0]
    assert (pb['Kind'], pb['Station'], pb['Offset'], pb['LT/RT'], pb['Existing'], pb['Type'], pb['Comments']) == ('Pull box', '13+95', '34', 'RT', 'Yes', 'NO. 3 1/2', 'PROTECT IN PLACE')
    lp = [r for r in rows if r['Item'] == '0101' and r['Kind'] == 'Light pole'][0]
    assert (lp['POLE TYPE'], lp['ARM LENGTH'], lp['Plan sheet']) == ('TYPE 30-A', "15'", 'LT01')


def test_excel_plan_list_one_tab_per_table(new_page):
    pg = new_page(downloads=True); open_schedules(pg)
    import_pdf(pg, TEXT_PDF, '1-2'); pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal', state='hidden')
    pg.click('#schChips button:has-text("Lighting")')
    dl = export(pg, 'plan', 'xlsx')
    assert dl.suggested_filename.endswith('.xlsx') and '_Lighting_plan_list_' in dl.suggested_filename
    sh = xlsx_sheets(dl)
    assert list(sh) == ['Lighting - Light poles', 'Lighting - Pull boxes', 'Lighting - Conduit runs', 'Lighting - Service pedestals']
    for rows in sh.values():
        assert not APP_COLS & set(rows[0])
    poles = sh['Lighting - Light poles']
    hd = poles[0]
    assert hd[:6] == ['Item', 'Alignment', 'Station', 'Offset', 'LT/RT', 'POLE TYPE'] and 'POLE STATION' not in hd
    p4 = dict(zip(hd, [r for r in poles if r[0] == '0104'][0]))
    assert (p4['Station'], p4['Offset'], p4['LT/RT'], p4['POLE TYPE'], p4['LUMINAIRE TYPE']) == ('19+05', 40, 'LT', '30-A', 'LED-2')
    # a conduit run with three conduits: one line per conduit, like the plan sheet
    cr = sh['Lighting - Conduit runs']; hd = cr[0]
    run = [dict(zip(hd, r)) for r in cr[1:] if r[0] == '0103']
    assert len(run) == 3 and run[0]['FROM'] == 'PULL BOX (01a)' and run[0]['TO'] == 'PULL BOX (01b)' and str(run[0]['LENGTH (LF)']) == '250'
    assert run[1]['FROM'] == '' and all(r['CONDUIT SIZE'] for r in run)


def test_excel_with_markups_and_history(new_page):
    pg = new_page(downloads=True); open_schedules(pg)
    dl = export(pg, 'markups', 'xlsx')
    sh = xlsx_sheets(dl)
    assert list(sh) == ['Lighting - Light poles', 'Lighting - Pull boxes', 'Lighting - Conduit runs', 'Lighting - Service pedestals',
                        'Signal - Signal poles', 'Signal - Signal heads', 'Signal - Cabinets', 'Status history']
    poles = sh['Lighting - Light poles']; hd = poles[0]
    assert hd[-6:] == ['Status', 'Status date', 'Initials', 'Note', 'Photos', 'Needs check']
    p2 = dict(zip(hd, [r for r in poles if r[0] == '0102'][0]))
    assert (p2['Status'], p2['Initials']) == ('Installed', 'BB')
    pb = sh['Lighting - Pull boxes']
    assert dict(zip(pb[0], [r for r in pb if r[0] == '01c'][0]))['Needs check'] == 'OCR not sure: offset'
    heads = sh['Signal - Signal heads']
    assert heads[0][:2] == ['Item', 'Pole'] and heads[1][:2] == ['01A-H1', '01A']
    hist = sh['Status history']
    assert hist[0] == ['Schedule', 'Kind', 'Item', 'Status', 'Date', 'Time', 'Initials']
    assert [(r[2], r[3], r[6]) for r in hist[1:]] == [('0102', 'Installed', 'BB')]


def test_desktop_table_view(new_page):
    pg = new_page(1280); open_schedules(pg)
    assert pg.is_visible('#tableWrap .sc-table') and not pg.is_visible('#cardList')
    assert pg.locator('#tableWrap tbody tr').count() == 13
    pg.click('#tableWrap th:has-text("Station")')
    first = pg.inner_text('#tableWrap tbody tr >> nth=0')
    assert 'SP-01a' in first or '11+00' in first
    pg.click('#tableWrap tbody tr >> nth=0')
    pg.wait_for_selector('#itemModal:not(.hidden)')
    assert 'SP-01a' in pg.inner_text('#itemSheet .modal-title')


# ── Photos, backup and delete ────────────────────────────────────────────

def test_photo_and_backup_round_trip(new_page, tmp_path):
    pg = new_page(); open_schedules(pg)
    pg.click('#cardList .card >> nth=0')
    # a tiny JPEG made in the page
    png = pg.evaluate("""() => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const x = c.getContext('2d'); x.fillStyle = '#c00'; x.fillRect(0, 0, 40, 30); return c.toDataURL('image/jpeg'); }""")
    path = tmp_path / 'photo.jpg'
    path.write_bytes(base64.b64decode(png.split(',')[1]))
    pg.set_input_files('#photoInput', str(path))
    pg.wait_for_selector('#photoBox .ph img')
    res = pg.evaluate(f"""async () => {{
      const m = await ftGetProjectManifest('{P}'), ids = m.scheduleItems.map(i => i.id);
      const sel = [{{ projectId: '{P}', levelLoops: [], controlPoints: [], stakeSessions: [], materialIndices: [], compactionTests: [], soilTests: [], bidContracts: [], alignments: [], scheduleItems: ids }}];
      const noPhotos = await ftExportSelected(sel), withPhotos = JSON.parse(JSON.stringify(await ftExportSelected(sel, {{ schedulePhotos: true }})));
      const full = await ftBackupEverything();
      await ftDeleteSchedulesForProject('{P}');
      const after = (await ftGetScheduleItems('{P}')).length;
      const sum = await ftImportSelected(withPhotos, null);
      const photos = await ftGetSchedulePhotosForProject('{P}');
      return {{ n: ids.length, noPhotos: noPhotos.projects[0].schedulePhotos, withPhotos: withPhotos.projects[0].schedulePhotos.length,
        sp: !!withPhotos.projects[0].scheduleProject, full: full.projects.find(p => p.project.id === '{P}').scheduleItems.length, after,
        back: (await ftGetScheduleItems('{P}')).length, photos: photos.length, isBlob: photos[0] && photos[0].blob instanceof Blob && photos[0].blob.size > 100,
        map: (await ftGetScheduleProject('{P}')).alignMap, sum }}; }}""")
    assert res['n'] == 13 and res['noPhotos'] is None and res['withPhotos'] == 1 and res['sp']
    assert res['full'] == 13 and res['after'] == 0 and res['back'] == 13
    assert res['photos'] == 1 and res['isBlob'] and res['map'].get('S1')


def test_project_manager_backup_tree_and_delete(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/project_manager.html')
    pg.wait_for_timeout(500)
    pg.evaluate('openBackupExport()')
    pg.wait_for_selector('#selTreeWrap .tree-cat-cb[data-cat="scheduleItems"]', state='attached')
    assert pg.is_visible('#schedPhotosRow')
    assert pg.locator('#selTreeWrap .tree-item-cb[data-cat="scheduleItems"]').count() == 13
    sel = pg.evaluate("getSelectionFromContainer('selTreeWrap')")
    assert len([s for s in sel if s['projectId'] == P][0]['scheduleItems']) == 13
    pg.evaluate(f"deleteProject('{P}')")
    pg.wait_for_timeout(500)
    assert pg.evaluate(f"ftGetScheduleItems('{P}').then(a => a.length)") == 0
    assert pg.evaluate(f"ftGetScheduleProject('{P}')") is None


# ── Station / Offset map and navigation ──────────────────────────────────

def test_navigate_to_schedule_item(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav&sched=' + f'{P}|Lighting|lightpole|0103'.replace('|', '%7C'))
    pg.wait_for_function("PS && PS().target && PS().target.sta === 1650", timeout=15000)
    t = pg.evaluate('PS().target')
    al = pg.evaluate(f"FTAlign.getForProject('{P}').then(a => a[0].id)")
    assert (t['alignId'], t['sta'], t['off']) == (al, 1650, -40)
    # the map's schedule layer places the items, coloured by status
    pg.wait_for_function("document.querySelectorAll('.ftmap-sch').length >= 9", timeout=15000)


def test_map_filter_has_no_schedules_without_items(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.evaluate(f"ftDeleteSchedulesForProject('{P}')")
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_selector('a[title^="Map filter"]', state='attached', timeout=15000)
    pg.wait_for_timeout(800)
    pg.click('a[title^="Map filter"]')
    pg.wait_for_selector('.ftmap-filt input[data-id="cp"]')
    assert pg.locator('.ftmap-filt input[data-id="sch"]').count() == 0


def test_rows_split_when_a_row_rule_is_missing(new_page):
    # a rule between two rows that isn't found (faint or broken on a scan) used to join them into one item
    # ("05 20" + "05 21" read as 052021). Drop rules from the made-up sample and read again.
    pg = new_page(); open_schedules(pg)
    r = pg.evaluate("""async url => { const lib = await FTPlans.loadPdfJs(), pdf = await lib.getDocument(url).promise;
      const read = async drop => { const m = await FTSched.pageModel(pdf, 1, {}); m.titles = FTSched.titlesFromWords(m.words);
        const out = {};
        for (const t of m.titles) {
          const tb = FTSched.tableFrame(m, t); if (!tb) continue;
          let tab = FTSched.readTable(m, tb, t.kind); if (!tab || tab.rows.length < 4) continue;
          if (drop) {
            // remove the full rule under the 2nd data row and every rule piece at that height
            const y = tab.rows[1].y1;
            m.rules.h = m.rules.h.filter(h => Math.abs(h.y - y) > 0.8 || h.x1 < tb.x0 || h.x0 > tb.x1);
            tab = FTSched.readTable(m, tb, t.kind);
          }
          out[t.kind + '@' + Math.round(t.y)] = FTSched.itemsFromTable(tab, { schedule: 'X', page: 1 }).filter(i => i.kind !== 'head').map(i => i.itemNo);
        }
        return out; };
      return { before: await read(false), after: await read(true) }; }""", pg.base + 'tests/data/sample_schedules_text.pdf')
    assert r['before'] and r['before'] == r['after'], r


def test_drag_and_drop_a_pdf_opens_the_import(new_page):
    from test_planset import DROP_JS
    pg = new_page(width=1280); open_schedules(pg)
    assert pg.evaluate("document.getElementById('importModal').classList.contains('hidden')")
    assert pg.evaluate(DROP_JS, [pg.base + 'tests/data/sample_schedules_text.pdf', 'sample_schedules_text.pdf'])
    pg.wait_for_function("!document.getElementById('importModal').classList.contains('hidden') && document.getElementById('pageInput').value !== ''", timeout=30000)


def test_delete_items_one_and_bulk(new_page):
    pg = new_page(); open_schedules(pg)
    import_pdf(pg, TEXT_PDF)
    pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal.hidden', state='attached')
    pg.on('dialog', lambda d: d.accept())
    n0 = len(items_in_db(pg))
    # one item, from its detail
    pb = by(items_in_db(pg), 'pullbox', '01c')
    pg.evaluate(f"openItem({pb['id']!r})"); pg.click('#delItemBtn')
    pg.wait_for_selector('#itemModal.hidden', state='attached')
    pg.wait_for_function(f"!items.some(i => i.id === {pb['id']!r})")
    assert len(items_in_db(pg)) == n0 - 1 and '01c' not in pg.eval_on_selector_all('#cardList .card .t1', 'els => els.map(e => e.textContent.trim().split(/\\s+/)[0])')
    # bulk: the ITS items
    pg.click('#schChips button:has-text("ITS")')
    pg.click('#selectBtn'); pg.click('#bulkBar button:has-text("All")'); pg.click('#bulkDel')
    pg.wait_for_function("!items.some(i => i.schedule === 'ITS')")
    left = items_in_db(pg)
    assert not [i for i in left if i['schedule'] == 'ITS'] and len(left) == n0 - 1 - 6
