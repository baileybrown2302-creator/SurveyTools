"""AEB Breakouts (beta/breakouts.html + lib/breakouts.js): each structure list / schedule line gets the AEB breakout that has
its bid item and covers its station; ranges can be corrected, picks changed by hand or split; Excel export with the breakout
on every row; the SLI export carries the breakout too. All data made up."""
import openpyxl
from conftest import open_beta_with_sample

P = 'bk_test'
SEED = """async P => {
  await ftSaveProject({ id: P, name: 'Breakout Sample', contractNumber: '3998', created: '2026-12-01' });
  const it = (bidItem, description, unitMeas, quantity) => ({ id: 'b' + bidItem + Math.random(), bidItem, description, unitMeas, quantity, unitPrice: { '2030140': 25.5, '6270110': 80, '6231790': 18.25, '6230226': 950, '5020710': 1200 }[bidItem] });
  await ftSaveBidContract({ id: 'c1', contractNo: '3998', breakouts: [
    { no: '01', description: 'EAST ROADWAY', fromStation: '"S1" 10+00.00', toStation: '"S1" 20+00.00', items: [it('2030140', 'ROADWAY EXCAVATION', 'CUYD', 500), it('6270110', 'PERMANENT SIGNS', 'SQFT', 10), it('6231790', '2-INCH CONDUIT', 'LINFT', 300), it('6230226', 'NO. 3-1/2 PULL BOX', 'EACH', 2)] },
    { no: '02', description: 'WEST ROADWAY', fromStation: 'S1 20+00', toStation: 'S1 30+00', items: [it('2030140', 'ROADWAY EXCAVATION', 'CUYD', 700), it('6231790', '2-INCH CONDUIT', 'LINFT', 100), it('6230226', 'NO. 3-1/2 PULL BOX', 'EACH', 1)] },
    { no: '03', description: 'STRUCTURE G-9001', fromStation: 'MP CC 1.200', toStation: 'MP CC 1.300', items: [it('5020710', 'CONCRETE', 'CUYD', 40)] },
    { no: '04', description: 'STRUCTURE G-9002', fromStation: '', toStation: '', items: [it('5020710', 'CONCRETE', 'CUYD', 60)] } ] });
  const row = (n, sheet, note, sta, q, x) => ({ id: 'roadway_' + n, sheet, county: '', group: '', note, desc: 'NOTE ' + note, sta, q, ...x });
  await ftSaveStructureLists({ projectId: P, lists: [{ kind: 'roadway', label: 'Roadway Structure List', title: 'STRUCTURE LIST',
    items: [{ key: '2030140', no: '203 0140', desc: 'ROADWAY EXCAVATION', unit: 'CUYD' }, { key: '6270110', no: '627 0110', desc: 'PERMANENT SIGNS', unit: 'SQFT' }, { key: '9999999', no: '999 9999', desc: 'NOT IN AEB', unit: 'EACH' }],
    rows: [row(1, '3', '1', "'S1' 11+00 TO 'S1' 15+00 RT", { '2030140': 100, '6270110': 4 }), row(2, '3', '2', "'S1' 18+00 TO 'S1' 26+00 LT", { '2030140': 800 }),
      row(3, '4', '1', "'S1' 24+00 LT", { '2030140': 50, '6270110': 6 }), row(4, '4', '2', "'S1' 45+00", { '2030140': 5 }), row(5, '4', '3', '', { '9999999': 1 })] },
    { kind: 'bridge', label: 'Bridge Structure List', items: [{ key: '5020710', no: '502 0710', desc: 'CONCRETE', unit: 'CUYD' }],
      rows: [{ id: 'bridge_1', struct: 'G-9002', sheet: 'B1', county: '', group: '', note: 'G-9002', desc: 'SAMPLE BRIDGE', sta: '', q: { '5020710': 60 } }] }] });
  const s = (kind, itemNo, x) => ({ id: [P, 'Lighting', kind, itemNo].join('|'), projectId: P, schedule: 'Lighting', kind, itemNo, align: null, sta: null, flags: [], fields: {}, sub: [], source: { sheet: 'LT01' }, ...x });
  for (const i of [s('pullbox', '01a', { align: 'S1', sta: 1200, offAbs: 30, side: 'RT', type: 'NO. 3 1/2' }), s('pullbox', '01b', { align: 'S1', sta: 1900, type: 'NO. 3 1/2' }), s('pullbox', '01c', { align: 'S1', sta: 2500, type: 'NO. 3 1/2' }),
    s('pullbox', '01d', { align: 'S1', sta: 1500, type: 'NO. 3 1/2', existing: true }),
    s('conduit', '0101', { from: 'PULL BOX (01a)', to: 'PULL BOX (01b)', lengthFt: 100, sub: [{ 'CONDUIT 2"': '2' }] }),
    s('conduit', '0102', { from: 'PULL BOX (01b)', to: 'PULL BOX (01c)', lengthFt: 60, sub: [{ 'CONDUIT 2"': '1' }] })]) await ftSaveScheduleItem(i);
}"""


def open_page(pg, extra='', ask=False):
    pg.goto(pg.base + f'beta/breakouts.html?project={P}{extra}')
    pg.wait_for_selector('#main:not(.hidden)')
    if not ask and pg.locator('.cty-ask').count():       # the county line question: test_county_lines.py
        pg.click('.cty-ask [data-later]')


def setup(pg):
    open_beta_with_sample(pg)
    pg.evaluate(SEED, P)
    open_page(pg)


def unfold(pg):                                             # already open when a county is to be checked
    if 'shut' in pg.get_attribute('#bkPanel', 'class'):
        pg.click('#bkFold')


def got(pg):
    """{ 'Sheet 3 · Note 1 / 2030140': ('01', 'auto') }"""
    r = pg.evaluate("ctx.lines.map(l => { const r = ctx.res.get(l.id); return [l.name + ' / ' + (l.bid || l.component), r.parts.map(p => p.b.no).join('+'), r.how, r.check, r.p.why]; })")
    return {k: v for k, *v in r}


