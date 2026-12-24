"""Step-through check of the values an import wasn't sure of (FTSnip.review in lib/ocrsnip.js), and the sheet picture
kept with items / points still marked "check" so they can be corrected later without the PDF.
Pages: schedules.html, controlpoints.html, planset.html (beta-first). The PDFs in tests/data are MADE UP."""
from conftest import open_beta_with_sample
from test_planset import open_planset, pick_and_read, P as PLAN_P
from test_schedules import open_schedules, import_pdf, items_in_db, TEXT_PDF, P

IMG_OK = "(() => { const i = document.querySelector(SEL + ' img'); return !!(i && i.complete && i.naturalWidth > 100); })()"


def wait_img(pg, sel, timeout=30000):
    pg.wait_for_function(IMG_OK.replace('SEL', repr(sel)), timeout=timeout)


def field(pg, k):
    return pg.locator(f'.ftrv-f input[data-k="{k}"]')


def test_schedules_import_step_through_and_later_check(new_page):
    pg = new_page(); open_schedules(pg)
    import_pdf(pg, TEXT_PDF, '1')
    # two rows the reader wasn't sure of, whatever this sample reads as
    ii = pg.evaluate("""(() => { const r = preview.filter(i => ['signalpole', 'pullbox', 'lightpole', 'pole'].includes(i.kind) && i.src && i.sta != null).slice(0, 2);
      r[0].flags.push('station read uncertain'); r[1].flags.push('OCR not sure: offset (read 12 or 21)'); renderPreview(); return r.map(i => i._i); })()""")
    assert pg.is_visible('#pvReviewBtn') and '(2)' in pg.inner_text('#pvReviewBtn')
    pg.click('#pvReviewBtn')
    pg.wait_for_selector('.ftrv')
    assert '1 of 2' in pg.inner_text('.ftrv-n')
    wait_img(pg, '.ftrv .ftsnip')
    assert pg.locator('.ftrv-f.bad input[data-k="sta"]').count() == 1
    field(pg, 'sta').fill('20+50')
    pg.click('.ftrv [data-a="save"]')
    # second row: pick one of the two readings, then skip it so it is saved still marked "check"
    assert '2 of 2' in pg.inner_text('.ftrv-n')
    opts = pg.locator('.ftrv-opts button')
    assert [opts.nth(i).inner_text() for i in range(opts.count())][-2:] != []
    assert pg.locator('.ftrv-f.bad input[data-k="off"]').count() == 1
    pg.locator('.ftrv-opts button', has_text='21').click()
    assert field(pg, 'off').input_value() == '21'
    pg.click('.ftrv [data-a="skip"]')
    assert pg.locator('.ftrv').count() == 0
    a = pg.evaluate(f"preview[{ii[0]}]")
    assert a['sta'] == 2050 and a['flags'] == [] and a['checked'] is True
    assert pg.evaluate(f"preview[{ii[1]}].flags.length") == 1
    # a bad value stays open with a message
    pg.click('#pvReviewBtn')
    field(pg, 'sta').fill('abc')
    pg.click('.ftrv [data-a="save"]')
    assert 'Station' in pg.inner_text('.ftrv-err')
    pg.click('.ftrv [data-a="close"]')
    # save: the row still to check keeps a small picture of its part of the sheet
    pg.click('#saveImpBtn')
    pg.wait_for_selector('#importModal.hidden', state='attached', timeout=60000)
    its = items_in_db(pg)
    left = [i for i in its if i.get('flags')]
    assert len(left) >= 1
    snip = next(i for i in left if i.get('snip'))
    assert snip['snip']['img'].startswith('data:image/jpeg;base64,') and len(snip['snip']['img']) < 200000
    assert not any(i.get('snip') for i in its if not i.get('flags'))
    # later: the item shows the picture and can be corrected from it
    pg.evaluate(f"openItem({snip['id']!r})")
    wait_img(pg, '#itemSheet .ftsnip-saved')
    pg.click('#itemSheet >> text=Correct from the sheet')
    pg.wait_for_selector('.ftrv')
    wait_img(pg, '.ftrv .ftsnip-saved')
    field(pg, 'off').fill('33.5')
    field(pg, 'side').fill('LT')
    pg.click('.ftrv [data-a="save"]')
    pg.wait_for_function(f"(() => {{ const i = items.find(x => x.id === {snip['id']!r}); return i && !i.flags.length; }})()")
    it = next(i for i in items_in_db(pg) if i['id'] == snip['id'])
    assert it['offAbs'] == 33.5 and it['off'] == -33.5 and it['side'] == 'LT' and it['flags'] == [] and 'snip' not in it and it['checked']


