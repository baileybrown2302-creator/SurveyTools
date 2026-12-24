"""Existing work on the SLI schedules, read cell by cell: only what is drawn in green (or, with nothing green, what the
EX. column of its group marks) is existing. The rest of the line keeps its quantity in the Excel file and its breakout.
Uses the made-up tests/data/sample_schedules_existing.pdf (tools/make_schedule_samples.py)."""
import os
from test_schedules import DATA, import_pdf
from test_sli_export import P, SEED, open_export, sheets, std_rows

PDF = os.path.join(DATA, 'sample_schedules_existing.pdf')


def setup(pg):
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SEED)
    pg.goto(pg.base + f'schedules.html?project={P}')
    pg.wait_for_selector('#mainArea:not(.hidden)')
    import_pdf(pg, PDF, '1')
    pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal', state='hidden')


def test_only_the_green_part_of_a_line_is_existing(new_page):
    pg = new_page(1280, downloads=True); setup(pg)
    state = pg.evaluate(f"ftGetScheduleItems('{P}').then(l => Object.fromEntries(l.map(i => [i.kind + ' ' + i.itemNo, FTSched.existingState(i)])))")
    assert state == {'conduit 0501': 'part', 'conduit 0502': '', 'conduit 0503': 'part', 'conduit 0504': 'all', 'conduit 0505': 'part', 'conduit 0506': 'all',
                     'conduit 0601': 'part', 'conduit 0602': '', 'conduit 0701': '', 'conduit 0702': 'part', 'lightpole 0501': '', 'lightpole 0502': 'part', 'lightpole 0503': 'all', 'pedestal SP-05a': 'part',
                     'pullbox 05a': '', 'pullbox 05b': '', 'pullbox 05c': 'all'}      # 05b: X, but its type isn't green: a new box replaces the old one
    open_export(pg)
    assert 'partly existing' in pg.inner_text('#summary') and not pg.locator('#oldGreen').count()
    pg.on('dialog', lambda d: d.accept())            # lines with nothing new still to be given a breakout (test_bkask.py)
    with pg.expect_download() as d:
        pg.click('#expBtns button[data-d="Lighting"]')
    wb, sh = sheets(d.value.path())
    q = {}
    for r in sh['QUANTITIES'][1:]:
        q.setdefault((r[1].split()[0], r[2]), {})[r[3]] = r[6]
    assert q[('COND', '0501')] == {'#8 CONDUCTOR': 300}                                     # new wires in existing conduit
    assert q[('COND', '0502')] == {'2" CONDUIT': 50, '#8 CONDUCTOR': 150}                   # only its FROM is green
    assert q[('COND', '0503')] == {'FIBER BC': 80}                                          # EX. marks of conduit and power
    assert q[('COND', '0505')] == {'3" CONDUIT': 30}
    assert ('COND', '0504') not in q and ('COND', '0506') not in q                          # nothing new
    assert q[('COND', '0601')] == {'3" CONDUIT': 200, '#8 CONDUCTOR': 600, '#10 CONDUCTOR': 400}
    # old wires out, new ones in (1 ground + 4 power): the new ones count, the existing conduit doesn't, no removal quantity
    assert q[('COND', '0701')] == {'2" CONDUIT': 10, '#8 CONDUCTOR': 30} and q[('COND', '0702')] == {'#8 CONDUCTOR': 50}
    assert q[('STREET', '0501')] == {'LIGHT POLE 30-A': 1, 'LUMINAIRE LED-2': 1}
    assert q[('STREET', '0502')] == {'LUMINAIRE LED-2': 1} and ('STREET', '0503') not in q   # new luminaire, existing pole
    assert [v for k, v in q.items() if k[0] == 'SERVICE'] == [{'MODIFY SERVICE PEDESTAL': 1}]
    assert q[('PULL', '05b')] == {'NO. 7 PULL BOX, MOD': 1} and ('PULL', '05c') not in q
    # the standard tab: green text only where the plans are green, EXISTING only when nothing on the line is new
    ws = wb['COND SCHED WORKSHEET']
    rows = {r['FT NUMBER']: r for r in std_rows(sh['COND SCHED WORKSHEET'], 8)}
    green = {str(r[1].value) + str(r[2].value): [c.value for c in r if c.value is not None and c.font.color is not None and str(c.font.color.rgb).endswith('008000')]
             for r in ws.iter_rows(min_row=9) if r[1].value}
    assert green['0501'] == [1] and green['0502'] == ['PULL BOX (05a)'] and green['0503'] == [] and len(green['0504']) > 6
    assert [n for n, r in rows.items() if r['FT EXISTING'] == 'X'] == ['0504', '0506'] and [n for n, r in rows.items() if r['FT GREEN'] == 'X'] == ['0504']
    assert 'EXISTING: CONDUIT 2"' in str(list(rows['0501'].values()))
    # breakouts get the same lines
    lines = pg.evaluate(f"FTBreak.load('{P}').then(b => b.lines.filter(l => l.number === '0501' && l.kind === 'Conduit run').map(l => [l.component, l.qty, l.bid]))")
    assert lines == [['#8 CONDUCTOR', 300, '6231960']]
    # the AEB's own name for modifying a service pedestal
    assert pg.evaluate("FTSli.suggest('MODIFY SERVICE PEDESTAL', 'EACH', [{bidItem: '1', description: 'SERVICE PEDESTAL', unitMeas: 'EACH'}, {bidItem: '2', description: 'MODIFY ELECTRICAL SERVICE', unitMeas: 'EACH'}]).bidItem") == '2'