def test_station_text(new_page):
    pg = new_page(); setup(pg)
    p = lambda f, t: pg.evaluate("([f, t]) => { const r = FTBreak.aebRange({ fromStation: f, toStation: t }); return r.why || FTBreak.rangeText(r.r); }", [f, t])
    assert p('10+00.00', '24+63.30') == '10+00 to 24+63.30'
    assert p('"Le" 512+00', '"Le" 499+50.5') == '"LE" 499+50.50 to 512+00'
    assert p('STA. 10+00', 'STA. 12+00') == '10+00 to 12+00'
    assert p('LE 10+00 TO LE 12+00', '') == '"LE" 10+00 to 12+00'
    assert p('MP CC 1.234', 'MP CC 2.345') == 'milepost'
    assert p('', '') == 'none' and p('VARIOUS', '') == 'none' and p('0+00', '0+00') == 'none'
    assert p('10+00', 'END OF PROJECT 5') == 'unread'
    assert pg.evaluate("FTBreak.parseStation('1240', true)") == {'a': '', 'sta': 1240}


def test_automatic(new_page):
    pg = new_page(); setup(pg)
    g = got(pg)
    assert g['Sheet 3 · Note 1 / 2030140'][:3] == ['01', 'auto', '']
    assert g['Sheet 4 · Note 1 / 2030140'][:2] == ['02', 'auto']
    # only one breakout has the item: it goes there, marked when the station disagrees
    assert g['Sheet 4 · Note 1 / 6270110'][:2] == ['01', 'auto'] and 'outside' in g['Sheet 4 · Note 1 / 6270110'][2]
    # crossing two ranges, outside all of them, or not in the AEB: left for the user, with the reason
    assert g['Sheet 3 · Note 2 / 2030140'][0] == '' and 'Crosses 01 and 02' in g['Sheet 3 · Note 2 / 2030140'][3]
    assert g['Sheet 4 · Note 2 / 2030140'][0] == '' and 'Outside' in g['Sheet 4 · Note 2 / 2030140'][3]
    assert 'not in the AEB' in g['Sheet 4 · Note 3 / 9999999'][3]
    assert g['G-9002 / 5020710'][:2] == ['04', 'auto']            # a bridge goes by the structure number
    # schedules: bid item from the component, conduit runs located by the boxes at their ends, existing items left out
    assert g['Pull box 01a / 6230226'][0] == '01' and g['Pull box 01c / 6230226'][0] == '02' and 'Pull box 01d / 6230226' not in g
    assert g['Conduit run 0101 / 6231790'][0] == '01' and 'Crosses' in g['Conduit run 0102 / 6231790'][3]


def test_hand_picks_split_and_ranges(new_page):
    pg = new_page(); setup(pg)
    pg.click('[data-g="b:2030140"]')
    ln = lambda txt: pg.locator('.ln', has_text=txt).first
    ln('Sheet 3 · Note 1').locator('select').select_option(label='02 WEST ROADWAY')
    pg.wait_for_function("ctx.rec.set && Object.keys(ctx.rec.set).length === 1")
    # split: started from the stations (200 of 800 ft in 01), must add up
    ln('Sheet 3 · Note 2').locator('select').select_option('!dosplit')
    assert pg.eval_on_selector_all('#sps [data-q]', 'e => e.map(x => +x.value)') == [200, 600]
    pg.locator('#sps [data-q]').first.fill('150'); pg.click('#spSave')
    assert pg.is_visible('#sheet')
    pg.locator('#sps [data-q]').nth(1).fill('650'); pg.click('#spSave')
    pg.wait_for_selector('#modal', state='hidden')
    # breakout 02 really runs to 46+00: the line outside both ranges moves there, the hand pick stays
    pg.click('#bkFold'); pg.locator('.bk', has_text='WEST ROADWAY').click()
    pg.locator('#rgs [data-t]').fill('4600'); pg.click('#rgSave')
    pg.wait_for_selector('#modal', state='hidden')
    g = got(pg)
    assert g['Sheet 4 · Note 2 / 2030140'][:2] == ['02', 'auto'] and g['Sheet 3 · Note 1 / 2030140'][:2] == ['02', 'hand'] and g['Sheet 3 · Note 2 / 2030140'][:2] == ['01+02', 'hand']
    assert pg.evaluate("ftGetBidContract('c1').then(c => c.breakouts[1].toStation)") == 'S1 30+00'   # the AEB is left alone
    # everything is still there after a reload, and travels in a backup
    open_page(pg)
    assert got(pg) == g
    pkg = pg.evaluate("ftBackupEverything()")
    pd = next(x for x in pkg['projects'] if x['project']['id'] == P)
    assert pd['breakouts']['ranges'] == {'c1|02': [{'a': 'S1', 'f': 2000, 't': 4600}]}
    pg.evaluate(f"ftSetSetting('ftBreakouts:{P}', null)")
    pg.evaluate("p => ftImportSelected(p, null)", pkg)
    open_page(pg)
    assert got(pg) == g
    # the AEB imported again as a new contract, and the plan set read again with rows in another order: picks hold
    pg.evaluate("""async P => { const c = await ftGetBidContract('c1'); await ftDeleteBidContract('c1'); await ftSaveBidContract({ ...c, id: 'c2' });
      const s = await ftGetStructureLists(P); s.lists[0].rows.reverse().forEach((r, i) => { r.id = 'roadway_' + (i + 1); }); await ftSaveStructureLists(s); }""", P)
    open_page(pg)
    assert got(pg) == g


def test_suggest_and_manual_modes_assign_nothing_alone(new_page):
    pg = new_page(1280); setup(pg)
    pg.click('[data-m="suggest"]')
    assert all(v[0] == '' for v in got(pg).values())
    pg.click('[data-g="b:2030140"]')
    row = pg.locator('.ln', has_text='Sheet 4 · Note 1').first
    assert [b.inner_text() for b in row.locator('.sugg').all()] == ['02 WEST ROADWAY', '01 EAST ROADWAY']     # best match first
    row.locator('.sugg').first.click()
    assert got(pg)['Sheet 4 · Note 1 / 2030140'][:2] == ['02', 'hand']
    pg.click('[data-m="manual"]')
    assert pg.locator('.ln .sugg').count() == 0
    # several at once
    pg.click('[data-all="b:2030140"]'); pg.select_option('#bulkSel', label='01 EAST ROADWAY')
    assert {k: v[0] for k, v in got(pg).items() if '2030140' in k} == {f'Sheet {a} · Note {b} / 2030140': '01' for a, b in ((3, 1), (3, 2), (4, 1), (4, 2))}


