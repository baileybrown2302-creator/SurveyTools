"""Sheet snippets (lib/ocrsnip.js): rows an import isn't sure about show a picture of that part of the source page.
Pages: planset.html, schedules.html, controlpoints.html, bidestimate.html (tested in beta, which mirrors main).
The PDFs in tests/data are MADE UP."""
from conftest import open_beta_with_sample
from test_planset import open_planset, pick_and_read, P as PLAN_P
from test_schedules import open_schedules, import_pdf, TEXT_PDF, SCAN_PDF

# a drawn snippet: right size, real page pixels (dark ink) and the row tint
SNIP_STATS = """el => { const im = el.querySelector('img'); if (!im) return null;
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0);
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0, tint = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i] + d[i + 1] + d[i + 2] < 200) dark++; if (d[i] > 230 && d[i] - d[i + 2] > 30 && d[i + 1] > 180) tint++; }
  return { w: c.width, h: c.height, dark, tint }; }"""


def wait_snip(pg, sel):
    pg.wait_for_function(f"(() => {{ const e = document.querySelector({sel!r}); const i = e && e.querySelector('img'); return i && i.complete && i.naturalWidth > 0; }})()", timeout=30000)
    s = pg.eval_on_selector(sel, SNIP_STATS)
    assert s['w'] > 200 and s['h'] > 30 and s['dark'] > 50 and s['tint'] > 50, s
    return s


def test_schedule_reader_keeps_row_place_and_marks_doubtful_cells(new_page):
    pg = new_page(); open_schedules(pg)
    r = pg.evaluate("""async url => { const lib = await FTPlans.loadPdfJs(), pdf = await lib.getDocument(url).promise;
      const r = await FTSched.readSheets(pdf, [1], {}); const it = r.items.find(i => i.kind === 'signalpole' && i.itemNo === '01A');
      const s = FTSched.snipOf({ ...it, flags: ['OCR not sure: station, offset'] });
      const c = await FTSnip.render(pdf, s);
      return { src: it.src, s, cw: c.w, ch: c.h, url: c.url.slice(0, 5) }; }""", pg.base + 'tests/data/sample_schedules_scanned.pdf')
    src = r['src']
    assert src['page'] == 1 and src['x1'] > src['x0'] + 100 and 5 < src['y1'] - src['y0'] < 60, src
    assert len(r['s']['marks']) >= 2       # the station cell(s) and the offset cell are outlined
    assert r['cw'] > 200 and r['ch'] > 30 and r['url'] == 'blob:'


def test_schedules_preview_shows_sheet_under_rows_to_check(new_page):
    pg = new_page(); open_schedules(pg)
    import_pdf(pg, TEXT_PDF, '1')
    # make sure a row needs a check, whatever OCR read this time
    i = pg.evaluate("preview.findIndex(i => !['head', 'conduit', 'loop'].includes(i.kind) && i.src)")
    pg.evaluate(f"preview[{i}].flags.push('station read uncertain'); preview[{i}]._snip = true; $('pvSnipTog').innerHTML = FTSnip.toggleHtml(); renderPreview()")
    assert pg.locator('#pvSnipTog input.ftsnip-cb').is_checked()
    wait_snip(pg, '#pvTable .ftsnip')
    # fixing the value keeps the picture (it was a row to check) until the import is saved
    pg.evaluate(f"pvEdit({i}, 'sta', '20+50')")
    wait_snip(pg, '#pvTable .ftsnip')
    # the option hides them and is remembered
    pg.locator('#pvSnipTog input.ftsnip-cb').uncheck()
    assert not pg.locator('#pvTable .ftsnip').first.is_visible()
    assert pg.evaluate("localStorage.getItem('ft_snips')") == '0'
    pg.reload(); pg.wait_for_selector('#mainArea:not(.hidden)')
    assert pg.evaluate("FTSnip.on()") is False
    pg.evaluate("FTSnip.set(true)")


def test_plan_set_import_shows_sheet_for_points_and_items_to_check(new_page):
    pg = new_page(); open_planset(pg)
    pick_and_read(pg)
    assert 'Show the plan sheet' not in pg.inner_text('#results')     # everything on the sample reads cleanly
    assert all(p['_src'] and p['_src']['page'] in (2, 3) for p in pg.evaluate("res.points.map(p => ({ _src: p._src }))"))
    pg.evaluate("res.points[1]._check = { status: 'mismatch' }; res.items.find(i => i.kind === 'pullbox').flags.push('offset unreadable'); renderResults()")
    assert 'Show the plan sheet under each row to check' in pg.inner_text('#results')
    assert pg.locator('#results tr.ftsnip-tr').count() >= 2
    wait_snip(pg, '#results tr.ftsnip-tr .ftsnip')
    # saving still stores plain records
    pg.click('#saveBtn')
    pg.wait_for_selector('#step4:not(.hidden)')
    pts = pg.evaluate(f"ftGetControlPointsByProject('{PLAN_P}')")
    assert pts and all('_src' not in p and 'src' not in p for p in pts)
    items = pg.evaluate(f"ftGetScheduleItems('{PLAN_P}')")
    assert items and all('src' not in i for i in items)


