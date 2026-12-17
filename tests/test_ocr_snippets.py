"""Sheet snippets (lib/ocrsnip.js): rows an import isn't sure about show a picture of that part of the source page.
Pages: planset.html, schedules.html, controlpoints.html, bidestimate.html (tested in beta, which mirrors main).
The PDFs in tests/data are MADE UP."""
from conftest import open_beta_with_sample
from test_planset import open_planset, pick_and_read, P as PLAN_P
from test_schedules import open_schedules, import_pdf, TEXT_PDF

# a drawn snippet: right size, real page pixels (dark ink) and the row tint
SNIP_STATS = """el => { const c = el.querySelector('canvas'); if (!c) return null;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0, tint = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i] + d[i + 1] + d[i + 2] < 200) dark++; if (d[i] > 230 && d[i + 2] < 200 && d[i + 1] > 180) tint++; }
  return { w: c.width, h: c.height, dark, tint }; }"""


def wait_snip(pg, sel):
    pg.wait_for_function(f"(() => {{ const e = document.querySelector({sel!r}); return e && e.querySelector('canvas'); }})()", timeout=30000)
    s = pg.eval_on_selector(sel, SNIP_STATS)
    assert s['w'] > 200 and s['h'] > 30 and s['dark'] > 50 and s['tint'] > 50, s
    return s


def test_schedule_reader_keeps_row_place_and_marks_doubtful_cells(new_page):
    pg = new_page(); open_schedules(pg)
    r = pg.evaluate("""async url => { const lib = await FTPlans.loadPdfJs(), pdf = await lib.getDocument(url).promise;
      const r = await FTSched.readSheets(pdf, [1], {}); const it = r.items.find(i => i.kind === 'signalpole' && i.itemNo === '01A');
      const s = FTSched.snipOf({ ...it, flags: ['OCR not sure: station, offset'] });
      const c = await FTSnip.render(pdf, s);
      return { src: it.src, s, cw: c.width, ch: c.height }; }""", pg.base + 'tests/data/sample_schedules_scanned.pdf')
    src = r['src']
    assert src['page'] == 1 and src['x1'] > src['x0'] + 100 and 5 < src['y1'] - src['y0'] < 60, src
    assert len(r['s']['marks']) >= 2       # the station cell(s) and the offset cell are outlined
    assert r['cw'] > 200 and r['ch'] > 30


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