def test_component_without_bid_item(new_page):
    pg = new_page(); setup(pg)
    pg.evaluate(f"ftSetSetting('ftSliExport', {{ maps: {{ {P}: {{ 'NO. 3 1/2 PULL BOX': '' }} }} }})")
    open_page(pg, '&src=sched')
    assert 'No bid item' in got(pg)['Pull box 01a / NO. 3 1/2 PULL BOX'][3]
    pg.click('[data-g="c:NO. 3 1/2 PULL BOX|EACH"]'); pg.click('[data-bidpick="6230226"]')
    pg.wait_for_function("ctx.lines.some(l => l.bid === '6230226')")
    assert got(pg)['Pull box 01a / 6230226'][0] == '01'


def test_bid_items_panel(new_page):
    """Components without a bid item are set on this page, without the Office version's SLI export."""
    pg = new_page(); setup(pg)
    pg.evaluate(f"ftSetSetting('ftSliExport', {{ maps: {{ {P}: {{ 'NO. 3 1/2 PULL BOX': '' }} }} }})")
    pg.evaluate("async () => { const i = (await ftGetScheduleItems('bk_test')).find(i => i.itemNo === '0102'); i.dirDrill = true; await ftSaveScheduleItem(i); }")
    open_page(pg)
    assert '2 without a bid item' in pg.inner_text('#biSum') and pg.is_visible('#bi')      # open by itself while some are missing
    pg.click('#bi [data-dd="0"]'); pg.wait_for_function("!ctx.lines.some(l => l.component === 'DIRECTIONAL DRILL')")
    pg.click('#bi [data-bidpick="6230226"]'); pg.wait_for_function("ctx.lines.filter(l => l.bid === '6230226').length === 3")
    assert got(pg)['Pull box 01a / 6230226'][0] == '01' and pg.inner_text('#biSum') == 'All set'
    # one that was matched by name can be changed, and it is saved
    pg.click('#bi [data-biall]'); pg.fill('#bi [data-bid=\'2" CONDUIT\']', '6230226'); pg.press('#bi [data-bid=\'2" CONDUIT\']', 'Tab')
    pg.wait_for_function("ctx.lines.filter(l => l.bid === '6230226').length === 5")
    open_page(pg)
    assert pg.evaluate("ctx.lines.filter(l => l.bid === '6230226').length") == 5 and pg.evaluate("$('biPanel').classList.contains('shut')")


def test_sli_export_opens_in_beta(new_page):
    """The SLI export is on the Export page, and shares its bid items with the Breakouts tab. Its old address still works."""
    pg = new_page(1280); setup(pg)
    pg.goto(pg.base + f'beta/sli_export.html?project={P}'); pg.wait_for_url('**/export.html?project=' + P)
    open_page(pg); pg.click('#biFold') if not pg.is_visible('#sliLink') else None
    pg.click('#sliLink'); pg.wait_for_selector('#sliPanel:not(.hidden)'); pg.click('#sliFold'); pg.wait_for_selector('#bidArea [data-c=\'2" CONDUIT\']')
    pg.fill('#bidArea [data-c=\'2" CONDUIT\']', '6230226'); pg.press('#bidArea [data-c=\'2" CONDUIT\']', 'Tab')
    pg.wait_for_function("ftGetSetting('ftSliExport').then(c => c && c.maps.bk_test['2\" CONDUIT'] === '6230226')")
    open_page(pg)
    assert pg.evaluate("ctx.lines.filter(l => l.bid === '6230226').length") == 5


def rows(ws):
    r = [[c if c is not None else '' for c in x] for x in ws.iter_rows(values_only=True)]
    return [dict(zip(r[0], x)) for x in r[1:]]


def test_excel_export(new_page):
    pg = new_page(1280, downloads=True); setup(pg)
    pg.evaluate("""async () => { const l = ctx.lines.find(l => l.name === 'Sheet 3 \\u00b7 Note 2'); FTBreak.assign(ctx, [l.id], [{ b: 'c1|01', q: 200 }, { b: 'c1|02', q: 600 }]); render(); await save(); }""")
    msgs = []; pg.on('dialog', lambda d: (msgs.append(d.message), d.accept()))
    pg.click('#expBtn'); pg.wait_for_selector('#bkExp:enabled')
    with pg.expect_download() as d:
        pg.click('#bkExp')
    assert 'without a breakout' in msgs[0] and 'breakouts' in d.value.suggested_filename
    wb = openpyxl.load_workbook(open(d.value.path(), 'rb'))
    assert wb.sheetnames == ['INFO', 'BREAKOUTS', 'STRUCTURE LISTS', 'SCHEDULES', 'TOTALS', 'SHEET TOTALS']
    cols = pg.evaluate('FTBreak.COLS')
    for tab, k in (('BREAKOUTS', 'breakouts'), ('STRUCTURE LISTS', 'struct'), ('SCHEDULES', 'sched'), ('TOTALS', 'totals'), ('SHEET TOTALS', 'sheetTotals')):
        assert [c.value for c in wb[tab][1]] == cols[k]
    info = {r['Field']: r['Value'] for r in rows(wb['INFO'])}
    assert info['Format'] == 'FT-BREAKOUTS 1' and info['Contract No.'] == '3998'
    st = rows(wb['STRUCTURE LISTS'])
    a = next(r for r in st if r['Plan Sheet'] == '3' and r['Note'] == '1' and r['Bid Item'] == 2030140)
    assert (a['Breakout'], a['Quantity'], a['Unit'], a['Assigned By'], a['Alignment'], a['From (ft)'], a['To (ft)']) == ('01', 100, 'CUYD', 'Auto', 'S1', 1100, 1500)
    sp = [r for r in st if r['Plan Sheet'] == '3' and r['Note'] == '2']
    assert [(r['Breakout'], r['Quantity'], r['Split'], r['Assigned By']) for r in sp] == [('01', 200, '1 of 2', 'Hand'), ('02', 600, '2 of 2', 'Hand')] and sp[0]['Line ID'] == sp[1]['Line ID']
    un = next(r for r in st if r['Bid Item'] == 9999999)
    assert un['Breakout'] == '' and un['Assigned By'] == '' and 'not in the AEB' in un['Check']
    sc = rows(wb['SCHEDULES'])
    c = next(r for r in sc if r['Number'] == '0101')
    assert (c['Breakout'], c['Bid Item'], c['Schedule'], c['Component'], c['Count'], c['Length (LF)'], c['Quantity'], c['From']) == ('01', 6231790, 'COND SCHED WORKSHEET', '2" CONDUIT', 2, 100, 200, 'PULL BOX (01a)')
    t = {(r['Breakout'], r['Bid Item']): (r['AEB Quantity'], r['Structure List Quantity'], r['Schedule Quantity']) for r in rows(wb['TOTALS'])}
    assert t[('01', 2030140)] == (500, 300, '') and t[('02', 2030140)] == (700, 650, '') and t[('01', 6230226)] == (2, '', 2)
    assert {(r['Breakout'], r['Bid Item']): r['Unit Price'] for r in rows(wb['TOTALS'])}[('02', 2030140)] == 25.5
    bk = {r['Breakout']: r for r in rows(wb['BREAKOUTS'])}
    assert bk['01']['From (ft)'] == 1000 and bk['03']['From Station'] == '' and bk['03']['AEB From Station'] == 'MP CC 1.200'


