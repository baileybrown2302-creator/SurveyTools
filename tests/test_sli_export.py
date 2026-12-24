"""SLI Schedule Export (the SLI part of export.html + lib/sliexport.js): one Excel file per discipline with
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
    pg.goto(pg.base + f'export.html?project={P}')
    pg.wait_for_selector('#mainArea:not(.hidden)')
    if not pg.is_visible('#bidArea'): pg.click('#sliFold')          # bid items and checks are folded up


def sheets(path):
    wb = openpyxl.load_workbook(open(path, 'rb'))
    return wb, {ws.title: [[c if c is not None else '' for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}


def std_rows(rows, head):
    """Data rows of a standard schedule tab as dicts: column letters for the standard part, FT ... names for the Field Tools block"""
    from openpyxl.utils import get_column_letter
    hd = rows[head - 1]
    out = []
    for r in rows[head:]:
        d = {get_column_letter(i + 1): v for i, v in enumerate(r)}
        d.update({h: v for h, v in zip(hd, r) if isinstance(h, str) and h.startswith('FT ')})
        out.append(d)
    return out


def test_lighting_file_layout_quantities_and_bid_items(new_page):
    pg = new_page(1280, downloads=True); setup(pg); open_export(pg)
    assert 'COND SCHED WORKSHEET' in pg.inner_text('#summary') and 'PULL BOX SCHEDULE' in pg.inner_text('#summary')
    # bid items suggested from the AEB: sizes, conductors, pull box types (plain NO. 7, not MODIFIED), removal
    bids = pg.evaluate("Object.fromEntries(Object.entries(FTSliPanel.bidMap()).map(([k, v]) => [k, v.bidItem]))")
    assert bids['2" CONDUIT'] == '6231790' and bids['1" CONDUIT'] == '6231740' and bids['3" CONDUIT'] == '6231795'
    assert bids['#8 CONDUCTOR'] == '6231960' and bids['#10 CONDUCTOR'] == '6231985'
    assert bids['NO. 3 1/2 PULL BOX'] == '6230226' and bids['NO. 7 PULL BOX'] == '6230236' and bids['REMOVAL OF PULL BOX'] == '2020925'
    # a typed number is kept for the project
    pg.locator('#bidArea input[data-c="#8 CONDUCTOR"]').fill('6231999'); pg.locator('#bidArea input[data-c="#8 CONDUCTOR"]').dispatch_event('change')
    assert pg.evaluate("FTSliPanel.bidMap()['#8 CONDUCTOR'].bidItem") == '6231999'

    with pg.expect_download() as d:
        pg.click('#expBtns button[data-d="Lighting"]')
    dl = d.value
    assert dl.suggested_filename.startswith('3999_SLI_Sample_SLI_Lighting_') and dl.suggested_filename.endswith('.xlsx')
    wb, sh = sheets(dl.path())
    std = ['COND SCHED WORKSHEET', 'PULL BOX SCHEDULE', 'STREET LUMINAIRE SCHEDULE', 'POLE SCHEDULE', 'SIGNAL POLE SCHED WORKSHEET', 'CABINET SCHEDULE',
           'SERVICE PED SCHEDULE', 'CCTV SCHEDULE', 'DMS SCHEDULE', 'RWIS SCHEDULE', 'LOOP SCHEDULE']
    assert list(sh) == std + ['QUANTITIES', 'INFO', 'SLI STRUCTURE LIST', 'SLI SHEET TOTALS']          # every standard tab, even the empty ones
    # the SLI Standard Schedule's title and header rows, merged cells included
    pbws = wb['PULL BOX SCHEDULE']
    assert pbws['B5'].value == 'PULL BOX SCHEDULE' and pbws['B6'].value == 'NO.' and pbws['D6'].value == 'STATION' and pbws['J6'].value == 'PULL BOX TYPE'
    assert 'B6:C7' in [str(m) for m in pbws.merged_cells.ranges]
    cws = wb['COND SCHED WORKSHEET']
    assert (cws['B6'].value, cws['H6'].value, cws['M7'].value, cws['P8'].value, cws['AJ8'].value) == ('CON. RUN', 'LEN. LINFT', 'PLASTIC', '2"', '#8')
    pb = std_rows(sh['PULL BOX SCHEDULE'], 7)
    assert [r['FT NUMBER'] for r in pb] == ['01a', '01b', '01c', '01d', '01e']
    a = pb[0]
    assert (a['B'], a['C'], a['D'], a['E'], a['F'], a['G'], a['J']) == ('01', 'a', 'S1', '11+45', 34, 'RT', 'NO. 3 1/2')
    assert a['FT STATION - OFFSET'] == '"S1" 11+45, 34 RT' and a['A'] == 1
    assert pb[1]['H'] == 'X' and pb[1]['FT EXISTING'] == 'X' and pb[3]['I'] == 'X' and pb[3]['FT REMOVE EXISTING'] == 'X'
    cr = {r['FT NUMBER']: r for r in std_rows(sh['COND SCHED WORKSHEET'], 8)}
    r3 = cr['0103']
    assert (r3['B'], r3['C'], r3['D'], r3['F'], r3['H'], r3['I']) == ('01', '03', 'PULL BOX (01a)', 'PULL BOX (01b)', 250, 'X')
    assert (r3['FT FROM'], r3['FT TO'], r3['FT LENGTH (LF)']) == ('PULL BOX (01a)', 'PULL BOX (01b)', 250)
    # green rows on the plan (0105 is drawn green) keep green text
    row = [r for r in cws.iter_rows(min_row=9) if r[1].value == '01' and r[2].value == '05'][0]
    assert cr['0105']['FT GREEN'] == 'X' and row[1].font.color is not None and row[1].font.color.rgb.endswith('008000')
    # quantities: count x length for conduit, existing items none, bid items filled
    qc = sh['QUANTITIES'][0]
    assert qc == ['Discipline', 'Schedule', 'Number', 'Component', 'Count', 'Length (LF)', 'Quantity', 'Unit', 'Bid Item', 'Bid Description', 'Breakout', 'Breakout Description', 'Notes']
    q = [dict(zip(qc, r)) for r in sh['QUANTITIES'][1:]]
    run3 = {r['Component']: r for r in q if r['Number'] == '0103'}
    assert run3['2" CONDUIT']['Count'] == 2 and run3['2" CONDUIT']['Quantity'] == 500 and run3['2" CONDUIT']['Bid Item'] == 6231790
    assert run3['1" CONDUIT']['Quantity'] == 250 and run3['#8 CONDUCTOR']['Quantity'] == 750 and run3['#8 CONDUCTOR']['Bid Item'] == 6231999
    assert not [r for r in q if r['Number'] in ('0105', '01b')]
    pbq = {(r['Number'], r['Component']): r for r in q if r['Schedule'] == 'PULL BOX SCHEDULE'}
    assert pbq[('01a', 'NO. 3 1/2 PULL BOX')]['Quantity'] == 1 and ('01d', 'REMOVAL OF PULL BOX') in pbq and ('01d', 'NO. 5 PULL BOX') in pbq
    info = dict((r[0], r[1]) for r in sh['INFO'][1:])
    assert info['Format'] == 'FT-SLI 2' and info['Layout'] == 'SLI Standard Schedule v4.1' and info['Discipline'] == 'Lighting' and info['Project'] == '3999 : SLI Sample'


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
    r = [x for x in std_rows(sh['PULL BOX SCHEDULE'], 7) if x['FT NUMBER'] == '01a'][0]
    assert r['FT OCR CHECK'] == 'station read uncertain'


def test_old_address_opens_the_tracker_page(new_page):
    """The tracker's macro opens desktop/index.html#sli_export.html, so that address has to keep working."""
    pg = new_page(1280); setup(pg)
    pg.goto(pg.base + f'desktop/index.html#sli_export.html?project={P}')
    pg.wait_for_function("location.hash.startsWith('#quantity_tracker.html?project=')")
    pg.frame_locator('#frame').locator('#expPanel').wait_for()
    assert pg.locator('#nav a.on').get_attribute('data-page') == 'quantity_tracker.html'


