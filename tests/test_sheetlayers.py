"""Plan sheets as map layers (lib/sheetlayers.js, Beta Station / Offset map).
A made-up plan set is drawn in the page with jsPDF along the Beta sample alignment: sheets are placed from their
station labels, cut at the match line, grouped by sheet type, and profile / typical-section pages are left out."""
from conftest import open_beta_with_sample

P = 'beta_test'

# Draw a 4-page plan set. Each sheet has a known page → ground placement (scale ft/pt, turn, centre station): the
# alignment line, a tick mark every 100 ft with its label beside it ("11+00" on the roadway sheet, a bare "11" on drainage).
MAKE_PDF = r"""async () => {
  await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'lib/jspdf.umd.min.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  const al = aligns.find(a => a.poly), W = 1224, H = 792;
  const doc = new jspdf.jsPDF({ unit: 'pt', format: [W, H], orientation: 'landscape' });
  const truth = [];
  const sheet = (title, sheetNo, s, deg, centreSta, from, to, extra, bare) => {
    const r = deg * Math.PI / 180, c = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, centreSta).internal, 0);
    // page → ground: E = a x + b y + tx, N = b x − a y + ty  (a = s cos, b = s sin)
    const a = s * Math.cos(r), b = s * Math.sin(r), T = { a, b, tx: c.x - a * W / 2 - b * H / 2, ty: c.y - b * W / 2 + a * H / 2 };
    truth.push(T);
    doc.setFontSize(9);
    for (let i = 0; i < 30; i++) doc.text('NOTE ' + i + ' CONSTRUCT PER PLANS', 40, 40 + i * 11);
    doc.setFontSize(9);
    doc.setFontSize(10);
    // tick mark square to the line at each station, the label beside it along the line ("11+00", or a bare "11")
    for (let k = from; k <= to; k += 100) {
      const at = d => { const g = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, k).internal + d, 0); return FTSheets.inverse(T, g.x, g.y); };
      const p = at(0), a1 = at(-1), b1 = at(1), L = Math.hypot(b1.x - a1.x, b1.y - a1.y), ux = (b1.x - a1.x) / L, uy = (b1.y - a1.y) / L, nx = -uy, ny = ux;
      doc.setLineWidth(0.5); doc.line(p.x - nx * 4, p.y - ny * 4, p.x + nx * 4, p.y + ny * 4);
      const str = bare ? String(Math.floor(k / 100)) : Math.floor(k / 100) + '+00', w = doc.getTextWidth(str);
      const cx = p.x + nx * 11, cy = p.y + ny * 11, sx = cx - ux * w / 2 - nx * 3.5, sy = cy - uy * w / 2 - ny * 3.5;
      doc.text(str, sx, sy, { angle: -Math.atan2(uy, ux) * 180 / Math.PI });
    }
    doc.setLineWidth(0.8);
    for (let k = from - 50; k < to + 50; k += 10) {
      const g0 = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, k).internal, 0), g1 = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, k + 10).internal, 0);
      const p0 = FTSheets.inverse(T, g0.x, g0.y), p1 = FTSheets.inverse(T, g1.x, g1.y); doc.line(p0.x, p0.y, p1.x, p1.y);
    }
    if (extra) extra(T);
    // the sheet border
    doc.setLineWidth(1.5); doc.line(30, 20, W - 30, 20); doc.line(W - 30, 20, W - 30, H - 20); doc.line(W - 30, H - 20, 30, H - 20); doc.line(30, H - 20, 30, 20);
    doc.setFontSize(14); doc.text(title, W - 260, H - 40);
    doc.setFontSize(8); doc.text('SHEET NO.', W - 70, H - 70); doc.setFontSize(12); doc.text(sheetNo, W - 66, H - 52);
  };
  // p1 Roadway 10+00 … 18+00, match line at 18+00 (written beside the line)
  sheet('ROADWAY PLAN', 'R-1', 0.5, 20, 1400, 1000, 1700, T => {
    const g = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, 1700).internal, 30), p = FTSheets.inverse(T, g.x, g.y);
    doc.setFontSize(9); doc.text('MATCH LINE STA 17+00', p.x, p.y);
    // a note that says MATCH is not a sheet edge
    const g2 = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, 1400).internal, 40), p2 = FTSheets.inverse(T, g2.x, g2.y);
    doc.text('MATCH AT SAWCUT 14+00', p2.x, p2.y);
  });
  doc.addPage([W, H], 'landscape');
  sheet('DRAINAGE PLAN', 'D-1', 0.8, -35, 1700, 1100, 2400, null, true);
  doc.addPage([W, H], 'landscape');
  sheet('TYPICAL SECTIONS', 'TS-1', 0.5, 0, 1500, 1000, 1500);
  doc.addPage([W, H], 'landscape');
  doc.setFontSize(9); for (let i = 0; i < 30; i++) doc.text('LIGHTING NOTE ' + i, 40, 40 + i * 11);
  doc.setFontSize(14); doc.text('LIGHTING PLAN', W - 260, H - 40);
  window._truth = truth;
  window._pdfBytes = new Uint8Array(doc.output('arraybuffer'));
  return truth.length;
}"""