def test_sli_export_carries_the_breakout(new_page):
    pg = new_page(1280, downloads=True)
    pg.goto(pg.base + 'project_manager.html'); pg.evaluate(SEED, P)
    # conduit 0102 crosses 20+00: split by hand
    pg.evaluate("""async P => ftSaveBreakouts({ projectId: P, mode: 'auto', ranges: {}, set: { ['I|' + P + '|Lighting|conduit|0102|2" CONDUIT|LINFT']: [{ b: 'c1|01', q: 10 }, { b: 'c1|02', q: 50 }] } })""", P)
    pg.goto(pg.base + f'sli_export.html?project={P}'); pg.wait_for_selector('#mainArea:not(.hidden)')
    pg.on('dialog', lambda d: d.accept())
    with pg.expect_download() as d:
        pg.click('#expBtns [data-d="Lighting"]')
    wb = openpyxl.load_workbook(open(d.value.path(), 'rb'))
    q = rows(wb['QUANTITIES'])
    assert [(r['Number'], r['Quantity'], r['Breakout'], r['Breakout Description']) for r in q] == [
        ('0101', 200, '01', 'EAST ROADWAY'), ('0102', 10, '01', 'EAST ROADWAY'), ('0102', 50, '02', 'WEST ROADWAY'),
        ('01a', 1, '01', 'EAST ROADWAY'), ('01b', 1, '01', 'EAST ROADWAY'), ('01c', 1, '02', 'WEST ROADWAY')]
    ws = [[c for c in r] for r in wb['COND SCHED WORKSHEET'].iter_rows(values_only=True)]
    h = next(r for r in ws if 'FT NUMBER' in r); n, b = h.index('FT NUMBER'), h.index('FT BREAKOUT')
    assert {r[n]: r[b] for r in ws[ws.index(h) + 1:]} == {'0101': '01', '0102': '01, 02'}


COUNTY = """async P => {
  await ftSaveProject({ id: P, name: 'Two counties', contractNumber: '3997', created: '2026-12-01' });
  const it = (bidItem, quantity) => ({ id: 'b' + bidItem + Math.random(), bidItem, description: 'ITEM ' + bidItem, unitMeas: 'EACH', quantity });
  const b = (no, description, county, items) => ({ no, description, constructionType: '', fromStation: '100+00.00', toStation: '900+00.00', ...(county ? { county } : {}), items });
  await ftSaveBidContract({ id: 'k1', contractNo: '3997', breakouts: [
    b('01', 'HYDRAULICS SR-999 LYON', '', [it('2020285', 3)]), b('02', 'HYDRAULICS SR-999 MINERAL', '', [it('2020285', 2)]),
    b('03', 'ROADWAY', 'Lyon County', [it('2020285', 1), it('2030140', 5), it('6231820', 9)]), b('04', 'SLI', 'Mineral County', [it('6231820', 9)]), b('05', 'SLI', 'Lyon County', [it('6231820', 9)]),
    { ...b('06', 'TRAINING', 'Lyon County, Mineral County', [it('6280120', 1)]), fromStation: '10+00.00' }] });
  const row = (n, note, sta, county, q) => ({ id: 'r' + n, sheet: '3', county, group: '', note, desc: '', sta, q });
  const L = (kind, label, key, rows) => ({ kind, label, items: [{ key, no: key, desc: '', unit: 'EACH' }], rows });
  await ftSaveStructureLists({ projectId: P, lists: [
    L('drainage', 'Drainage Structure List', '2020285', [row(1, 'D1', '"LE" 120+00', 'LYON', { '2020285': 1 }), row(2, 'D2', '"X" 200+00', 'LYON', { '2020285': 2 }), row(3, 'D3', '"X" 400+00', 'MINERAL', { '2020285': 2 })]),
    L('lighting', 'Lighting & ITS Structure List', '6231820', [row(4, 'L1', '"X" 500+00', '', { '6231820': 1 }), row(5, 'L2', '"X" 300+00', '', { '6231820': 1 }), row(6, 'L3', '"X" 180+00 TO "X" 190+00', '', { '6231820': 1 }), row(7, 'L4', '"CA" 99+50', '', { '6231820': 1 })])] });
}"""