def test_marking_existing_by_hand_and_older_imports(new_page):
    pg = new_page(1280); setup(pg)
    # by hand the mark goes for the whole line, both ways
    n = pg.evaluate(f"""async () => {{ const s = document.createElement('script'); s.src = 'lib/sliexport.js'; await new Promise(r => {{ s.onload = r; document.head.append(s); }});
      const it = (await ftGetScheduleItems('{P}')).find(i => i.itemNo === '0501' && i.kind === 'conduit'), n = () => FTSli.components(it).length, out = [n()];
      FTSched.applyEdit(it, 'existing', true); out.push(n()); FTSched.applyEdit(it, 'existing', false); out.push(n()); return out; }}""")
    assert n == [1, 0, 2]
    # items read before this have no colors kept: the export says to import the plans again
    pg.evaluate(f"""async () => {{ for (const it of await ftGetScheduleItems('{P}')) {{ delete it.greenCells; delete it.exParts; delete it.exSub; delete it.lumEx; await ftSaveScheduleItem(it); }} }}""")
    open_export(pg)
    assert 'Import the plan set again' in pg.inner_text('#oldGreen')


def test_scanned_run_with_several_circuits(new_page):
    pg = new_page(1280)
    pg.goto(pg.base + 'project_manager.html'); pg.evaluate(SEED)
    pg.goto(pg.base + f'schedules.html?project={P}'); pg.wait_for_selector('#mainArea:not(.hidden)')
    pg.click('text=Import plan PDF')
    pg.set_input_files('#pdfInput', os.path.join(DATA, 'sample_schedules_circuits.pdf'))
    pg.wait_for_selector('#readBtn:not([disabled])', timeout=60000)
    pg.fill('#pageInput', '1'); pg.click('#readBtn'); pg.wait_for_selector('#impStep3:not(.hidden)', timeout=120000)
    pg.click('#saveImpBtn'); pg.wait_for_selector('#importModal', state='hidden')
    got = pg.evaluate(f"""async () => {{ const s = document.createElement('script'); s.src = 'lib/sliexport.js'; await new Promise(r => {{ s.onload = r; document.head.append(s); }});
      return Object.fromEntries((await ftGetScheduleItems('{P}')).map(i => [i.itemNo, [i.lengthFt, Object.fromEntries(FTSli.components(i).map(c => [c.component, c.qty]))]])); }}""")
    # the conduit is counted once for the run, the wires of its circuits are added up
    assert got == {'0801': [16, {'3" CONDUIT': 16, '#6 CONDUCTOR': 16 * 5}], '0802': [144, {'2" CONDUIT': 144, '#8 CONDUCTOR': 144 * 7}],
                   '0803': [57, {'3" CONDUIT': 57 * 2, '#8 CONDUCTOR': 57 * 7, '#6 CONDUCTOR': 57 * 4}]}


def test_modified_service_under_a_longer_header_and_doubled_head_letters(new_page):
    pg = new_page(1280); pg.goto(pg.base + 'schedules.html')
    pg.add_script_tag(url=pg.base + 'lib/sliexport.js')
    # "MODIFY EXISTING SERVICE" with a black X is new work; the same X in green is not
    item = "{ kind: 'pedestal', itemNo: 'SP-04a', existing: true, fields: { TYPE: 'UNDERGROUND', 'MODIFY EXISTING SERVICE': 'X', EX: 'X' }, sub: [], greenCells: %s }"
    comps = lambda green: pg.evaluate("FTSli.components(" + item % green + ").map(c => [c.component, c.qty])")
    assert comps("['#', 'EX']") == [['MODIFY SERVICE PEDESTAL', 1]] and comps("['#', 'EX', 'MODIFY EXISTING SERVICE']") == []
    # OCR doubles a letter in a signal head's type; anything else is left as read
    assert pg.evaluate("['2wW3cC', '1w4cC', '2W3C/4C', '1W3C', 'B'].map(FTSched.headType)") == ['2W3C', '1W4C', '2W3C/4C', '1W3C', 'B']