def open_map(pg):
    open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_function("typeof FTSheets !== 'undefined' && document.querySelector('a[title=\"Plan sheets on the map\"]') && aligns.some(a => a.poly)", timeout=15000)
    pg.evaluate(MAKE_PDF)


def test_labels_and_types(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_function("typeof FTSheets !== 'undefined'")
    v = lambda t: pg.evaluate('t => FTSheets.staValue(t)', t)
    assert v('105+00')['v'] == 10500 and v('STA 105+50.25')['v'] == 10550.25 and v('1+250')['metric']
    assert v('4520') is None and v('NOTE 5') is None
    ty = lambda t, n='': pg.evaluate('([t, n]) => FTSheets.sheetType(t, n)', [t, n])
    assert ty('ROADWAY PLAN') == 'roadway' and ty('DRAINAGE PLAN') == 'drainage' and ty('STREET LIGHTING PLAN') == 'sli'
    assert ty('SITE PREPARATION PLAN') == 'siteprep' and ty('', 'LT3') == 'sli' and ty('SHEET') == 'other'
    assert ty('TYPICAL SECTIONS') is None and ty('PROFILE') is None and ty('CROSS SECTIONS') is None
    assert ty('PLAN AND PROFILE') == 'roadway'


def test_sheets_placed_cut_and_layered(new_page):
    pg = new_page(width=1280, height=900); open_map(pg)
    found = pg.evaluate("""async () => { const pdf = await FTSheets.openPdf(window._pdfBytes); window._pdf = pdf;
      return (await FTSheets.scanPdf(pdf)).map(r => ({ page: r.page, placed: r.placed, type: r.type, sheetNo: r.sheetNo, why: r.why || '', T: r.fit && r.fit.T, n: r.fit && r.fit.n, matchSta: r.fit && r.fit.matchSta, W: r.W, H: r.H })); }""")
    by = {r['page']: r for r in found}
    assert by[1]['placed'] and by[1]['type'] == 'roadway' and by[1]['sheetNo'] == 'R-1' and by[1]['n'] >= 5
    assert by[2]['placed'] and by[2]['type'] == 'drainage' and by[2]['sheetNo'] == 'D-1'
    assert not by[3]['placed'] and 'section' in by[3]['why']           # typical sections are left out
    assert not by[4]['placed'] and by[4]['why'] == 'no station labels'
    assert by[1]['matchSta'] == [1700]
    # placement within ~1.5 ft of the drawn one at the sheet corners
    truth = pg.evaluate('window._truth')
    for k, page in ((0, 1), (1, 2)):
        T, F = truth[k], by[page]['T']
        for x, y in ((0, 0), (1224, 0), (0, 792), (1224, 792)):
            e1, n1 = T['a'] * x + T['b'] * y + T['tx'], T['b'] * x - T['a'] * y + T['ty']
            e2, n2 = F['a'] * x + F['b'] * y + F['tx'], F['b'] * x - F['a'] * y + F['ty']
            assert ((e1 - e2) ** 2 + (n1 - n2) ** 2) ** 0.5 < 1.5, (page, x, y)
    # save the placed sheets: pictures stored, drawn on the map, roadway cut at 17+00
    n = pg.evaluate("""async () => { const list = (await FTSheets.scanPdf(window._pdf)).filter(r => r.placed);
      return FTSheets.addSheets(window._pdf, list, { file: 'sample.pdf', px: 1200 }); }""")
    assert n == 2
    rec = pg.evaluate("FTSheets.load(G.projId, true).then(r => r.sheets.map(s => ({ id: s.id, type: s.type, clip: s.clip.length, pts: s.clip, area: Math.abs(s.clip.reduce((t, p, i, a) => { const q = a[(i + 1) % a.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2) })))")
    assert sorted(r['type'] for r in rec) == ['drainage', 'roadway']
    road = next(r for r in rec if r['type'] == 'roadway')
    assert 0.2 < road['area'] / (1224 * 792) < 0.95                                       # cut at the match line (17+00)
    # the border and the paper outside it are trimmed off ("MATCH AT SAWCUT" is a note, not a cut)
    drain = next(r for r in rec if r['type'] == 'drainage')
    assert sorted(drain['pts']) == [[32.5, 22.5], [32.5, 769.5], [1191.5, 22.5], [1191.5, 769.5]], drain['pts']
    assert all(32 <= x <= 1192 and 22 <= y <= 770 for x, y in road['pts'])
    assert pg.evaluate("Promise.all(FTSheets.state().sheets.map(s => ftGetSetting('ftSheetImg:' + s.id))).then(b => b.every(x => x instanceof Blob && x.size > 1000))")
    pg.wait_for_function("document.querySelectorAll('.leaflet-ftsheets-pane img.ftsheet-img').length === 2", timeout=10000)
    # the panel: one row per sheet type; turning Drainage off leaves one sheet
    pg.click('a[title="Plan sheets on the map"]')
    pg.wait_for_selector('.ftsheet-pn input[data-type="drainage"]')
    assert pg.locator('.ftsheet-pn .ftsheet-type').count() == 2
    pg.uncheck('.ftsheet-pn input[data-type="drainage"]')
    pg.wait_for_function("document.querySelectorAll('.leaflet-ftsheets-pane img.ftsheet-img').length === 1")
    # see-through slider changes the roadway picture
    pg.locator('.ftsheet-pn input[data-op="roadway"]').fill('0.4')
    pg.wait_for_function("document.querySelector('.leaflet-ftsheets-pane img.ftsheet-img').style.opacity === '0.4'")
    # each layer opens to its sheets, each with its own switch
    rid, did = road['id'], next(r for r in rec if r['type'] == 'drainage')['id']
    IMGS = "document.querySelectorAll('.leaflet-ftsheets-pane img.ftsheet-img').length"
    pg.click('.ftsheet-pn [data-open="roadway"]')
    pg.uncheck(f'.ftsheet-pn input[data-sh="{rid}"]')
    pg.wait_for_function(IMGS + " === 0")
    assert not pg.locator('.ftsheet-pn input[data-type="roadway"]').is_checked()
    pg.check(f'.ftsheet-pn input[data-sh="{rid}"]')
    pg.wait_for_function(IMGS + " === 1")
    # the drainage sheet moved into Roadway: turning one of its 2 sheets off leaves the layer partly on
    pg.check('.ftsheet-pn input[data-type="drainage"]')
    pg.click('.ftsheet-pn [data-open="drainage"]')
    pg.select_option(f'.ftsheet-pn select[data-ty="{did}"]', 'roadway')
    pg.wait_for_function(IMGS + " === 2")
    pg.uncheck(f'.ftsheet-pn input[data-sh="{did}"]')
    pg.wait_for_function(IMGS + " === 1")
    assert pg.evaluate("document.querySelector('.ftsheet-pn input[data-type=\"roadway\"]').indeterminate")
    assert '1 of 2' in pg.inner_text('.ftsheet-pn .ftsheet-type')
    # zoom to the sheet: its picture loads
    pg.click(f'.ftsheet-pn [data-zoom="{rid}"]')
    pg.wait_for_function("[...document.querySelectorAll('.leaflet-ftsheets-pane img.ftsheet-img')].some(i => (i.getAttribute('src') || '').startsWith('blob:'))", timeout=10000)
    # adjust: one step east moves the sheet 1 ft and is saved
    pg.click(f'.ftsheet-pn [data-adj="{rid}"]')
    pg.wait_for_selector('.ftsheet-adj')
    pg.click('.ftsheet-adj [data-m="1,0"]')
    pg.click('.ftsheet-adj [data-done]')
    pg.wait_for_timeout(300)
    adj = pg.evaluate(f"ftGetSetting('ftSheetLayers:' + G.projId).then(r => r.sheets.find(s => s.id === '{rid}').adj)")
    assert adj['dE'] == 1 and adj['dN'] == 0
    # settings kept after a reload
    pg.reload()
    pg.wait_for_function("typeof FTSheets !== 'undefined' && document.querySelectorAll('.leaflet-ftsheets-pane img.ftsheet-img').length === 1", timeout=15000)


def test_station_equation_side_from_page_order(new_page):
    # sheet 5's labels fit on both sides of a station equation: the place next to sheets 4 and 6 wins
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_function("typeof FTSheets !== 'undefined'")
    r = pg.evaluate("""() => {
      const f = mid => ({ alignId: 'A', midInt: mid });
      const out = [{ page: 1, sheetNo: '4', placed: true, fit: f(1000) }, { page: 2, sheetNo: '5', placed: true, fit: f(31100), alts: [f(1100)] },
        { page: 3, sheetNo: '6', placed: true, fit: f(1200) }, { page: 9, sheetNo: 'ST1', placed: true, fit: f(31000), alts: [f(1000)] },
        { page: 10, sheetNo: 'ST2', placed: true, fit: f(31100) }];
      return FTSheets.pageOrder(out).map(r => r.fit.midInt + (r.byOrder ? '*' : '') + (r.others ? '/' + r.others.map(o => o.midInt).join(',') : '')); }""")
    # the other place is kept, so the sheet can be moved there by hand
    assert r == ['1000', '1100*/31100', '1200', '31000/1000', '31100']
    # a lone sheet (no other sheet of its series on the line) goes next to the sheets its notes name ("SEE SHEET 6")
    r = pg.evaluate("""() => {
      const T = (E) => ({ a: 1, b: 0, tx: E, ty: 0 }), f = (mid, E) => ({ alignId: 'A', midInt: mid, T: T(E) });
      const out = [{ page: 1, sheetNo: '4', placed: true, fit: f(1000, 0), W: 100, H: 100 }, { page: 2, sheetNo: '6', placed: true, fit: f(31000, 9000), W: 100, H: 100 },
        { page: 5, sheetNo: 'D1', placed: true, fit: f(1000, 0), alts: [f(31000, 9000)], refs: ['6'], W: 100, H: 100 }];
      return FTSheets.pageOrder(out).map(r => r.fit.midInt + (r.byOrder ? '*' : '')); }""")
    assert r == ['1000', '31000', '31000*']


# A scanned sheet (a picture only, no text) with two strips on straight parts of the sample line: the top strip
# labelled 13, 14, 15, the bottom one only "20".
SCANNED = r"""async () => {
  await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'lib/jspdf.umd.min.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  const al = aligns.find(a => a.poly), W = 1224, H = 792, sc = 40 / 72, truth = [];   // 1" = 40'
  const doc = new jspdf.jsPDF({ unit: 'pt', format: [W, H], orientation: 'landscape' });
  const strip = (cy, from, to, labels) => {
    // the strip's line runs left to right across the page through (W/2, cy), at the centre station
    const mid = (from + to) / 2, I = FTAlign.resolveSta(al, mid).internal, c = FTAlign.pointAt(al.poly, I, 0), c1 = FTAlign.pointAt(al.poly, I + 1, 0), r = Math.atan2(c1.y - c.y, c1.x - c.x);
    const a = sc * Math.cos(r), b = sc * Math.sin(r), T = { a, b, tx: c.x - a * W / 2 - b * cy, ty: c.y - b * W / 2 + a * cy };
    truth.push(T);
    doc.setLineWidth(1);
    for (let k = from - 40; k < to + 40; k += 10) {
      const g0 = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, k).internal, 0), g1 = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, k + 10).internal, 0);
      const p0 = FTSheets.inverse(T, g0.x, g0.y), p1 = FTSheets.inverse(T, g1.x, g1.y); doc.line(p0.x, p0.y, p1.x, p1.y);
    }
    doc.setFontSize(13);
    for (let k = Math.ceil(from / 100) * 100; k <= to; k += 100) {
      const g = FTAlign.pointAt(al.poly, FTAlign.resolveSta(al, k).internal, 0), p = FTSheets.inverse(T, g.x, g.y);
      doc.setLineWidth(1.2); doc.line(p.x, p.y, p.x, p.y - 9);
      if (labels.includes(k)) { const s = String(k / 100); doc.text(s, p.x - doc.getTextWidth(s) / 2, p.y + 17); }
    }
  };
  strip(230, 1300, 1600, [1300, 1400, 1500]);
  strip(560, 1900, 2150, [2000]);
  doc.setLineWidth(1.5); doc.line(30, 20, W - 30, 20); doc.line(W - 30, 20, W - 30, H - 20); doc.line(W - 30, H - 20, 30, H - 20); doc.line(30, H - 20, 30, 20);
  doc.line(30, 400, W - 30, 400);
  doc.setFontSize(10);
  for (let i = 0; i < 8; i++) { doc.text('NOTE ' + (i + 1) + ' CONSTRUCT DITCH PER PLANS', 60, 300 + i * 12); doc.text('NOTE ' + (i + 9) + ' PLACE RIPRAP PER PLANS', 60, 630 + i * 12); }
  doc.setFontSize(16); doc.text('DRAINAGE PLAN', W - 260, H - 40);
  // scan it: draw the page to a picture and make a PDF of only that picture
  const pdf = await FTSheets.openPdf(new Uint8Array(doc.output('arraybuffer'))), page = await pdf.getPage(1), vp = page.getViewport({ scale: 2 });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const scan = new jspdf.jsPDF({ unit: 'pt', format: [W, H], orientation: 'landscape' });
  scan.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, W, H);
  window._truth = truth;
  window._scanBytes = new Uint8Array(scan.output('arraybuffer'));
}"""


def test_scanned_sheet_with_two_strips(new_page):
    pg = new_page(width=1280, height=900); open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_function("typeof FTSheets !== 'undefined' && aligns.some(a => a.poly)", timeout=15000)
    pg.evaluate(SCANNED)
    found = pg.evaluate("""async () => { const pdf = await FTSheets.openPdf(window._scanBytes); window._pdf = pdf;
      return (await FTSheets.scanPdf(pdf)).map(r => ({ page: r.page, part: r.part, placed: r.placed, scanned: r.scanned, why: r.why || '', type: r.type, T: r.fit && r.fit.T, frame: r.frame, keep: r.keep })); }""")
    assert len(found) == 2, [(r['why'], r['type'], r['frame']) for r in found]
    one, two = found
    assert one['scanned'] and one['placed'] and two['placed'] and (one['part'], two['part']) == (1, 2), found
    assert one['type'] == 'drainage'
    truth = pg.evaluate('window._truth')
    for k, r, ys in ((0, one, (60, 380)), (1, two, (420, 740))):
        T, F = truth[k], r['T']
        for x in (60, 1164):
            for y in ys:
                e1, n1 = T['a'] * x + T['b'] * y + T['tx'], T['b'] * x - T['a'] * y + T['ty']
                e2, n2 = F['a'] * x + F['b'] * y + F['tx'], F['b'] * x - F['a'] * y + F['ty']
                assert ((e1 - e2) ** 2 + (n1 - n2) ** 2) ** 0.5 < 4, (k, x, y, F, T)
    # the border is found in the picture, and the strips are split between them
    assert all(abs(a - b) < 3 for a, b in zip(one['frame'], [30, 20, 1194, 772])), one['frame']
    assert one['keep'][0]['ny'] < -0.9 and two['keep'][0]['ny'] > 0.9 and 330 < one['keep'][0]['y'] < 470
    # both strips saved as sheets of the page, each cut to its half
    n = pg.evaluate("""async () => { const list = (await FTSheets.scanPdf(window._pdf)).filter(r => r.placed);
      return FTSheets.addSheets(window._pdf, list, { file: 'scan.pdf', px: 1200 }); }""")
    assert n == 2
    clips = pg.evaluate("FTSheets.load(G.projId, true).then(r => r.sheets.map(s => [s.part, Math.min(...s.clip.map(p => p[1])), Math.max(...s.clip.map(p => p[1]))]))")
    by = {c[0]: c for c in clips}
    assert by[1][1] < 30 and 330 < by[1][2] < 470 and 330 < by[2][1] < 470 and by[2][2] > 760, clips