def test_whole_project_stations_go_by_county_and_type_of_work(new_page):
    pg = new_page(); open_beta_with_sample(pg); pg.evaluate(COUNTY, P); open_page(pg)
    assert pg.evaluate("ctx.breakouts.map(b => b.wide)") == [True] * 6
    n = lambda k, bid: got(pg)[f'Sheet 3 · Note {k} / {bid}']
    assert [n(k, '2020285')[:3] for k in ('D1', 'D2', 'D3')] == [['01', 'auto', ''], ['01', 'auto', ''], ['02', 'auto', '']]   # 03 has it too, but isn't the hydraulics breakout
    assert n('L1', '6231820')[0] == '04' and n('L3', '6231820')[0] == '05'
    assert 'which county' in n('L2', '6231820')[3] and 'which county' in n('L4', '6231820')[3]
    # the stretch between the last Lyon note and the first Mineral one is asked for, and so is the alignment with no county
    unfold(pg); txt = pg.inner_text('#cos')
    assert '"X" 200+00 and 400+00' in txt and 'Alignment "CA" (1 line)' in txt
    pg.click('[data-co="LYON"]')
    assert [[i.input_value() for i in r.locator('input').all()] for r in pg.locator('#rgs .rg').all()] == [['LE', '', ''], ['X', '', '200+00']]
    pg.locator('#rgs .rg').nth(1).locator('[data-t]').fill('349+46.85'); pg.click('#rgAdd'); pg.locator('#rgs [data-a]').last.fill('ca'); pg.click('#rgSave')
    pg.wait_for_selector('#modal', state='hidden')
    assert n('L2', '6231820')[0] == '05' and n('L4', '6231820')[0] == '05'
    # groups open, and their lines show the county
    for g in pg.locator('.gh').all():
        g.click()
    assert '\u00b7 Lyon' in pg.inner_text('#list') and '\u00b7 Mineral' in pg.inner_text('#list')
    # a breakout's county can be corrected
    pg.locator('.bk', has_text='HYDRAULICS SR-999 LYON').click(); pg.select_option('#rgCo', 'MINERAL'); pg.click('#rgSave')
    pg.wait_for_selector('#modal', state='hidden')
    assert n('D1', '2020285')[0] == '03'
    open_page(pg)
    assert n('D1', '2020285')[0] == '03' and n('L4', '6231820')[0] == '05'


def test_export_with_counties_and_open_ranges(new_page):
    pg = new_page(1280, downloads=True); open_beta_with_sample(pg); pg.evaluate(COUNTY, P); open_page(pg)
    unfold(pg); pg.locator('.bk', has_text='TRAINING').click()
    pg.locator('#rgs [data-a]').fill('X'); pg.locator('#rgs [data-f]').fill('500+00'); pg.locator('#rgs [data-t]').fill(''); pg.click('#rgSave')
    pg.wait_for_selector('#modal', state='hidden')
    pg.on('dialog', lambda d: d.accept())
    pg.click('#expBtn'); pg.wait_for_selector('#bkExp:enabled')
    with pg.expect_download() as d:
        pg.click('#bkExp')
    wb = openpyxl.load_workbook(open(d.value.path(), 'rb')); bk = {r['Breakout']: r for r in rows(wb['BREAKOUTS'])}
    # whole-project stations weren't used, so only the AEB's own text is there; an open end is blank
    assert [bk['01'][k] for k in ('AEB From Station', 'From Station', 'From (ft)', 'To (ft)', 'County')] == ['100+00.00', '', '', '', 'LYON']
    assert [bk['06'][k] for k in ('Alignment', 'From (ft)', 'To Station', 'To (ft)', 'Stations Edited', 'County')] == ['X', 50000, '', '', 'X', 'LYON, MINERAL']
    assert {r['Note']: r['County'] for r in rows(wb['STRUCTURE LISTS'])} == {'D1': 'LYON', 'D2': 'LYON', 'D3': 'MINERAL', 'L1': 'MINERAL', 'L2': '', 'L3': 'LYON', 'L4': ''}


LUMP = """async P => {
  const c = await ftGetBidContract('k1'), it = (no, bidItem, unitMeas, quantity) => c.breakouts.find(b => b.no === no).items.push({ id: 'x' + no + bidItem, bidItem, description: 'ITEM ' + bidItem, unitMeas, quantity });
  c.breakouts.push({ ...c.breakouts[2], no: '07', county: 'Mineral County', items: [] });
  for (const no of ['03', '04', '07']) it(no, '2010100', 'LS', 1);
  it('07', '6231820', 'LINFT', 5); it('03', '6230226', 'EACH', 1); it('04', '6230226', 'EACH', 1); it('05', '6230226', 'EACH', 1);
  await ftSaveBidContract(c);
  const sl = await ftGetStructureLists(P), row = (n, note, sta, county) => ({ id: 'z' + n, sheet: '4', county, group: '', note, desc: '', sta, q: { '2010100': n === 3 ? 'LS' : 1 } });
  sl.lists.push({ kind: 'roadway', label: 'Roadway Structure List', items: [{ key: '2010100', no: '201 0100', desc: 'CLEARING', unit: 'LS' }], rows: [row(1, '2', '"CA" 99+57.58 TO "X" 900+00', ''), row(2, '3', '"X" 100+00', 'LYON'), row(3, '4', '"X" 150+00', 'LYON'), row(4, '5', '"X" 190+00 TO "X" 410+00', '')] });
  await ftSaveStructureLists(sl);
  const s = (itemNo, align, sta) => ({ id: [P, 'ITS', 'pullbox', itemNo].join('|'), projectId: P, schedule: 'ITS', kind: 'pullbox', itemNo, align, sta, flags: [], fields: {}, sub: [], source: { sheet: 'ITS1' }, type: 'NO. 3 1/2' });
  for (const i of [s('1a', 'X', 15000), s('1b', 'X', 45000), s('1c', 'CA', 9950)]) await ftSaveScheduleItem(i);
  const conf = { maps: { [P]: { 'NO. 3 1/2 PULL BOX': '6230226' } } }; await ftSetSetting('ftSliExport', conf);
}"""


