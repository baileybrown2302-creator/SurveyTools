"""Station / Offset map (beta/lib/stationmap.js): structure-list notes on the map, the filter panel, and the
pick-one list when a tap lands on several markers. Uses the Beta sample project (made-up data)."""
from conftest import open_beta_with_sample

P = 'beta_test'


def open_map(pg):
    open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length >= 1", timeout=15000)


def test_structure_station_text_parses(new_page):
    pg = new_page(); open_beta_with_sample(pg)
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_function("typeof FTMap !== 'undefined' && !!FTMap.structParse")
    parse = lambda t: pg.evaluate('t => FTMap.structParse(t)', t)
    r = parse("'S1' 10+00 TO 'S1' 15+50 RT")
    assert r['label'] == 'S1' and r['range'] and [p['sta'] for p in r['pts']] == [1000, 1550]
    r = parse("'S1' 13+20, 60' LT TO 60' RT")
    assert r['range'] and [(p['sta'], p['off']) for p in r['pts']] == [(1320, -60), (1320, 60)]
    r = parse('\u201cLE\u201d 99+45.50 to \u201cLE\u201d 106+76')
    assert r['label'] == 'LE' and [p['sta'] for p in r['pts']] == [9945.5, 10676]
    r = parse("'S1' 12+40 RT")
    assert not r['range'] and r['pts'][0]['sta'] == 1240 and r['pts'][0]['side'] == 'RT' and r['pts'][0].get('off') is None
    r = parse("STA 20+10 LT AND RT")
    assert r['label'] == '' and r['pts'][0]['side'] == 'LT & RT'
    r = parse("'S1' 5+00 RT 12'")
    assert r['pts'][0]['off'] == 12
    assert parse('VARIOUS LOCATIONS') is None


def test_structure_notes_on_map_and_filter(new_page):
    pg = new_page(); open_map(pg)
    # sample: 4 roadway notes (one is a range: line + one marker) and 2 drainage notes
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 6", timeout=10000)
    pg.click('a[title^="Map filter"]')
    pg.wait_for_selector('.ftmap-filt input[data-id="str"]')
    for top in ('cp', 'sch', 'str'):
        assert pg.locator(f'.ftmap-filt input[data-id="{top}"]').is_checked()
    # drill down: Structure lists → Drainage → its bid items
    pg.click('.ftmap-filt [data-tw="str"]')
    pg.wait_for_selector('.ftmap-filt input[data-id="str/drainage"]')
    pg.uncheck('.ftmap-filt input[data-id="str/drainage"]')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 4")
    assert pg.evaluate("document.querySelector('.ftmap-filt input[data-id=\"str\"]').indeterminate")
    pg.click('.ftmap-filt [data-tw="str/roadway"]')
    pg.uncheck('.ftmap-filt input[data-id="str/roadway/6270110"]')        # signs off: excavation notes stay
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 2")
    # list off, then one bid item on: only that item's notes show
    pg.uncheck('.ftmap-filt input[data-id="str/roadway"]')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 0")
    pg.check('.ftmap-filt input[data-id="str/roadway/6270110"]')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 2")
    # control points off; setting is saved
    pg.uncheck('.ftmap-filt input[data-id="cp"]')
    pg.wait_for_function("document.querySelectorAll('.ftmap-cp:not(.ftmap-sch):not(.ftmap-str)').length === 0")
    pg.wait_for_timeout(300)
    assert 'cp' in pg.evaluate("ftGetSetting('ftStationing').then(s => s.g.mapHide)")
    pg.click('.ftmap-filt [data-all="1"]')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 6 && document.querySelectorAll('.ftmap-cp:not(.ftmap-sch):not(.ftmap-str)').length === 5")
    pg.click('.ftmap-filt .ftf-x')
    assert pg.locator('.ftmap-filt').count() == 0


def test_tap_on_overlapping_markers_lists_them(new_page):
    pg = new_page(); open_map(pg)
    pg.wait_for_function("document.querySelectorAll('.ftmap-sch').length >= 9", timeout=10000)
    # light pole 0101 (11+50, 38' RT) and pull box 01a (11+45, 34' RT) are a few feet apart
    pg.evaluate("""() => { const el = document.querySelector('.ftmap.leaflet-container'), m = FTMap.mapOf(el);
      const it = { sta: 1148, off: 36, align: 'S1' }, w = FTMap.schedWhere(it), r = gridToLL(w.N, w.E);
      m.setView([r.lat, r.lon], 17, { animate: false }); }""")
    pg.wait_for_timeout(400)
    # tap the light pole marker
    pg.evaluate("""() => { const el = document.querySelector('.ftmap.leaflet-container'), m = FTMap.mapOf(el);
      m.eachLayer(l => { if (l._ft && l._ft.title === '0101' && l.getLatLng) l.fire('click', { latlng: l.getLatLng(), containerPoint: m.latLngToContainerPoint(l.getLatLng()) }); }); }""")
    pg.wait_for_selector('.ftmap-pick button')
    titles = pg.locator('.ftmap-pick .tx b').all_inner_texts()
    assert '0101' in titles and '01a' in titles
    pg.locator('.ftmap-pick button').filter(has=pg.locator('b', has_text='01a').filter(has_not_text='SP')).click()
    pg.wait_for_selector('.leaflet-popup .ftmap-back')
    assert 'Pull box' in pg.inner_text('.leaflet-popup')
    pg.click('.leaflet-popup .ftmap-back')
    pg.wait_for_selector('.ftmap-pick button')
    # zoomed right in they are apart: the tap opens the item straight away
    pg.evaluate("""() => { const el = document.querySelector('.ftmap.leaflet-container'), m = FTMap.mapOf(el); m.closePopup();
      m.eachLayer(l => { if (l._ft && l._ft.title === '0101' && l.getLatLng) m.setView(l.getLatLng(), 22, { animate: false }); }); }""")
    pg.wait_for_timeout(300)
    pg.evaluate("""() => { const el = document.querySelector('.ftmap.leaflet-container'), m = FTMap.mapOf(el);
      m.eachLayer(l => { if (l._ft && l._ft.title === '0101' && l.getLatLng) l.fire('click', { latlng: l.getLatLng(), containerPoint: m.latLngToContainerPoint(l.getLatLng()) }); }); }""")
    pg.wait_for_selector('.leaflet-popup .ftmap-schnav')
    assert pg.locator('.ftmap-pick').count() == 0


