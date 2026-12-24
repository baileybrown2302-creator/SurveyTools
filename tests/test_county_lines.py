"""County line question (lib/ctyask.js, countyLines() in lib/breakouts.js): a popup asks whether the station of each county line
found in the structure lists is right; the answer is saved with the breakouts and moves the work around it. All data made up."""
from conftest import open_beta_with_sample
from test_breakouts import COUNTY, P, got, open_page

ASK = '.cty-ask'
# Change the seeded lists: rows is a JS function body given the lists
EDIT = "async ([P, body]) => { const r = await ftGetStructureLists(P); new Function('D', 'L', body)(r.lists[0].rows, r.lists[1].rows); await ftSaveStructureLists(r); }"


def start(pg, body=None, aeb=None):
    open_beta_with_sample(pg); pg.evaluate(COUNTY, P)
    if body: pg.evaluate(EDIT, [P, body])
    if aeb: pg.evaluate(aeb)
    open_page(pg, ask=True)


def l2(pg):
    return got(pg)['Sheet 3 \u00b7 Note L2 / 6231820'][0]         # at "X" 300+00, under no county heading


def lines(pg):
    return pg.evaluate("ctx.ctyLines.map(l => [l.key, l.sta, l.ask, l.why])")


def test_station_is_asked_for_and_saved(new_page):
    pg = new_page(); start(pg)
    t = pg.inner_text(ASK)
    assert 'What station is the county line at?' in t and 'Lyon County to Mineral County' in t and '200+00' in t and '400+00' in t
    assert l2(pg) == ''
    pg.fill('#ctySta', 'abc'); pg.click(f'{ASK} [data-ok]'); assert 'Type a station' in pg.inner_text('.cty-err')
    pg.fill('#ctySta', '"LE" 349+46.85'); pg.click(f'{ASK} [data-ok]'); assert 'This line is on' in pg.inner_text('.cty-err')
    # past a Mineral note: asked again before it is saved
    pg.fill('#ctySta', '449+46.85'); pg.click(f'{ASK} [data-ok]'); assert 'Mineral County work from 400+00' in pg.inner_text('.cty-err')
    pg.fill('#ctySta', '349+46.85'); assert pg.inner_text(f'{ASK} [data-ok]') == 'Save this station'
    pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached')
    assert l2(pg) == '05' and lines(pg) == [['X|LYON|MINERAL', 34946.85, False, '']]
    # kept, not asked again, and it can be changed
    open_page(pg, ask=True); assert not pg.locator(ASK).count() and l2(pg) == '05'
    pg.click('#bkFold') if 'shut' in pg.get_attribute('#bkPanel', 'class') else None
    assert 'confirmed' in pg.inner_text('#cos') and '349+46.85' in pg.inner_text('#cos')
    pg.click('#cos [data-cl]'); assert pg.input_value('#ctySta') == '349+46.85'
    pg.fill('#ctySta', '250+00'); pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached')
    assert l2(pg) == '04'


def test_not_now_stays_closed_but_can_be_opened(new_page):
    pg = new_page(); start(pg)
    pg.click(f'{ASK} [data-later]'); assert not pg.locator(ASK).count()
    open_page(pg, ask=True); assert not pg.locator(ASK).count()
    assert '1 county line to check' in pg.inner_text('#bkSum')
    pg.goto(pg.base + f'beta/export.html?project={P}'); pg.wait_for_selector('#bkExp:enabled'); assert not pg.locator(ASK).count()
    open_page(pg, ask=True); pg.click('#cos [data-cl]'); assert pg.locator(ASK).count() == 1


def test_notes_that_meet_give_the_station(new_page):
    pg = new_page(); start(pg, "D[1].sta = '\"X\" 200+00 TO \"X\" 349+46.85'; D[2].sta = '\"X\" 349+46.85 TO \"X\" 400+00';")
    assert 'Is the county line at 349+46.85?' in pg.inner_text(ASK) and 'ends and' in pg.inner_text(ASK)
    pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached')
    assert lines(pg) == [['X|LYON|MINERAL', 34946.85, False, '']]
    # the plans change: only asked again because the answer no longer fits
    pg.evaluate(EDIT, [P, "D[1].sta = '\"X\" 200+00 TO \"X\" 360+00'; D[2].sta = '\"X\" 360+00 TO \"X\" 400+00';"])
    open_page(pg, ask=True); assert 'You gave 349+46.85 before' in pg.inner_text(ASK)
    pg.fill('#ctySta', '360+00'); pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached')
    assert lines(pg) == [['X|LYON|MINERAL', 36000, False, '']]


def test_aeb_breakout_end_is_suggested(new_page):
    pg = new_page(); start(pg, aeb="""async () => { const c = await ftGetBidContract('k1'); c.breakouts.push({ no: '08', description: 'SIDEWALK', county: 'Lyon County', fromStation: '"X" 280+00.00', toStation: '"X" 350+00.00', items: [] }); await ftSaveBidContract(c); }""")
    assert 'Is the county line at 350+00?' in pg.inner_text(ASK) and 'the AEB has a breakout' in pg.inner_text(ASK)
    assert l2(pg) == ''                                             # a suggestion moves nothing by itself