def test_plan_set_import_makes_project_and_opens_map(new_page):
    from test_planset import PDF, pick_and_read
    pg = new_page(1280)
    pg.goto(pg.base + 'export.html')
    pg.wait_for_selector('#noProject:not(.hidden)')
    pg.click('#planLink'); pg.wait_for_url('**/planset.html')
    pg.wait_for_function("document.getElementById('projSel').value === '__new'")
    pick_and_read(pg)
    assert pg.is_checked('#useGf')                      # the project has no factor yet: ticked by default
    pg.click('#saveBtn')
    pg.wait_for_selector('#newProjBox')
    vals = pg.evaluate("[npContract.value, npEa.value, npName.value]")
    assert vals[0] == '3999' and vals[2] == 'sample planset'     # contract no. read from the title sheet
    pg.fill('#npContract', '3999'); pg.fill('#npName', 'Plan Set Sample')
    pg.click('#npOk')
    # saved: the last screen; opened for the export (?then=sli) it would go back to the Export page
    pg.wait_for_selector('#doneSummary:not(:empty)', timeout=30000)
    pid = pg.evaluate("projId"); n = pg.evaluate("ftGetScheduleItems(projId).then(i => i.length)")
    pg.goto(pg.base + f'export.html?project={pid}&imported=1'); pg.wait_for_selector('#mainArea:not(.hidden)')
    assert f'Plan set imported: {n} schedule' in pg.inner_text('#importedBox')
    pg.click('#importedBox a'); pg.wait_for_selector('#schedFitBar', timeout=20000)
    placed, total = [int(x) for x in pg.inner_text('#schedFitBar').split(' schedule')[0].split(' of ')]
    assert total >= 12 and placed == total
    projs = pg.evaluate("ftGetAllProjects()")
    assert len(projs) == 1 and projs[0]['contractNumber'] == '3999'
    pid = projs[0]['id']
    ps = pg.evaluate(f"ftGetSetting('ftStationing', null).then(s => s.p['{pid}'])")
    assert ps['cf'] == 0.9997