def test_structure_note_popup(new_page):
    pg = new_page(); open_map(pg)
    pg.evaluate("""() => { const el = document.querySelector('.ftmap.leaflet-container'), m = FTMap.mapOf(el);
      m.eachLayer(l => { if (l._ft && l._ft.title === 'SHT3-D1' && l.getLatLng) { m.setView(l.getLatLng(), 22, { animate: false });
        l.fire('click', { latlng: l.getLatLng(), containerPoint: m.latLngToContainerPoint(l.getLatLng()) }); } }); }""")
    pg.wait_for_selector('.leaflet-popup .ftmap-stritems')
    t = pg.inner_text('.leaflet-popup')
    assert 'REMOVE AND REPLACE 18-INCH CULVERT' in t and '603 0170' in t and 'Drainage Structure List' in t
    assert pg.locator('.leaflet-popup .ftmap-strnav').count() == 2      # 60' LT to 60' RT: start and end
    pg.locator('.leaflet-popup .ftmap-strnav').first.click()
    pg.wait_for_function("PS().target && PS().target.sta === 1320 && PS().target.off === -60")


def test_structure_offsets_labels_and_project_wide_notes(new_page):
    """Notes are labelled SHT<sheet>-<note>; a pipe written FROM one offset TO another is a line across the road;
    a project-wide note (its stations on two alignments) stays off the map until it is turned on in the filter."""
    pg = new_page(); open_map(pg)
    pg.evaluate(f"""async () => {{ const rec = await ftGetStructureLists('{P}'), dr = rec.lists.find(L => L.kind === 'drainage');
      dr.rows.push({{ id: 'drainage_3', sheet: '3', note: 'D5', county: '', desc: "INSTALL 24-INCH RCP FROM 'S1' 14+00, 30.0' LT TO 'S1' 14+10, 35.0' RT.", sta: "'S1' 14+00", q: {{ '6030170': 66 }} }});
      dr.rows.push({{ id: 'drainage_4', sheet: '3', note: '9', county: '', desc: 'IF SOFT SUBGRADE IS FOUND, PLACE DRAIN ROCK AS DIRECTED.', sta: "'S1' 10+00 TO 'X' 90+00", q: {{ '6030170': 1 }} }});
      await ftSaveStructureLists(rec); }}""")
    pg.reload()
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 7", timeout=15000)   # 6 + the pipe; not the project-wide note
    labels = pg.locator('.ftmap-cplbl').all_inner_texts()
    assert 'SHT3-D5' in labels and 'SHT3-D1' in labels and 'SHT4-D1' in labels and 'SHT3-9' not in labels
    pipe = pg.evaluate("""() => { const m = FTMap.mapOf(document.querySelector('.ftmap.leaflet-container')); let out = null;
      m.eachLayer(l => { if (l._ft && l._ft.title === 'SHT3-D5' && l.getLatLngs) out = l.getLatLngs().length; }); return out; }""")
    assert pipe and pipe >= 2
    w = pg.evaluate("""() => { const r = { sheet: '3', note: 'D5', sta: "'S1' 14+00", desc: "INSTALL 24-INCH RCP FROM 'S1' 14+00, 30.0' LT TO 'S1' 14+10, 35.0' RT." };
      const x = FTMap.structWhere(r); return x.pts.map(p => [p.sta, p.off]); }""")
    assert w == [[1400, -30], [1410, 35]]
    # the filter has the project-wide notes, off; turning them on shows the note
    pg.click('a[title^="Map filter"]')
    pg.click('.ftmap-filt [data-tw="str"]')
    pg.wait_for_selector('.ftmap-filt input[data-id="str/~wide"]')
    assert not pg.locator('.ftmap-filt input[data-id="str/~wide"]').is_checked()
    pg.check('.ftmap-filt input[data-id="str/~wide"]')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 8")
    assert 'SHT3-9' in pg.locator('.ftmap-cplbl').all_inner_texts()
    assert pg.evaluate("ftGetSetting('ftStationing').then(s => s.g.mapWide)") is True
    pg.uncheck('.ftmap-filt input[data-id="str/~wide"]')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length === 7")
