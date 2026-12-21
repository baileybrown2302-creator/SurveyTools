"""SLI Schedule Export (sli_export.html + lib/sliexport.js, Office version only): one Excel file per discipline with
fixed tab names and headers for the QT workbook's SLI importer, the OCR check before export, and bid item matching.
Uses the made-up tests/data/sample_schedules_text.pdf (see test_schedules.py)."""
import openpyxl
from test_schedules import TEXT_PDF, import_pdf

P = 'proj_sli'
SEED = """async () => {
  await ftSaveProject({id:'proj_sli', name:'SLI Sample', contractNumber:'3999', created:'2026-12-01'});
  const it = (bidItem, description, unitMeas) => ({ id: 'b' + bidItem, bidItem, description, unitMeas, quantity: 1 });
  await ftSaveBidContract({ id: 'sli_bid', created: Date.now(), contractNo: '3999', projectNo: 'SLI Sample', breakouts: [{ no: '01', description: 'SLI', items: [
    it('6231790', '2-INCH CONDUIT', 'LINFT'), it('6231795', '3-INCH CONDUIT', 'LINFT'), it('6231740', '1-INCH CONDUIT', 'LINFT'),
    it('6231800', '4-INCH MULTIDUCT CONDUIT', 'LINFT'), it('6231960', 'NO. 8 CONDUCTOR', 'LINFT'), it('6231985', 'NO. 10 CONDUCTOR', 'LINFT'),
    it('6232090', '15 CONDUCTOR NO. 14 CABLE', 'LINFT'), it('6230226', 'NO. 3-1/2 PULL BOX', 'EACH'), it('6230232', 'NO. 5 PULL BOX', 'EACH'),
    it('6230236', 'NO. 7 PULL BOX', 'EACH'), it('6230237', 'NO. 7 PULL BOX, MODIFIED', 'EACH'), it('2020925', 'REMOVAL OF PULL BOX', 'EACH')] }] });
}"""


def setup(pg):
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SEED)
    pg.goto(pg.base + f'schedules.html?project={P}')
    pg.wait_for_selector('#mainArea:not(.hidden)')
    import_pdf(pg, TEXT_PDF, '1-2')
    pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal', state='hidden')


def open_export(pg):
    pg.goto(pg.base + f'sli_export.html?project={P}')
    pg.wait_for_selector('#mainArea:not(.hidden)')