def test_lump_sum_is_one_in_every_breakout_and_schedules_go_to_sli(new_page):
    pg = new_page(1280, downloads=True); open_beta_with_sample(pg); pg.evaluate(COUNTY, P); pg.evaluate(LUMP, P); open_page(pg)
    n = lambda k: got(pg)[k]
    # from one county to the other: 1 in each county's roadway breakout (04 is SLI). One end's county isn't known, so it asks for a look
    assert n('Sheet 4 \u00b7 Note 2 / 2010100')[:2] == ['03+07', 'auto'] and 'every county' in n('Sheet 4 \u00b7 Note 2 / 2010100')[2]
    assert n('Sheet 4 \u00b7 Note 3 / 2010100')[:3] == ['03', 'auto', '']
    # several lump sum notes in one breakout are still 1
    tot = lambda: pg.evaluate("FTBreak.totals(ctx).filter(t => t.key === '2010100').map(t => [t.b.no, t.aeb, t.struct])")
    assert tot() == [['03', 1, 1], ['04', 1, None], ['07', 1, 1]]
    # schedules: the SLI breakout of the county, although the roadway one has the item too; both SLI when the county isn't known
    assert n('Pull box 1a / 6230226')[:3] == ['05', 'auto', ''] and n('Pull box 1b / 6230226')[0] == '04'
    assert 'Fits 04 and 05' in n('Pull box 1c / 6230226')[3]
    # with the county typed in there is nothing to check
    pg.evaluate("async () => { ctx.rec.counties = { LYON: [{ a: 'X', f: 0, t: 30000 }, { a: 'CA', f: 0, t: FTBreak.FAR }], MINERAL: [{ a: 'X', f: 30000, t: FTBreak.FAR }] }; FTBreak.rebuild(ctx); render(); await save(); }")
    assert n('Sheet 4 \u00b7 Note 2 / 2010100')[:3] == ['03+07', 'auto', ''] and n('Sheet 4 \u00b7 Note 5 / 2010100')[:3] == ['03+07', 'auto', '']
    assert n('Pull box 1c / 6230226')[0] == '05'
    # by hand: any number of breakouts, always 1
    pg.click('[data-g="b:2010100"]'); ln = pg.locator('.ln', has_text='Note 3'); ln.locator('[data-pick]').select_option('!dosplit')
    assert pg.input_value('#sps [data-q] >> nth=0') == '1' and pg.locator('#sps [data-q]').first.is_disabled()
    pg.locator('#sps [data-b]').nth(0).select_option('k1|03'); pg.locator('#sps [data-b]').nth(1).select_option('k1|04'); pg.click('#spSave')
    pg.wait_for_selector('#modal', state='hidden')
    assert n('Sheet 4 \u00b7 Note 3 / 2010100')[:3] == ['03+04', 'hand', ''] and tot() == [['03', 1, 1], ['04', 1, 1], ['07', 1, 1]]
    pg.on('dialog', lambda d: d.accept())
    pg.click('#expBtn'); pg.wait_for_selector('#bkExp:enabled')
    with pg.expect_download() as d:
        pg.click('#bkExp')
    r = [x for x in rows(openpyxl.load_workbook(open(d.value.path(), 'rb'))['STRUCTURE LISTS']) if x['Bid Item'] == 2010100 and x['Note'] == '2']
    assert [(x['Breakout'], x['Quantity'], x['Unit'], x['Split']) for x in r] == [('03', 1, 'LS', '1 of 2'), ('07', 1, 'LS', '2 of 2')]
    # Suggest mode offers both at once
    open_page(pg); pg.click('[data-m="suggest"]'); pg.click('[data-g="b:2010100"]'); ln = pg.locator('.ln', has_text='Note 5'); ln.locator('[data-each]').click()
    pg.wait_for_function("Object.values(ctx.rec.set).length === 2"); assert n('Sheet 4 \u00b7 Note 5 / 2010100')[:2] == ['03+07', 'hand']


ALIGNS = """async P => {
  const al = (name, id, x0, y0, x1, y1, sta) => FTAlign.apPut('alignments', { id, projId: P, name, units: 'usft', staStart: sta, els: [{ t: 'L', s: { x: x0, y: y0 }, e: { x: x1, y: y1 } }], eqs: [], visible: true, imported: 1 });
  await al('X', 'alx', 0, 0, 90000, 0, 0); await al('Ca', 'alca', 15000, 0, 15000, 500, 9900);        // a side street at "X" 150+00, in Lyon
}"""


def test_county_of_a_side_street_is_worked_out_and_flagged(new_page):
    pg = new_page(); open_beta_with_sample(pg); pg.evaluate(COUNTY, P); open_page(pg)
    assert pg.evaluate("ctx.guess.length") == 0                       # nothing to go by
    pg.evaluate(ALIGNS, P); open_page(pg)
    n = lambda: got(pg)['Sheet 3 \u00b7 Note L4 / 6231820']
    assert n()[:2] == ['05', 'auto'] and '"CA" is taken to be in LYON' in n()[2]
    txt = pg.inner_text('#cos'); assert 'looks like it is in Lyon County' in txt and 'runs next to "X"' in txt and '1 county line and 1 county to check' in pg.inner_text('#bkSum')
    pg.click('#cos [data-al="CA"][data-in="LYON"]'); pg.wait_for_function("ctx.guess.length === 0")
    assert n()[:3] == ['05', 'auto', '']
    open_page(pg); assert n()[:3] == ['05', 'auto', ''] and pg.evaluate("ctx.rec.aligns") == {'CA': 'LYON'}
    # the other answer, from a fresh start
    pg.evaluate("async () => { ctx.rec.aligns = {}; FTBreak.rebuild(ctx); render(); await save(); }")
    unfold(pg)
    pg.click('#cos [data-al="CA"][data-in="MINERAL"]'); assert n()[:3] == ['04', 'auto', '']