def test_overlap(new_page):
    # a small overlap is asked about and settles the alignment; counties that are mixed up say nothing
    pg = new_page(); start(pg, "D[1].sta = '\"X\" 150+00 TO \"X\" 350+10'; D[2].sta = '\"X\" 349+00 TO \"X\" 400+00';")
    assert 'but Mineral County work already from 349+00' in pg.inner_text(ASK) and l2(pg) == ''
    pg.fill('#ctySta', '349+46.85'); pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached')
    assert l2(pg) == '05'
    pg.evaluate(EDIT, [P, "D[1].sta = '\"X\" 150+00 TO \"X\" 390+00'; D[2].sta = '\"X\" 160+00 TO \"X\" 400+00';"])
    open_page(pg, ask=True); assert not pg.locator(ASK).count() and lines(pg) == []


def test_export_page_and_after_the_import(new_page):
    pg = new_page(); open_beta_with_sample(pg); pg.evaluate(COUNTY, P)
    pg.goto(pg.base + f'beta/export.html?project={P}'); pg.wait_for_selector(ASK)
    pg.goto(pg.base + 'beta/planset.html'); pg.wait_for_function("projects.length > 0")
    pg.evaluate("P => { projId = P; res = { sl: [] }; showDone(['x'], [], { aeb: true }); }", P)
    pg.wait_for_selector(ASK); pg.fill('#ctySta', '300+50'); pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached')
    assert pg.evaluate("P => ftGetBreakouts(P).then(r => r.lines['X|LYON|MINERAL'].sta)", P) == 30050



MARKS = """[{ a: 'X', sta: 19811.7, cs: ['LYON'], mp: true, where: '2' }, { a: 'X', sta: 34946.85, cs: ['LYON', 'MINERAL'], lc: true, where: '57' },
  { a: 'X', sta: 30000, cs: ['LYON', 'STOREY'], lc: true, where: '58' }, { a: 'LE', sta: 30100, cs: [], lc: true, where: '59' }]"""


def test_county_line_printed_on_the_plans(new_page):
    pg = new_page(); pg.goto(pg.base + 'beta/planset.html')
    read = lambda t: pg.evaluate("t => FTPlans.countyMarks([{ text: t }], 7, true).map(m => [m.a, m.sta, m.cs])", t)
    assert read('L = 1320.42\' "X" 349+46.85 P.O.T. = (LY/MI COUNTY LINE) 14690893.892 2521182.678') == [['X', 34946.85, ['LYON', 'MINERAL']]]
    assert read('"X" 348+11.70 P.O.T. US95A-LY-0.00 MILEPOST 0.00/COUNTY LINE 0.000') == [['X', 34811.7, ['LYON']]]
    assert read('LYON COUNTY LINE "X" 349 + 38 LT 72-1') == [] and read('CENTERLINE "X" 349+46.85') == []       # a sign; no county line
    # the milepost tabulation goes ahead of the Location Control sheet, also when the notes don't fit it, and the other one is pointed out
    start(pg); pg.click(f'{ASK} [data-later]')
    pg.evaluate("async M => { ctx.rec.marks = new Function('return ' + M)(); await save(); sessionStorage.clear(); }", MARKS)
    open_page(pg, ask=True); t = pg.inner_text(ASK)
    assert 'Is the county line at 198+11.70?' in t and 'milepost tabulation (PDF page 2) has' in t and 'Location Control sheet (PDF page 57) has it at 349+46.85 instead' in t
    assert l2(pg) == ''
    pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached'); assert l2(pg) == '04' and not lines(pg)[0][2]
    # without a tabulation, the Location Control sheet
    pg.evaluate("async () => { ctx.rec.lines = {}; ctx.rec.marks = ctx.rec.marks.filter(m => !m.mp); await save(); }")
    open_page(pg, ask=True); assert 'Is the county line at 349+46.85?' in pg.inner_text(ASK)
    pg.click(f'{ASK} [data-ok]'); pg.wait_for_selector(ASK, state='detached'); assert l2(pg) == '05'


def test_main_pages_ask_too(new_page):
    pg = new_page(); pg.goto(pg.base + 'breakouts.html'); pg.wait_for_function("typeof ftSaveProject === 'function'"); pg.evaluate(COUNTY, P)
    for page in ('breakouts', 'export', 'desktop/app/quantity_tracker'):
        pg.goto(pg.base + f'{page}.html?project={P}'); pg.wait_for_selector(ASK)
    pg.goto(pg.base + 'planset.html'); pg.wait_for_function("projects.length > 0")
    pg.evaluate("P => { projId = P; res = { sl: [] }; showDone(['x'], [], { aeb: true }); }", P); pg.wait_for_selector(ASK)