def test_alignment_missing_from_lc_sheets_is_built_from_the_plans():
    """A label used on the schedules but not on the LC sheets ("CA") is tied to a known alignment by the roadway sheets' text"""
    import json, subprocess
    from conftest import ROOT
    js = r"""
      const P = require('./lib/plansheets.js');
      const pages = [{ page: 3, lines: ['"CA" > "LE"', '\u201cCA\u201d 99+45.00 P.O.T. TO "CA" 100+00.00 P.O.T.', '"LE" 100+00.00 P.O.T. TO "LE" 104+18.26 P.O.T.'] },
                     { page: 13, lines: ['BEGIN CONSTRUCTION', '"CA" 99+45.00 P.O.T.'] }];
      const le = { name: 'Le', staStart: 10000, end: 10200, eqs: [], els: [{ t: 'L', s: { x: 1000, y: 5000 }, e: { x: 1000, y: 5200 } }] };
      const f = P.findAlignmentTies('CA', pages, [le]);
      const a = P.alignmentFromTie(le, f.ties[0], 'CA', Math.min(...f.stations, 10023), Math.max(...f.stations, 10054));
      const eq = P.findAlignmentTies('CA', [{ page: 7, lines: ['"CA" 101+00.00 BK. = "X" 10+00.00 AH.'] }], [{ name: 'X' }]);
      console.log(JSON.stringify({ f, a, eq }));"""
    out = json.loads(subprocess.run(['node', '-e', js], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    f, a, eq = out['f'], out['a'], out['eq']
    assert f['pages'] == [3, 13] and f['ties'][0]['at'] == 10000 and f['ties'][0]['otherAt'] == 10000 and f['ties'][0]['other'] == 'Le'
    assert a['name'] == 'CA' and a['staStart'] == 9945 and a['end'] == 10200
    assert a['els'][0] == {'t': 'L', 's': {'x': 1000, 'y': 4945}, 'e': {'x': 1000, 'y': 5000}}     # 55' back on Le's line
    assert 'not' not in a['fromPlans']['note'] and '"CA" ends where "Le" begins' in a['fromPlans']['note'] and 'PDF page 3' in a['fromPlans']['note']
    assert eq['ties'][0]['how'] == 'equation' and eq['ties'][0]['at'] == 10100 and eq['ties'][0]['otherAt'] == 1000


def test_project_name_is_plain_text_above_the_headers(new_page):
    pg = new_page(1280, downloads=True); setup(pg); open_export(pg)
    with pg.expect_download() as d:
        pg.click('#expBtns button[data-d="Lighting"]')
    wb, _ = sheets(d.value.path())
    c = wb['PULL BOX SCHEDULE']['B4']
    assert c.value == '3999 : SLI Sample' and not c.alignment.wrap_text and c.font.b      # runs across the row, not wrapped in column B
    assert wb['PULL BOX SCHEDULE']['B6'].alignment.wrap_text                                # header rows keep their style


def test_possible_bid_items_and_aeb_import_from_the_export(new_page):
    pg = new_page(1280); setup(pg)
    # no AEB linked: the export offers to import one
    pg.evaluate("ftDeleteBidContract ? ftDeleteBidContract('sli_bid') : null")
    open_export(pg)
    assert pg.is_visible('#aebBtn')
    pg.click('#aebBtn'); pg.wait_for_url('**/bidestimate.html?then=sli*')
    pg.wait_for_selector('#sliBar')
    # an AEB read from a PDF (the reader's output), saved: linked to the project, then back to the export
    pg.evaluate("""() => { pendingImport = { contractNo: '9001', projectNo: 'Other', breakouts: [{ no: '01', description: 'SLI', items: [
        { id: 'i1', bidItem: '6231795', unitMeas: 'LINFT', description: '3-INCH CONDUIT', quantity: 1 },
        { id: 'i2', bidItem: '6235010', unitMeas: 'LINFT', description: 'FIBER OPTIC BRANCH CABLE', quantity: 1 },
        { id: 'i3', bidItem: '6236000', unitMeas: 'LINFT', description: 'NO. 8 CONDUCTOR, STRANDED', quantity: 1 }] }] }; return finishImport('new'); }""")
    pg.wait_for_url('**/export.html?*aeb=1*', timeout=10000)
    pg.wait_for_selector('#mainArea:not(.hidden)')
    assert not pg.is_visible('#aebBtn')
    assert pg.evaluate("FTSliPanel.bidMap()['3\" CONDUIT'].bidItem") == '6231795'          # suggested from the new AEB
    # a component with no single match lists the possible AEB items; one click sets it
    cands = pg.locator('#bidArea .cand')
    assert cands.count() >= 1
    first = cands.first
    comp, bid = first.get_attribute('data-c'), first.get_attribute('data-b')
    # the list stays where it was scrolled to after a pick (it used to jump back to the top)
    pg.add_style_tag(content='#bidArea .scroll{max-height:60px}')
    top = pg.evaluate("(() => { const s = document.querySelector('#bidArea .scroll'); s.scrollTop = 40; return s.scrollTop; })()")
    assert top > 0
    first.evaluate('b => b.click()')
    pg.wait_for_function(f"FTSliPanel.bidMap()[{comp!r}] && FTSliPanel.bidMap()[{comp!r}].bidItem === {bid!r}")
    assert pg.evaluate("document.querySelector('#bidArea .scroll').scrollTop") == top


def test_ground_and_power_conductor_columns_with_no_group_label():
    """Two "POWER #8" columns (the GROUND / POWER labels not in the text): ground first, then power, as on the standard"""
    import json, subprocess
    from conftest import ROOT
    js = """global.window = global; require('./lib/schedules.js'); require('./lib/sliexport.js');
      const c = [{ path: 'CON. RUN' }, { path: 'CON. RUN' }, { path: 'POWER #8' }, { path: 'POWER #8' }];
      FTSched.dedupePaths(c);
      const L = FTSli.layout('COND SCHED WORKSHEET'), col = h => FTSli.matchCol(L, h).path.join(' > ');
      const it = { kind: 'conduit', schedule: 'Lighting', itemNo: '0301', lengthFt: 16, fields: { 'CONDUIT 3"': '1', 'POWER GRD #8': '1', 'POWER PWR #8': '2' }, sub: [] };
      console.log(JSON.stringify({ paths: c.map(x => x.path), g: col('POWER GRD #8'), p: col('POWER PWR #8'), q: FTSli.components(it) }));"""
    out = json.loads(subprocess.run(['node', '-e', js], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    assert out['paths'] == ['CON. RUN', 'CON. RUN', 'POWER GRD #8', 'POWER PWR #8']
    assert out['g'] == 'POWER > GROUND > #8' and out['p'] == 'POWER > POWER > #8'
    assert {q['component']: q['qty'] for q in out['q']} == {'3" CONDUIT': 16, '#8 CONDUCTOR': 48}


def test_aeb_names_for_rwis_service_pedestal_removal_and_dms():
    """RWIS -> "Road and Weather ...", removing a service pedestal -> "Remove electrical ...", DMS -> "Dynamic Message Sign" (Bailey)"""
    import json, subprocess
    from conftest import ROOT
    js = """global.window = global; require('./lib/sliexport.js');
      const it = (bidItem, description, unitMeas) => ({ bidItem, description, unitMeas });
      const aeb = [it('6260100', 'ROAD AND WEATHER INFORMATION SYSTEM', 'EACH'), it('2020500', 'REMOVE ELECTRICAL EQUIPMENT', 'LS'),
        it('6260300', 'DYNAMIC MESSAGE SIGN (FULL MATRIX)', 'EACH'), it('6260310', 'DYNAMIC MESSAGE SIGN (PORTABLE)', 'EACH'), it('6230232', 'NO. 5 PULL BOX', 'EACH')];
      const s = c => (FTSli.suggest(c, 'EACH', aeb) || {}).bidItem || null, k = c => FTSli.candidates(c, 'EACH', aeb, 4).map(x => x.bidItem);
      console.log(JSON.stringify({ rwis: s('RWIS STATION'), ped: s('REMOVAL OF SERVICE PEDESTAL'), dms: s('DMS'), dmsK: k('DMS FULL MATRIX'), pedK: k('REMOVAL OF SERVICE PEDESTAL'), pb: s('NO. 5 PULL BOX') }));"""
    out = json.loads(subprocess.run(['node', '-e', js], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    assert out['rwis'] == '6260100' and out['ped'] == '2020500' and out['pb'] == '6230232'
    assert out['dms'] is None and out['dmsK'][:2] == ['6260300', '6260310']   # two DMS items: offered, not guessed
    assert out['pedK'][0] == '2020500'


def test_directional_drilling_is_asked_and_left_out_when_not_a_bid_item(new_page):
    pg = new_page(1280, downloads=True); setup(pg)    # the sample plan has directionally drilled runs
    open_export(pg)
    assert 'directionally drilled' in pg.inner_text('#ddBox')
    has = "FTSliPanel.lines().some(l => l.component === 'DIRECTIONAL DRILL')"
    assert pg.evaluate(has)
    pg.click('#ddNo'); pg.wait_for_selector('#ddBox:has-text("left out of QUANTITIES")')
    assert not pg.evaluate(has)
    with pg.expect_download() as dl: pg.click('#expBtns button[data-d="Lighting"]')
    _, sh = sheets(dl.value.path())
    assert sh['QUANTITIES'] and not any('DIRECTIONAL DRILL' in r for r in sh['QUANTITIES'])
    open_export(pg)
    pg.locator('#ddBox button', has_text='It is a bid item').click(); pg.wait_for_selector('#ddBox', state='detached')
    assert pg.evaluate(has)


def test_new_project_from_the_export_page(new_page):
    pg = new_page(1280)
    pg.goto(pg.base + 'export.html'); pg.wait_for_selector('#noProject:not(.hidden)')   # no projects yet
    pg.locator('#noProject button', has_text='Make a project').click()
    pg.fill('#npContract', '4001'); pg.fill('#npName', 'First'); pg.click('#npOk')
    pg.wait_for_selector('#npOv', state='detached'); pg.wait_for_selector('#noProject.hidden', state='attached')
    assert pg.input_value('#projSel').startswith('proj_') and '4001' in pg.inner_text('#projSel')
    # another one, next to the existing project
    pg.click('#newProjBtn'); pg.fill('#npContract', '4002'); pg.fill('#npName', 'Second'); pg.click('#npOk')
    pg.wait_for_selector('#npOv', state='detached')
    pg.wait_for_function("document.querySelectorAll('#projSel option').length === 2")
    assert '4002' in pg.evaluate("document.querySelector('#projSel').selectedOptions[0].textContent")
    ps = pg.evaluate("ftGetAllProjects()")
    assert sorted(p['contractNumber'] for p in ps) == ['4001', '4002']


def test_bid_items_by_the_names_on_the_schedules(new_page):
    pg = new_page(1280); pg.goto(pg.base + 'export.html')
    got = pg.evaluate("""() => { const d = (bidItem, description, unitMeas = 'EACH') => ({ bidItem, description, unitMeas });
      const aeb = [d('1', 'LUMINAIRE, TYPE A'), d('2', 'LUMINAIRE, TYPE B'), d('3', 'STEEL POLE, TYPE 7 (WITH SAFETY BASE)'), d('4', 'STEEL POLE, TYPE 35A'), d('5', '15 CONDUCTOR NO. 14 CABLE', 'LINFT'),
        d('6', '25 CONDUCTOR NO. 14 CABLE', 'LINFT'), d('7', 'LEAD-IN CABLE FOR LOOP DETECTORS', 'LINFT'), d('8', 'ETHERNET CABLE', 'LINFT'), d('9', 'NO. 14 CONDUCTOR', 'LINFT'), d('10', 'LOOP DETECTOR')];
      return [['LUMINAIRE LUMINAIRE (TYPE B) (SL)', 'EACH'], ['LUMINAIRE LUMINAIRE (TYPE C)', 'EACH'], ['LIGHT POLE 7', 'EACH'], ['SIGNALS CONDUCTOR 25#14', 'LINFT'], ['SIGNALS LOOPS LEAD-IN', 'LINFT'],
        ['SIGNALS CCTV (FIXED) ETHERNET', 'LINFT']].map(([c, u]) => (FTSli.suggest(c, u, aeb) || {}).bidItem || ''); }""")
    assert got == ['2', '', '3', '6', '7', '8']
    # one line of the loop schedule can stand for several loops
    assert pg.evaluate("FTSli.components({ kind: 'loop', fields: { '# OF LOOPS': '4' } }).map(c => c.qty)") == [4]