def test_one_note_split_by_the_aeb_quantities(new_page):
    pg = new_page(); open_beta_with_sample(pg); pg.evaluate(COUNTY, P)
    pg.evaluate("""async P => {
      const c = await ftGetBidContract('k1'); c.breakouts.push({ ...c.breakouts[2], no: '07', county: 'Mineral County', items: [] });
      const it = (no, bidItem, quantity) => c.breakouts.find(b => b.no === no).items.push({ id: 'x' + no + bidItem, bidItem, description: 'ITEM', unitMeas: 'CUYD', quantity });
      it('03', '2110110', 930); it('07', '2110110', 7265); it('03', '2110150', 3); it('07', '2110150', 18); it('03', '2110160', 40); it('07', '2110160', 60);
      await ftSaveBidContract(c);
      const sl = await ftGetStructureLists(P), row = (n, note, sta, q) => ({ id: 'z' + n, sheet: '4', county: '', group: '', note, desc: '', sta, q });
      sl.lists.push({ kind: 'roadway', label: 'Roadway Structure List', items: ['2110110', '2110150', '2110160'].map(k => ({ key: k, no: k, desc: 'ITEM', unit: 'CUYD' })),
        rows: [row(1, '2', '"CA" 99+57.58 TO "X" 900+00', { '2110110': 8195, '2110150': 30, '2110160': 80 }), row(2, '3', '"X" 100+00', { '2110160': 20 })] });
      await ftSaveStructureLists(sl); }""", P)
    open_page(pg)
    q = lambda bid: pg.evaluate("bid => { const l = ctx.lines.find(l => l.bid === bid && l.number === '2'), r = ctx.res.get(l.id); return [r.how, r.check, r.parts.map(p => [p.b.no, p.q])]; }", bid)
    assert q('2110110') == ['auto', '', [['03', 930], ['07', 7265]]]
    assert q('2110150') == ['', '', []]                                       # 3 + 18 is not 30: left to pick
    assert q('2110160') == ['auto', '', [['03', 20], ['07', 60]]]              # what note 3 already used in 03 is taken off
    # Suggest mode offers it as one tap, and the split form starts from it
    pg.click('[data-m="suggest"]'); assert q('2110110')[0] == ''
    pg.click('[data-g="b:2110110"]'); b = pg.locator('[data-shares]'); assert b.inner_text() == 'Split 03 (930), 07 (7,265)'; b.click()
    pg.wait_for_function("Object.keys(ctx.rec.set).length === 1"); assert q('2110110') == ['hand', '', [['03', 930], ['07', 7265]]]


def test_quantities_are_checked_against_the_aeb(new_page):
    pg = new_page(1280, downloads=True); setup(pg)
    v = lambda: pg.evaluate("Object.fromEntries(FTBreak.verify(ctx).map(v => [v.key, [v.status, v.open, v.rows.map(x => [x.t.b.no, x.text])]]))")
    r = v()
    assert r['6230226'] == ['ok', 0, [['01', 'Adds up'], ['02', 'Adds up']]]
    assert r['9999999'][0] == 'none' and r['6270110'][0] == 'ok'
    assert r['2030140'] == ['off', 2, [['01', '400 less than the AEB (80%)'], ['02', '650 less than the AEB (93%)']]]
    # a line put in the wrong breakout: the total is still right
    pg.evaluate("async () => { const l = ctx.lines.find(l => l.name === 'Pull box 01c'); FTBreak.assign(ctx, [l.id], [{ b: 'c1|01' }]); render(); await save(); }")
    assert v()['6230226'] == ['moved', 0, [['01', '1 more than the AEB (50%)'], ['02', 'Not on the schedules: the AEB has 1']]]
    # an AEB quantity that is the plans' plus 10%, and an item that is right where the lists have it
    pg.evaluate("async () => { const b = ctx.breakouts, i = (n, k) => b[n].items.get(k); i(0, '6231790').qty = 220; i(1, '6231790').qty = 66; const l = ctx.lines.find(l => l.name === 'Conduit run 0102'); FTBreak.assign(ctx, [l.id], [{ b: 'c1|02' }]); }")
    r = v(); assert r['6231790'][0] == 'plus' and r['5020710'][0] == 'part'
    pg.click('#aebTabs [data-tab="check"]'); assert 'wrong breakout' in pg.inner_text('#vf') and 'don\u2019t' in pg.inner_text('#vfSum')
    pg.click('[data-vf="6230226"]'); assert pg.locator('.grp.open .ln').count() == 3
    pg.on('dialog', lambda d: d.accept())
    pg.click('#expBtn'); pg.wait_for_selector('#bkExp:enabled')
    with pg.expect_download() as d:
        pg.click('#bkExp')
    t = {(x['Breakout'], x['Bid Item']): x['Check'] for x in rows(openpyxl.load_workbook(open(d.value.path(), 'rb'))['TOTALS'])}
    assert t[('01', 6230226)] == '1 more than the AEB (50%)' and t[('01', 6270110)] == 'Adds up' and t[('03', 5020710)] == 'Not on the structure lists: the AEB has 40'


def test_aeb_import_reads_long_descriptions_and_county(new_page):
    """Descriptions of three lines sit above and below their label; the county is in the summary table (made-up AEB text)."""
    pg = new_page(); pg.goto(pg.base + 'bidestimate.html')
    r = pg.evaluate("""() => { const out = [], put = (x, y, s, page = 1) => { let at = x; for (const w of s.split(' ')) { out.push({ str: w, x0: at, x1: at + w.length * 4.4, y, h: 7.4, page }); at += w.length * 4.4 + 2.2; } };
      put(30, 100, 'CONTRACT # :'); put(178, 100, '3997'); put(30, 131, 'BREAKOUT NO. :'); put(178, 131, '7');
      put(178, 147, 'ROADWAY WITH OPEN GRADE'); put(30, 156, 'BREAKOUT DESCRIPTION :'); put(178, 156, 'SAFETY'); put(178, 165, 'SR-999 MINERAL'); put(545, 156, 'BEGIN STATIONING :'); put(650, 156, '100+00.00');
      put(30, 181, 'PHASE :'); put(178, 181, 'C2C'); put(545, 181, 'END STATIONING :'); put(650, 181, '900+00.00');
      put(80, 100, '7 I000 ROADWAY Mineral County 1,000.00', 2);
      const b = importedBreakouts(parseAgreementEstimate(out))[0]; return [b.no, b.description, b.county, b.fromStation, b.toStation]; }""")
    assert r == ['07', 'ROADWAY WITH OPEN GRADE SAFETY SR-999 MINERAL', 'Mineral County', '100+00.00', '900+00.00']