def sheets(path):
    wb = openpyxl.load_workbook(open(path, 'rb'))
    return wb, {ws.title: [[c if c is not None else '' for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}


def test_lighting_file_layout_quantities_and_bid_items(new_page):
    pg = new_page(1280, downloads=True); setup(pg); open_export(pg)
    assert 'CONDUIT SCHEDULE' in pg.inner_text('#summary') and 'PULL BOX SCHEDULE' in pg.inner_text('#summary')
    # bid items suggested from the AEB: sizes, conductors, pull box types (plain NO. 7, not MODIFIED), removal
    bids = pg.evaluate("Object.fromEntries(Object.entries(bidMap()).map(([k, v]) => [k, v.bidItem]))")
    assert bids['2" CONDUIT'] == '6231790' and bids['1" CONDUIT'] == '6231740' and bids['3" CONDUIT'] == '6231795'
    assert bids['#8 CONDUCTOR'] == '6231960' and bids['#10 CONDUCTOR'] == '6231985'
    assert bids['NO. 3 1/2 PULL BOX'] == '6230226' and bids['NO. 7 PULL BOX'] == '6230236' and bids['REMOVAL OF PULL BOX'] == '2020925'
    # a typed number is kept for the project
    pg.locator('#bidArea input[data-c="#8 CONDUCTOR"]').fill('6231999'); pg.locator('#bidArea input[data-c="#8 CONDUCTOR"]').dispatch_event('change')
    assert pg.evaluate("bidMap()['#8 CONDUCTOR'].bidItem") == '6231999'

    with pg.expect_download() as d:
        pg.click('#expBtns button[data-d="Lighting"]')
    dl = d.value
    assert dl.suggested_filename.startswith('3999_SLI_Sample_SLI_Lighting_') and dl.suggested_filename.endswith('.xlsx')
    wb, sh = sheets(dl.path())
    assert list(sh) == ['CONDUIT SCHEDULE', 'PULL BOX SCHEDULE', 'SERVICE PEDESTAL SCHEDULE', 'STREET LUMINAIRE SCHEDULE', 'QUANTITIES', 'INFO']
    cols = ['Discipline', 'Number', 'Plan Sheet', 'Alignment', 'Station', 'Offset', 'LT/RT', 'Station - Offset', 'Type', 'Existing', 'Green',
            'Remove Existing', 'From', 'To', 'Length (LF)', 'Dir. Drill', 'Parent', 'Comments', 'Details', 'OCR Check']
    for t in ['CONDUIT SCHEDULE', 'PULL BOX SCHEDULE', 'SERVICE PEDESTAL SCHEDULE', 'STREET LUMINAIRE SCHEDULE']:
        assert sh[t][0] == cols, t
    pb = {r[1]: dict(zip(cols, r)) for r in sh['PULL BOX SCHEDULE'][1:]}
    assert list(pb) == ['01a', '01b', '01c', '01d', '01e']
    assert pb['01a']['Station - Offset'] == '"S1" 11+45, 34 RT' and pb['01a']['Type'] == 'NO. 3 1/2'
    assert pb['01b']['Existing'] == 'X' and pb['01d']['Remove Existing'] == 'X'
    cr = {r[1]: dict(zip(cols, r)) for r in sh['CONDUIT SCHEDULE'][1:]}
    assert (cr['0103']['From'], cr['0103']['To'], cr['0103']['Length (LF)'], cr['0103']['Dir. Drill']) == ('PULL BOX (01a)', 'PULL BOX (01b)', 250, 'X')
    # green rows on the plan (0105 is drawn green) keep green text
    ws = wb['CONDUIT SCHEDULE']
    row = [r for r in ws.iter_rows(min_row=2) if r[1].value == '0105'][0]
    assert cr['0105']['Green'] == 'X' and row[1].font.color is not None and row[1].font.color.rgb.endswith('008000')
    # quantities: count x length for conduit, existing items none, bid items filled
    qc = sh['QUANTITIES'][0]
    assert qc == ['Discipline', 'Schedule', 'Number', 'Component', 'Count', 'Length (LF)', 'Quantity', 'Unit', 'Bid Item', 'Bid Description']
    q = [dict(zip(qc, r)) for r in sh['QUANTITIES'][1:]]
    run3 = {r['Component']: r for r in q if r['Number'] == '0103'}
    assert run3['2" CONDUIT']['Count'] == 2 and run3['2" CONDUIT']['Quantity'] == 500 and run3['2" CONDUIT']['Bid Item'] == 6231790
    assert run3['1" CONDUIT']['Quantity'] == 250 and run3['#8 CONDUCTOR']['Quantity'] == 750 and run3['#8 CONDUCTOR']['Bid Item'] == 6231999
    assert not [r for r in q if r['Number'] in ('0105', '01b')]
    pbq = {(r['Number'], r['Component']): r for r in q if r['Schedule'] == 'PULL BOX SCHEDULE'}
    assert pbq[('01a', 'NO. 3 1/2 PULL BOX')]['Quantity'] == 1 and ('01d', 'REMOVAL OF PULL BOX') in pbq and ('01d', 'NO. 5 PULL BOX') in pbq
    info = dict((r[0], r[1]) for r in sh['INFO'][1:])
    assert info['Format'] == 'FT-SLI 1' and info['Discipline'] == 'Lighting' and info['Project'] == '3999 : SLI Sample'


def test_ocr_check_before_export(new_page):
    pg = new_page(1280, downloads=True); setup(pg)
    # make two items doubtful, the way a scanned plan set would leave them
    pg.evaluate(f"""async () => {{ const it = await ftGetScheduleItems('{P}');
      const pb = it.find(i => i.kind === 'pullbox' && i.itemNo === '01c'); pb.flags = ['OCR not sure: offset (read 36 or 38)']; await ftSaveScheduleItem(pb);
      const c = it.find(i => i.kind === 'conduit' && i.itemNo === '0102' && i.schedule === 'Lighting'); delete c.lengthFt; c.fields['LENGTH (LF)'] = ''; await ftSaveScheduleItem(c); }}""")
    open_export(pg)
    txt = pg.inner_text('#checkArea')
    assert '2 items' in txt and 'OCR not sure: offset' in txt and 'no length' in txt
    pg.click('#reviewBtn'); pg.wait_for_selector('.ftrv')
    # conduit first (sorted), length box marked
    assert pg.locator('.ftrv-f.bad input[data-k="lengthFt"]').count() == 1
    pg.fill('.ftrv-f input[data-k="lengthFt"]', '26'); pg.click('.ftrv [data-a="save"]')
    pg.wait_for_function("document.querySelector('.ftrv-n').textContent.startsWith('2 of') || document.querySelector('.ftrv-err').textContent", timeout=5000)
    assert not pg.inner_text('.ftrv-err'), pg.inner_text('.ftrv-err')
    assert pg.locator('.ftrv-f.bad input[data-k="off"]').count() == 1
    pg.locator('.ftrv-opts button', has_text='38').click(); pg.click('.ftrv [data-a="save"]')
    pg.wait_for_selector('.ftrv', state='detached')
    pg.wait_for_selector('#checkArea .box.ok')
    it = pg.evaluate(f"ftGetScheduleItems('{P}')")
    pb = [i for i in it if i['kind'] == 'pullbox' and i['itemNo'] == '01c'][0]
    c = [i for i in it if i['kind'] == 'conduit' and i['itemNo'] == '0102' and i['schedule'] == 'Lighting'][0]
    assert pb['offAbs'] == 38 and not pb['flags'] and c['lengthFt'] == 26


def test_export_warns_when_items_left_to_check(new_page):
    pg = new_page(1280, downloads=True); setup(pg)
    pg.evaluate(f"""async () => {{ const it = await ftGetScheduleItems('{P}');
      const pb = it.find(i => i.kind === 'pullbox' && i.itemNo === '01a'); pb.flags = ['station read uncertain']; await ftSaveScheduleItem(pb); }}""")
    open_export(pg)
    msgs = []
    pg.on('dialog', lambda dlg: (msgs.append(dlg.message), dlg.accept()))
    with pg.expect_download() as d:
        pg.click('#expBtns button[data-d="Lighting"]')
    assert msgs and '1 item still needs a check' in msgs[0]
    _, sh = sheets(d.value.path())
    hd = sh['PULL BOX SCHEDULE'][0]
    r = dict(zip(hd, [x for x in sh['PULL BOX SCHEDULE'] if x[1] == '01a'][0]))
    assert r['OCR Check'] == 'station read uncertain'


def test_office_only(new_page):
    import os
    from conftest import ROOT
    assert os.path.exists(os.path.join(ROOT, 'desktop', 'app', 'sli_export.html'))
    assert not os.path.exists(os.path.join(ROOT, 'demo', 'app', 'sli_export.html'))
    assert 'sli_export.html' not in open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    assert "'sli_export.html'" in open(os.path.join(ROOT, 'desktop', 'index.html'), encoding='utf-8').read()


def test_plan_set_import_makes_project_and_opens_map(new_page):
    from test_planset import PDF, pick_and_read
    pg = new_page(1280)
    pg.goto(pg.base + 'sli_export.html')
    pg.wait_for_selector('#noProject:not(.hidden)')
    pg.click('#planBtn'); pg.wait_for_url('**/planset.html?then=sli')
    pg.wait_for_function("document.getElementById('projSel').value === '__new'")
    pick_and_read(pg)
    assert pg.is_checked('#useGf')                      # the project has no factor yet: ticked by default
    pg.click('#saveBtn')
    pg.wait_for_selector('#newProjBox')
    vals = pg.evaluate("[npContract.value, npEa.value, npName.value]")
    assert vals[0] == '3999' and vals[2] == 'sample planset'     # contract no. read from the title sheet
    pg.fill('#npContract', '3999'); pg.fill('#npName', 'Plan Set Sample')
    pg.click('#npOk')
    pg.wait_for_url('**/stationing.html?*fit=sched*', timeout=30000)
    pg.wait_for_selector('#schedFitBar', timeout=20000)
    bar = pg.inner_text('#schedFitBar')
    assert ' schedule items on the map' in bar and 'Back to SLI Schedule Export' in bar
    placed, total = [int(x) for x in bar.split(' schedule')[0].split(' of ')]
    assert total >= 12 and placed == total
    projs = pg.evaluate("ftGetAllProjects()")
    assert len(projs) == 1 and projs[0]['contractNumber'] == '3999'
    pid = projs[0]['id']
    ps = pg.evaluate(f"ftGetSetting('ftStationing', null).then(s => s.p['{pid}'])")
    assert ps['cf'] == 0.9997
    pg.click('#schedFitBar a')
    pg.wait_for_selector('#mainArea:not(.hidden)')
    assert pg.input_value('#projSel') == pid