def test_schedules_list_steps_through_saved_items(new_page):
    pg = new_page(); open_schedules(pg)
    pg.evaluate(f"""(async () => {{ for (const [n, sta] of [['1', 1000], ['2', 2000]]) await ftSaveScheduleItem({{ id: '{P}|t|' + n, projectId: '{P}', schedule: 'Lighting', kind: 'lightpole', itemNo: n,
      sta, offAbs: 10, off: 10, side: 'RT', flags: ['station read uncertain'], status: 'not_started', history: [] }}); await reload(); }})()""")
    pg.wait_for_selector('#reviewBtn')
    pg.click('#reviewBtn')
    pg.wait_for_selector('.ftrv')
    assert 'No picture' in pg.inner_text('.ftrv')       # imported before pictures were kept
    pg.click('.ftrv [data-a="skip"]')
    field(pg, 'sta').fill('21+00')
    pg.click('.ftrv [data-a="save"]')
    pg.wait_for_function(f"items.find(i => i.id === '{P}|t|2').sta === 2100")
    assert pg.evaluate(f"items.find(i => i.id === '{P}|t|1').flags.length") == 1


def test_control_points_import_step_through_and_editor(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/controlpoints.html')
    pg.wait_for_load_state('networkidle')
    pg.evaluate("openProject('beta_test')")
    pg.evaluate("openImportModal()")
    pg.evaluate("""async url => { const lib = await FTPlans.loadPdfJs(); _pdfDoc = await lib.getDocument(url).promise;
      const res = await FTPlans.readPages(_pdfDoc, [2, 3]); const pts = res.points.map(planPointToRecord);
      pts.forEach((p, i) => { p.name = 'RV' + i; });
      pts[0]._check = { status: 'mismatch', calc: '12+00.00 -20.00' }; pts[0].importFlag = "Station/offset and coordinates don't agree (coordinates fall at 12+00.00 -20.00) \\u2014 check the sheet";
      pts[1]._check = { status: 'mismatch', calc: '13+00.00 5.00' }; pts[1].importFlag = "Station/offset and coordinates don't agree (coordinates fall at 13+00.00 5.00) \\u2014 check the sheet";
      _parsedPoints = pts; renderPlanChecks({ ...res, alignments: res.alignments }, pts); showPreview(pts); }""", pg.base + 'tests/data/sample_planset.pdf')
    pg.click('#planChecks >> text=one by one')
    pg.wait_for_selector('.ftrv')
    wait_img(pg, '.ftrv .ftsnip')
    # the station from the coordinates is offered
    pg.locator('.ftrv-opts button', has_text='from N/E: 12+00.00').click()
    field(pg, 'northing').fill('14900000.123')
    pg.click('.ftrv [data-a="save"]')
    pg.click('.ftrv [data-a="skip"]')          # the second one is left to check later
    p0 = pg.evaluate("_parsedPoints[0]")
    assert p0['northing'] == 14900000.123 and '12+00.00' in p0['newStation'] and 'importFlag' not in p0 and p0['_check']['status'] == 'checked'
    pg.evaluate("importPoints()")
    pg.wait_for_function("currentPoints.some(p => p.name === 'RV1')", timeout=30000)
    pts = pg.evaluate("ftGetControlPointsByProject('beta_test')")
    rv0 = next(p for p in pts if p['name'] == 'RV0'); rv1 = next(p for p in pts if p['name'] == 'RV1')
    assert 'importFlag' not in rv0 and 'importSnip' not in rv0
    assert rv1['importFlag'] and rv1['importSnip']['img'].startswith('data:image/jpeg')
    # the list offers the step-through; the editor shows the picture
    assert pg.is_visible('#cpFlagBar') and '1 point' in pg.inner_text('#cpFlagBar')
    pg.evaluate(f"openEditor({rv1['id']!r})")
    wait_img(pg, '#e_importCheck .ftsnip-saved')
    pg.click('#e_importCheck >> text=Correct from the sheet')
    pg.wait_for_selector('.ftrv')
    assert pg.locator('.ftrv-opts button', has_text='from N/E: 13+00.00').count() == 1
    field(pg, 'distanceNew').fill('5')
    pg.click('.ftrv [data-a="save"]')
    pg.wait_for_function("document.getElementById('e_importCheck').innerHTML === ''")
    rv1 = next(p for p in pg.evaluate("ftGetControlPointsByProject('beta_test')") if p['name'] == 'RV1')
    assert rv1['distanceNew'] == 5 and 'importFlag' not in rv1 and 'importSnip' not in rv1 and '_check' not in rv1


def test_plan_set_import_step_through_and_saved_pictures(new_page):
    pg = new_page(); open_planset(pg)
    pick_and_read(pg)
    assert pg.locator('.rv-btn').count() == 0       # everything on the sample reads cleanly
    pg.evaluate("""res.points[0]._check = { status: 'mismatch' }; res.points[0].importFlag = 'x'; res.points[1]._check = { status: 'mismatch' }; res.points[1].importFlag = 'x';
      const pb = res.items.filter(i => i.kind === 'pullbox'); pb[0].flags.push('offset unreadable'); pb[1].flags.push('offset unreadable'); renderResults()""")
    pg.uncheck('#incStruct') if pg.locator('#incStruct').count() else None
    assert pg.locator('.rv-btn').count() == 2
    pg.click('.rv-btn >> nth=1')            # schedule rows
    pg.wait_for_selector('.ftrv')
    wait_img(pg, '.ftrv .ftsnip')
    field(pg, 'off').fill('7.5')
    pg.click('.ftrv [data-a="save"]')
    pg.click('.ftrv [data-a="skip"]')
    # redrawn, keeping what was unticked
    if pg.locator('#incStruct').count():
        assert not pg.is_checked('#incStruct')
    pg.click('.rv-btn >> nth=0')            # points
    pg.wait_for_selector('.ftrv')
    pg.click('.ftrv [data-a="save"]')        # as read is right
    pg.click('.ftrv [data-a="skip"]')
    assert 'checked' in pg.inner_text('#results')
    pg.click('#saveBtn')
    pg.wait_for_selector('#step4:not(.hidden)', timeout=60000)
    pts = pg.evaluate(f"ftGetControlPointsByProject('{PLAN_P}')")
    flagged = [p for p in pts if p.get('importFlag')]
    assert len(flagged) == 1 and flagged[0]['importSnip']['img'].startswith('data:image/jpeg') and not any(p.get('importSnip') for p in pts if not p.get('importFlag'))
    items = pg.evaluate(f"ftGetScheduleItems('{PLAN_P}')")
    pbs = [i for i in items if i['kind'] == 'pullbox']
    fixed = [i for i in pbs if i.get('offAbs') == 7.5 and not i['flags']]
    still = [i for i in pbs if i['flags']]
    assert len(fixed) == 1 and fixed[0].get('checked') and len(still) == 1 and still[0]['snip']['img'].startswith('data:image/jpeg')


def test_joined_rows_are_split_automatically_and_by_hand(new_page):
    # 0520 + 0521 read as one item 052021 (the dividing line not found on a scan), as on a real plan set
    pg = new_page(); open_schedules(pg)
    r = pg.evaluate("""(() => {
      const mk = (no, y0, y1, extra) => ({ kind: 'conduit', schedule: 'Lighting', page: 1, itemNo: no, flags: ['number unreadable'], fields: { FROM: 'x', LENGTH: "30'" }, sub: [],
        src: { page: 1, x0: 0, x1: 100, y0, y1, cols: {} }, ...extra });
      const tab = { rows: [0, 10, 20, 30, 50].map(y => ({ y0: y, y1: y + (y === 30 ? 20 : 10) })) };
      const joined = mk('052021', 30, 50, { from: 'PULL BOX (05l) PULL BOX (05m)', to: 'PULL BOX (05m) PULL BOX (05n)', fields: { FROM: 'PULL BOX (05l) PULL BOX (05m)', LENGTH: "30' 362'" } });
      const its = FTSched.splitJoinedItems([mk('0517', 0, 10), mk('0518', 10, 20), joined, mk('0524', 50, 60)], tab);
      const tall = FTSched.splitJoinedItems([mk('0102', 30, 50, { itemNo: '01A' })], tab);
      return { nos: its.map(i => i.itemNo), a: its[2], b: its[3], tall: tall.length,
        t: [FTSched.splitText("30' 362'"), FTSched.splitNumber('052324'), FTSched.splitNumber('05a05b')] }; })()""")
    assert r['nos'] == ['0517', '0518', '0520', '0521', '0524'], r['nos']
    a, b = r['a'], r['b']
    assert a['from'] == 'PULL BOX (05l)' and b['from'] == 'PULL BOX (05m)' and a['to'] == 'PULL BOX (05m)' and b['to'] == 'PULL BOX (05n)'
    assert a['lengthFt'] == 30 and b['lengthFt'] == 362
    assert a['src']['y1'] == 40 and b['src']['y0'] == 40
    assert all('split from a joined row' in ' '.join(x['flags']) for x in (a, b)) and not any('number' in ' '.join(x['flags']) for x in (a, b))
    assert r['tall'] == 1
    assert r['t'] == [["30'", "362'"], ['0523', '0524'], ['05a', '05b']]

    # by hand, in the import: the scissors button on any row, then Split
    import_pdf(pg, TEXT_PDF, '1')
    i = pg.evaluate("preview.findIndex(i => i.kind === 'conduit')")
    n0, no0 = pg.evaluate("preview.length"), pg.evaluate(f"preview[{i}].itemNo")
    pg.evaluate(f"preview[{i}].itemNo = '052021'; renderPreview()")
    pg.eval_on_selector('#pvTable tr:has(input[value="052021"]) .pv-split', 'b => b.click()')   # (a sticky group header covers it in the test viewport)
    pg.wait_for_selector('.ftrv')
    pg.click('.ftrv [data-a="split"]')
    assert pg.evaluate("preview.length") == n0 + 1
    assert '1 of 2' in pg.inner_text('.ftrv-n') and field(pg, 'itemNo').input_value() == '0520'
    pg.click('.ftrv [data-a="save"]')
    assert field(pg, 'itemNo').input_value() == '0521'
    pg.click('.ftrv [data-a="save"]')
    assert pg.evaluate(f"[preview[{i}].itemNo, preview[{i + 1}].itemNo, preview[{i + 1}].flags.length]") == ['0520', '0521', 0]

    # by hand, on a saved item: the first keeps its status; the second is new; the joined number is gone
    pg.evaluate("closeImport()")
    pg.evaluate(f"""(async () => {{ await ftSaveScheduleItem({{ id: '{P}|Lighting|conduit|052324', projectId: '{P}', schedule: 'Lighting', kind: 'conduit', itemNo: '052324',
      from: 'PULL BOX (05f) PULL BOX (05c)', to: 'PULL BOX (05q) PULL BOX (05r)', fields: {{}}, sub: [], flags: [], status: 'installed', history: [{{ status: 'installed', at: '2026-12-20' }}], note: 'n', photos: 0 }}); await reload(); }})()""")
    pg.evaluate(f"openItem('{P}|Lighting|conduit|052324')")
    pg.click('#itemSheet >> text=Correct it from the sheet')
    pg.wait_for_selector('.ftrv')
    pg.click('.ftrv [data-a="split"]')
    pg.wait_for_function("document.querySelector('.ftrv-n') && /of 2/.test(document.querySelector('.ftrv-n').textContent)")
    pg.click('.ftrv [data-a="close"]')
    pg.wait_for_function(f"items.some(i => i.id === '{P}|Lighting|conduit|0524')")
    db = {i['itemNo']: i for i in items_in_db(pg) if i['kind'] == 'conduit' and i['itemNo'].startswith('052')}
    assert set(db) == {'0523', '0524'}, list(db)
    assert db['0523']['status'] == 'installed' and db['0523']['note'] == 'n' and db['0523']['from'] == 'PULL BOX (05f)'
    assert db['0524']['status'] == 'not_started' and db['0524']['to'] == 'PULL BOX (05r)'


def test_existing_marks_read_by_ocr_and_corrected_in_the_review(new_page):
    # on a scanned set (Bailey's 4560 plans, not in the repo) OCR read EX. X's as "xX" / "XX", and missed faint green ones
    pg = new_page(); open_schedules(pg)
    r = pg.evaluate("""(() => {
      const row = { cells: { 1: 'xX', 2: 'XX', 3: '', 4: '', 5: 'X.', 6: 'C' }, exInk: [3] };
      const seen = FTSched.settleExMarks(row, [1, 2, 3, 4, 5, 6]);
      return { cells: row.cells, seen }; })()""")
    assert r['cells'] == {'1': 'X', '2': 'X', '3': 'X', '4': '', '5': 'X', '6': 'C'} and r['seen'] == [3]
    import_pdf(pg, TEXT_PDF, '1')
    # a row the reader was sure of: the pencil opens it; Existing can be set from the sheet
    i = pg.evaluate("preview.findIndex(i => i.kind === 'pullbox' && !i.existing && !i.flags.length)")
    pg.eval_on_selector_all('#pvTable .pv-split', f'(bs, i) => bs.find(b => b.getAttribute("onclick") === "pvReview(" + i + ")").click()', i)
    pg.wait_for_selector('.ftrv')
    assert field(pg, 'existing').input_value() == 'No'
    pg.locator('.ftrv-f:has(input[data-k="existing"]) .ftrv-opts button', has_text='Yes').click()
    pg.click('.ftrv [data-a="save"]')
    assert pg.evaluate(f"preview[{i}].existing") is True
    # a row flagged because the X was only seen as ink: Existing is the box to check
    j = pg.evaluate("preview.findIndex((x, k) => k !== %d && x.kind === 'pullbox' && !x.flags.length)" % i)
    pg.evaluate(f"preview[{j}].existing = true; preview[{j}].flags.push('EX. mark seen but not read: check existing'); renderPreview()")
    pg.eval_on_selector_all('#pvTable .pv-split', f'(bs, i) => bs.find(b => b.getAttribute("onclick") === "pvReview(" + i + ")").click()', j)
    pg.wait_for_selector('.ftrv')
    assert pg.locator('.ftrv-f.bad input[data-k="existing"]').count() == 1 and field(pg, 'existing').input_value() == 'Yes'
    field(pg, 'existing').fill('No')
    pg.click('.ftrv [data-a="save"]')
    assert pg.evaluate(f"[preview[{j}].existing, preview[{j}].flags.length]") == [False, 0]