def test_sheet_totals_tab(new_page):
    """The Total and USE TOTAL rows of the structure list sheets are on a tab of their own and change nothing else"""
    pg = new_page(1280, downloads=True); pg.on('dialog', lambda d: d.accept())
    pg.goto(pg.base + 'project_manager.html'); pg.evaluate(COUNTY, P)

    def export():
        pg.goto(pg.base + f'export.html?project={P}'); pg.wait_for_selector('#bkExp:enabled')
        if pg.locator('.cty-ask').count(): pg.click('.cty-ask [data-later]')
        with pg.expect_download() as d: pg.click('#bkExp')
        return openpyxl.load_workbook(open(d.value.path(), 'rb'))
    before = export()
    assert rows(before['SHEET TOTALS']) == [] and not pg.locator('#oldTotals').count()
    put = """async ([P, totals]) => { const r = await ftGetStructureLists(P); r.lists[0].totals = totals; await ftSaveStructureLists(r); }"""
    pg.evaluate(put, [P, [
        {'label': 'Total', 'county': '', 'scope': 'LYON', 'sheet': 'D9', 'q': {'2020285': 3}, 'use': {'2020285': 3.3}},
        {'label': 'Total', 'county': '', 'scope': 'MINERAL', 'sheet': 'D9', 'q': {'2020285': 5}, 'off': {'2020285': 2}},
        {'label': 'USE TOTAL', 'county': '', 'scope': '', 'sheet': 'D9', 'q': {}, 'use': {'2020285': 'LS'}}]])
    wb = export()
    for t in ('BREAKOUTS', 'STRUCTURE LISTS', 'SCHEDULES', 'TOTALS'): assert rows(wb[t]) == rows(before[t])
    a, b, c = rows(wb['SHEET TOTALS'])
    assert (a['Contract'], a['Breakout'], a['Bid Item'], a['Total'], a['Use Total'], a['County'], a['Plan Sheet'], a['List'], a['Check']) == ('3997', '01', 2020285, 3, 3.3, 'LYON', 'D9', 'Drainage Structure List', '')
    assert (b['Breakout'], b['Total'], b['Use Total'], b['Check']) == ('02', 5, '', 'The notes read add up to 2')
    assert (c['Breakout'], c['Total'], c['Use Total'], c['Unit'], c['County']) == ('01, 02', '', 1, 'LS', '')
    assert [r['AEB Quantity (Breakouts Listed)'] for r in (a, b, c)] == [3, 2, 5] and a['Unit Price'] == ''     # no price in this AEB
    # a lump sum has a price of its own in each breakout, and counts as 1 whatever the number of breakouts
    pg.evaluate("async () => { const c = (await ftGetAllBidContracts()).find(c => c.id === 'k1'); c.breakouts.slice(0, 2).forEach((b, i) => Object.assign(b.items[0], { unitMeas: 'LS', quantity: 1, unitPrice: 1000.5 + i })); await ftSaveBidContract(c); }")
    wb = export(); a, b, c = rows(wb['SHEET TOTALS'])
    assert [(r['Breakout'], r['AEB Quantity (Breakouts Listed)'], r['Unit Price']) for r in (a, b)] == [('01', 1, 1000.5), ('02', 1, 1001.5)] and (c['Breakout'], c['AEB Quantity (Breakouts Listed)'], c['Unit Price']) == ('01, 02', 1, '1000.5, 1001.5')
    assert [(r['AEB Quantity'], r['Unit Price']) for r in rows(wb['TOTALS']) if r['Bid Item'] == 2020285][:2] == [(1, 1000.5), (1, 1001.5)]
    # a list saved by an older version: says to read the plan set again
    pg.evaluate(put, [P, [{'label': 'Total', 'county': '', 'q': {'2020285': 3}}]]); export()
    assert 'Import the plan set again' in pg.locator('#oldTotals').inner_text()


def test_sli_file_has_the_structure_list(new_page):
    """The SLI schedule file ends with the SLI structure list and its Total rows; the tabs before them stay the same"""
    pg = new_page(1280, downloads=True); pg.on('dialog', lambda d: d.accept())
    pg.goto(pg.base + 'project_manager.html'); pg.evaluate(SEED, P)

    def export():
        pg.goto(pg.base + f'export.html?project={P}'); pg.wait_for_selector('#expBtns [data-d="Lighting"]')
        with pg.expect_download() as d: pg.click('#expBtns [data-d="Lighting"]')
        return openpyxl.load_workbook(open(d.value.path(), 'rb'))
    before = export()
    assert before.sheetnames[-4:] == ['QUANTITIES', 'INFO', 'SLI STRUCTURE LIST', 'SLI SHEET TOTALS'] and rows(before['SLI STRUCTURE LIST']) == []   # the roadway and bridge lists stay out
    assert 'no structure list yet' in pg.locator('#sliLine').inner_text()
    pg.evaluate("""async P => { const r = await ftGetStructureLists(P); r.lists.push({ kind: 'lighting', label: 'Lighting & ITS Structure List', items: [{ key: '6231790', no: '623 1790', desc: '2-INCH CONDUIT', unit: 'LINFT' }],
      rows: [{ id: 'l1', sheet: 'SL2', county: '', group: 'LIGHTING', note: 'LT01', desc: '', sta: "'S1' 12+00", q: { '6231790': 200 } }], totals: [{ label: 'Total', county: '', scope: '', sheet: 'SL2', q: { '6231790': 200 }, use: { '6231790': 220 } }] });
      await ftSaveStructureLists(r); }""", P)
    wb = export()
    for t in wb.sheetnames[:-3]: assert list(wb[t].iter_rows(values_only=True)) == list(before[t].iter_rows(values_only=True)), t
    cols = pg.evaluate('FTBreak.COLS')
    assert [c.value for c in wb['SLI STRUCTURE LIST'][1]] == cols['struct'] and [c.value for c in wb['SLI SHEET TOTALS'][1]] == cols['sheetTotals']
    a, = rows(wb['SLI STRUCTURE LIST']); t, = rows(wb['SLI SHEET TOTALS'])
    assert (a['Breakout'], a['Bid Item'], a['Quantity'], a['Note']) == ('01', 6231790, 200, 'LT01') and (t['Total'], t['Use Total']) == (200, 220)
    # the AEB's quantity in the breakouts on the row (only 01 here, 02 has 100 more) and its unit price
    assert (t['Breakout'], t['AEB Quantity (Breakouts Listed)'], t['Unit Price']) == ('01', 300, 18.25) and cols['sheetTotals'][-2:] == ['AEB Quantity (Breakouts Listed)', 'Unit Price'] and cols['totals'][-1] == 'Unit Price'
    info = {r['Field']: r['Value'] for r in rows(wb['INFO'])}
    assert info['Format'] == 'FT-SLI 2' and info['Structure List Rows'] == 1 and '1 note' in pg.locator('#sliLine').inner_text()
