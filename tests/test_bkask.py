"""Schedule lines with no new quantity (existing items) take their breakout from the lines above and below in the schedule,
and are asked when those differ or one side has none (FTBreak.quietLines, lib/bkask.js on Export and Breakouts).
Made-up tests/data/sample_schedules_existing.pdf, with an AEB of two breakouts that have the same items."""
from test_sli_existing import setup
from test_sli_export import P, sheets, std_rows

AEB = """async () => { const c = (await ftGetBidContractsForProject('proj_sli'))[0], b = c.breakouts[0];
  c.breakouts = [{ ...b, no: '01', description: 'SLI LYON' }, { ...b, no: '02', description: 'SLI MINERAL', items: b.items.map(i => ({ ...i })) }]; await ftSaveBidContract(c);
  // every line in 01, but the lines of runs 0601 and 0602 in 02
  const s = document.createElement('script'), load = f => new Promise(r => { const s = document.createElement('script'); s.src = f; s.onload = r; document.head.append(s); });
  for (const f of ['structlists', 'sumsheets', 'sliexport', 'breakouts']) if (!window[{ structlists: 'FTStruct', sumsheets: 'FTSums', sliexport: 'FTSli', breakouts: 'FTBreak' }[f]]) await load(`lib/${f}.js`);
  const x = await FTBreak.load('proj_sli');
  for (const l of x.lines) x.rec.set[l.id] = [{ b: x.breakouts[/^060/.test(l.number) ? 1 : 0].key }];
  await ftSaveBreakouts(x.rec); }"""


def quiet(pg):
    return pg.evaluate(f"FTBreak.load('{P}').then(c => Object.fromEntries(FTBreak.quietLines(c).map(q => [q.item.kind + ' ' + q.item.itemNo, [q.how, q.parts.map(b => b.no).join()]])))")


def test_from_the_lines_around_or_asked(new_page):
    pg = new_page(1280, downloads=True); setup(pg); pg.evaluate(AEB)
    pg.goto(pg.base + f'export.html?project={P}'); pg.wait_for_selector('#quiet .qr')
    # 0504 is between two lines in 01. 0506 is between 01 and 02, and pole 0503 and box 05c are the last ones
    assert quiet(pg) == {'conduit 0504': ['near', '01'], 'conduit 0506': ['', ''], 'lightpole 0503': ['', ''], 'pullbox 05c': ['', '']}
    txt = pg.inner_text('#quiet')
    assert 'different breakouts' in txt and 'Above 0505: 01 SLI LYON' in txt and 'Below 0601: 02 SLI MINERAL' in txt and 'No line below it' in txt
    # the export asks first, and leaves the open ones blank
    msgs = []; pg.on('dialog', lambda d: (msgs.append(d.message), d.accept()))
    def export():
        with pg.expect_download() as d: pg.click('#expBtns button[data-d="Lighting"]')
        sh = sheets(d.value.path())[1]
        return {**{r['FT NUMBER']: r['FT BREAKOUT'] for r in std_rows(sh['COND SCHED WORKSHEET'], 8)}, 'pole': [r['FT BREAKOUT'] for r in std_rows(sh['STREET LUMINAIRE SCHEDULE'], 8)][-1]}, sh
    got, sh = export()
    assert any('3 schedule lines with no new quantity' in m for m in msgs)
    assert got['0504'] == '01' and got['0506'] == '' and got['pole'] == '' and got['0601'] == '02'
    # answered: kept, and in the file
    pg.locator('#quiet .qr', has_text='Conduit run 0506').locator('[data-qb]', has_text='02').click()
    pg.wait_for_function("document.querySelectorAll('#quiet > .bkask > .qr').length === 2")
    pg.locator('#quiet > .bkask > .qr', has_text='05c').locator('select').select_option('!none')
    pg.wait_for_function("document.querySelectorAll('#quiet > .bkask > .qr').length === 1")
    pg.locator('#quiet > .bkask > .qr [data-qs]').select_option(label='01 SLI LYON')
    pg.wait_for_function("document.querySelectorAll('#quiet > .bkask > .qr').length === 0")
    pg.reload(); pg.wait_for_selector('#quiet .bkask'); msgs.clear()
    got, sh = export()
    assert got['0506'] == '02' and got['pole'] == '01' and not any('no new quantity' in m for m in msgs)
    assert not [r for r in sh['QUANTITIES'] if r[2] == '0506']            # still no quantity
    # undo on the Breakouts page
    pg.goto(pg.base + f'breakouts.html?project={P}'); pg.wait_for_selector('#quiet .bkask')
    pg.click('#quiet summary'); pg.locator('#quiet .qr', has_text='Conduit run 0506').locator('select').select_option('')
    pg.wait_for_selector('#quiet > .bkask > .qr')
    assert quiet(pg)['conduit 0506'] == ['', '']


def test_several_in_a_row_use_the_nearest_with_a_breakout(new_page):
    pg = new_page(1280); setup(pg); pg.evaluate(AEB)
    # 0503 has no new quantity either: 0503 and 0504 both look past each other, to 0502 and 0505
    pg.evaluate(f"""async () => {{ const it = (await ftGetScheduleItems('{P}')).find(i => i.itemNo === '0503' && i.kind === 'conduit'); FTSched.applyEdit(it, 'existing', true); await ftSaveScheduleItem(it); }}""")
    q = quiet(pg)
    assert q['conduit 0503'] == ['near', '01'] and q['conduit 0504'] == ['near', '01'] and q['conduit 0506'] == ['', '']