def test_aeb_review_and_correct_dialog_show_the_pdf(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/bidestimate.html')
    pg.wait_for_load_state('networkidle')
    # a made-up review: one item that doesn't add up, placed on page 5 of the sample plan set
    pg.evaluate("""async url => { const lib = await loadPdfJs(); pendingPdf = await lib.getDocument(url).promise;
      const it = { id: 'x1', bidItem: '2020100', description: 'REMOVAL OF STRUCTURES', unitMeas: 'LS', quantity: 1, unitPrice: 500, itemCost: 900, check: 'mismatch', importFlag: 'Doesn\\u2019t add up',
        src: lineBox({ page: 5, y: 120, items: [{ str: 'x', x0: 60, x1: 500, h: 8 }] }) };
      const ok = { id: 'x2', bidItem: '2020200', description: 'OK ITEM', unitMeas: 'EACH', quantity: 2, unitPrice: 5, itemCost: 10, check: 'ok', src: it.src };
      pendingImport = { contractNo: '9999', breakouts: [{ no: '01', items: [it, ok], itemSum: 910 }], warnings: [], usedOCR: true };
      showImportReview(pendingImport); }""", pg.base + 'tests/data/sample_planset.pdf')
    assert 'Show the PDF under each item to check' in pg.inner_text('#ir_checks')
    assert pg.locator('#ir_checks .ftsnip').count() == 1      # only the item to check
    wait_snip(pg, '#ir_checks .ftsnip')
    # the correct-item dialog shows it even with the option off
    pg.evaluate("FTSnip.set(false); editImportItem(0, 0)")
    wait_snip(pg, '#im_snip .ftsnip')
    assert pg.locator('#im_snip .ftsnip').is_visible()
    pg.evaluate("closeItemModal(); FTSnip.set(true)")
    assert pg.inner_html('#im_snip') == ''


def test_control_points_plan_import_keeps_row_place(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/controlpoints.html')
    pg.wait_for_load_state('networkidle')
    pg.evaluate("openImportModal()")
    r = pg.evaluate("""async url => { const lib = await FTPlans.loadPdfJs(); _pdfDoc = await lib.getDocument(url).promise;
      const res = await FTPlans.readPages(_pdfDoc, [2, 3]); const pts = res.points.map(planPointToRecord);
      pts[0]._check = { status: 'mismatch' }; _parsedPoints = pts; showPreview(pts);
      return pts.map(p => p._src); }""", pg.base + 'tests/data/sample_planset.pdf')
    assert len(r) == 4 and all(s and s['page'] == 2 for s in r)
    wait_snip(pg, '#previewBody .ftsnip')


# ── Memory on big scanned sets (phones reloaded the page part-way through) ──

def test_big_sheets_are_drawn_within_the_pixel_budget(new_page):
    pg = new_page(); pg.goto(pg.base + 'planset.html'); pg.wait_for_load_state('networkidle')
    fake = "w => ({ getViewport: () => ({ width: w, height: w * 0.647 }) })"
    full = pg.evaluate(f"FTPlans.fitScale(({fake})(2448), 3.6)")     # 22x34 sheet
    half = pg.evaluate(f"FTPlans.fitScale(({fake})(1224), 3.6)")     # 11x17 sheet keeps the OCR scale
    assert half == 3.6 and 2.3 < full < 3.6
    assert (2448 * full) * (2448 * 0.647 * full) <= 24e6 + 1


def test_ocr_search_continues_after_a_reload(new_page):
    import os
    from test_planset import open_planset
    size = os.path.getsize(SCAN_PDF)
    pg = new_page(); open_planset(pg)
    # what a search that died at page 3 of 3 left behind: page 1 found
    pg.evaluate(f"""ftSetSetting('ftPlanSetOcr', {{ key: ['sample_schedules_scanned.pdf', {size}, 3].join('|'), next: 3,
      lc: [], sch: [{{ page: 1, sheet: '', schedule: 'Signal', tables: [] }}], at: Date.now() }})""")
    pg.set_input_files('#pdfInput', SCAN_PDF)
    pg.wait_for_function("/stopped at page 3/.test(document.getElementById('scanStatus').textContent)", timeout=60000)
    assert pg.inner_text('#ocrSearchBtn') == 'Continue OCR search from page 3'
    assert pg.input_value('#schPages') == '1'
    pg.click('#ocrSearchBtn')
    pg.wait_for_function("/Found/.test(document.getElementById('scanStatus').textContent)", timeout=120000)
    assert pg.input_value('#schPages') == '1, 3'
    sv = pg.evaluate("ftGetSetting('ftPlanSetOcr', null)")
    assert sv['next'] == 4 and [x['page'] for x in sv['sch']] == [1, 3]
    # picking it again later lists what was found, with no search
    pg.evaluate("startOver(true)")
    pg.set_input_files('#pdfInput', SCAN_PDF)
    pg.wait_for_function("/earlier OCR search/.test(document.getElementById('scanStatus').textContent)", timeout=60000)
    assert pg.input_value('#schPages') == '1, 3'


def test_page_that_crashed_twice_is_skipped_and_last_stop_shown(new_page):
    import os
    from test_planset import open_planset
    key = f"sample_schedules_scanned.pdf|{os.path.getsize(SCAN_PDF)}|3"
    pg = new_page(); open_planset(pg)
    # died twice while on page 2; the status line at that moment was left behind
    pg.evaluate(f"""ftSetSetting('ftPlanSetOcr', {{ key: '{key}', next: 2, cur: {{ page: 2, tries: 2 }}, lc: [], sch: [{{ page: 1, sheet: '', schedule: 'Signal', tables: [] }}], at: Date.now() }})""")
    pg.evaluate(f"""localStorage.setItem('ft_planset_crumb', JSON.stringify({{ key: '{key}', t: 'Searching scanned pages\\u2026 2 of 3', at: Date.now() }}))""")
    pg.set_input_files('#pdfInput', SCAN_PDF)
    pg.wait_for_function("/stopped at page 2/.test(document.getElementById('scanStatus').textContent)", timeout=60000)
    assert 'ran out of memory twice' in pg.inner_text('#scanStatus')
    assert 'Searching scanned pages' in pg.inner_text('#lastStop') and pg.is_visible('#lastStop')
    pg.click('#ocrSearchBtn')
    pg.wait_for_function("/Skipped page 2/.test(document.getElementById('scanStatus').textContent)", timeout=120000)
    assert pg.input_value('#schPages') == '1, 3'
    assert pg.evaluate("localStorage.getItem('ft_planset_crumb')") is None     # cleared when it finished


def test_check_dialog_picture_zooms(new_page):
    pg = new_page(width=1280, height=900); pg.goto(pg.base + 'planset.html'); pg.wait_for_load_state('networkidle')
    pg.evaluate("""async url => { const lib = await FTPlans.loadPdfJs(); const pdf = await lib.getDocument(url).promise;
      FTSnip.review({ title: 'Check', list: [{ label: 'Row', pdf, src: { page: 2, x0: 60, x1: 500, y0: 120, y1: 130 }, fields: [{ k: 'a', label: 'A', value: '1' }] }], save: () => true }); }""",
        pg.base + 'tests/data/sample_planset.pdf')
    sel = '.ftrv .ftsnip-zoom'
    wait_snip(pg, sel)
    size = lambda: pg.eval_on_selector(sel + ' img', 'i => i.getBoundingClientRect().width')
    w0 = size()
    assert 'Scroll or double-click the picture to zoom' in pg.inner_text('.ftrv')
    # mouse wheel over the picture zooms in (and not the dialog)
    box = pg.locator(sel + ' .ftsnip-img').bounding_box()
    pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    for _ in range(4):
        pg.mouse.wheel(0, -100)
    pg.wait_for_timeout(200)
    assert size() > w0 * 1.5
    assert pg.inner_text(sel + ' [data-z="0"]') != '1\u00d7'
    # 1x button goes back, + zooms in, - zooms out
    pg.click(sel + ' [data-z="0"]'); assert abs(size() - w0) < 1
    pg.click(sel + ' [data-z="1"]'); assert abs(size() - w0 * 1.5) < 2
    pg.click(sel + ' [data-z="-1"]'); assert abs(size() - w0) < 1
    # double-click zooms in; the drawing is sharper than the inline previews
    pg.dblclick(sel + ' .ftsnip-img'); assert abs(size() - w0 * 2.5) < 2
    nat = pg.eval_on_selector(sel + ' img', 'i => i.naturalWidth')
    assert nat >= w0 * 3
    assert pg.locator('.ftrv').is_visible()     # buttons didn't close the dialog
