"""Plan Set Import (beta/planset.html): one plan PDF -> control points, alignments, grid factor and schedule items.
tests/data/sample_planset.pdf is MADE UP (tools/make_planset_sample.py): title sheet, Location Control sheet
(4 control points on "S1"), Project Alignment sheet ("S1"), a plan sheet, then the three sample schedule sheets."""
import os
from conftest import DATA, open_beta_with_sample

PDF = os.path.join(DATA, 'sample_planset.pdf')
P = 'plan_test'


def open_planset(pg, width=430):
    open_beta_with_sample(pg)
    pg.evaluate(f"ftSaveProject({{ id: '{P}', name: 'Plan set test', contractNumber: '3999', created: Date.now() }})")
    pg.goto(pg.base + f'beta/planset.html?project={P}')
    pg.wait_for_function(f"document.getElementById('projSel').value === '{P}'")


def pick_and_read(pg):
    pg.set_input_files('#pdfInput', PDF)
    pg.wait_for_function("!document.getElementById('readBtn').disabled && /Found/.test(document.getElementById('scanStatus').textContent)", timeout=60000)
    pg.click('#readBtn')
    pg.wait_for_selector('#step3:not(.hidden)', timeout=120000)


def test_finds_every_kind_of_sheet_in_one_pass(new_page):
    pg = new_page(); open_planset(pg)
    pg.set_input_files('#pdfInput', PDF)
    pg.wait_for_function("/Found/.test(document.getElementById('scanStatus').textContent)", timeout=60000)
    assert pg.input_value('#lcPages') == '2-3'
    assert pg.input_value('#schPages') == '5-6'
    # unticking a sheet takes it out of the pages to read
    pg.locator('#schList input[data-p="6"]').uncheck()
    assert pg.input_value('#schPages') == '5'


def test_reads_and_saves_everything(new_page):
    pg = new_page(); open_planset(pg)
    pick_and_read(pg)
    txt = pg.inner_text('#results')
    assert '4 of 4 points' in txt and 'all lengths, bearings & curves check' in txt
    assert 'grid factor 0.9997' in txt
    # "S1" on the schedules is matched to the alignment being imported
    assert pg.evaluate("document.querySelector('#alignMap select').value") == 'new:S1'
    pg.check('#useGf')
    pg.click('#saveBtn')
    pg.wait_for_selector('#step4:not(.hidden)')
    pts = pg.evaluate(f"ftGetControlPointsByProject('{P}')")
    assert sorted(p['name'] for p in pts) == ['CP-101', 'CP-102', 'CP-103', 'CP-104']
    cp = next(p for p in pts if p['name'] == 'CP-102')
    assert abs(cp['northing'] - 14740031.649) < 1e-6 and cp['status'] == 'uncategorized' and '_check' not in cp and '14+80.00' in cp['newStation']
    al = pg.evaluate(f"FTAlign.getForProject('{P}')")
    assert [a['name'] for a in al] == ['S1']
    assert pg.evaluate(f"ftGetSetting('ftStationing', null).then(s => s.p['{P}'].cf)") == 0.9997
    items = pg.evaluate(f"ftGetScheduleItems('{P}')")
    assert len(items) > 20 and all(i['status'] == 'not_started' for i in items)
    assert any(i['kind'] == 'pullbox' and i['itemNo'] == '01e' and i['source']['page'] == 5 for i in items)
    sp = pg.evaluate(f"ftGetScheduleProject('{P}')")
    assert sp['alignMap']['S1'] == al[0]['id'] and sp['imports'][-1]['file'] == 'sample_planset.pdf'
    links = pg.inner_text('#doneLinks')
    assert 'Control Points' in links and 'Schedules' in links and 'Station / Offset' in links


def test_reimport_keeps_existing_work(new_page):
    pg = new_page(); open_planset(pg)
    pick_and_read(pg); pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    # crew marks an item installed and a monument found
    pg.evaluate(f"""(async () => {{
      const it = (await ftGetScheduleItems('{P}')).find(i => i.itemNo === '01e'); it.status = 'installed'; it.note = 'done'; await ftSaveScheduleItem(it);
      const cp = (await ftGetControlPointsByProject('{P}')).find(p => p.name === 'CP-101'); cp.status = 'found'; await ftSaveControlPoint(cp); }})()""")
    n_items = len(pg.evaluate(f"ftGetScheduleItems('{P}')"))
    pg.click('text=Import more PDFs')
    pick_and_read(pg)
    txt = pg.inner_text('#results')
    assert '4 points with the same name are already in the project' in txt
    assert pg.is_disabled('#incPoints')
    assert 'already in the project: plan values are updated' in txt
    pg.click('#saveBtn'); pg.wait_for_selector('#step4:not(.hidden)')
    items = pg.evaluate(f"ftGetScheduleItems('{P}')")
    assert len(items) == n_items
    e = next(i for i in items if i['itemNo'] == '01e')
    assert e['status'] == 'installed' and e['note'] == 'done'
    pts = pg.evaluate(f"ftGetControlPointsByProject('{P}')")
    assert len(pts) == 4 and next(p for p in pts if p['name'] == 'CP-101')['status'] == 'found'
    assert len(pg.evaluate(f"FTAlign.getForProject('{P}')")) == 1     # same-name alignment replaced, not doubled


def test_desktop_layout(new_page):
    pg = new_page(width=1440); open_planset(pg)
    assert pg.evaluate("document.documentElement.classList.contains('ftd')")
    pick_and_read(pg)
    assert pg.locator('#results .card').count() == 4      # points, alignments, schedules, manuals


def test_main_home_and_office_open_it(new_page):
    pg = new_page()
    pg.goto(pg.base + 'index.html')
    pg.click('a[href="planset.html"]')
    pg.wait_for_selector('#pdfInput', state='attached')
    assert pg.evaluate('FT_DB_NAME') == 'FieldToolsDB'
    # Office: the project's "Plan set..." button opens the page with that project picked
    pg = new_page(1440)
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate("ftSaveProject({ id: 'proj_o1', name: 'Office test', contractNumber: '3999', created: '2026-12-01' })")
    pg.goto(pg.base + 'desktop/index.html')
    pg.wait_for_function("document.querySelectorAll('#list tbody tr').length === 1")
    pg.locator('#list tbody tr').first.get_by_role('button', name='Plan set').click()
    pg.wait_for_function("(() => { const d = document.getElementById('frame').contentDocument; return !!(d && d.getElementById('projSel') && d.getElementById('projSel').value === 'proj_o1'); })()", timeout=10000)


DROP_JS = """async ([url, name]) => {
  const blob = await (await fetch(url)).blob(), dt = new DataTransfer();
  dt.items.add(new File([blob], name, { type: name.endsWith('.pdf') ? 'application/pdf' : 'text/plain' }));
  document.body.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
  document.body.dispatchEvent(ev); return ev.defaultPrevented; }"""


def test_drag_and_drop_a_pdf(new_page):
    pg = new_page(width=1280); open_planset(pg)
    # a file that isn't a PDF is refused, and doesn't open in the browser tab
    assert pg.evaluate(DROP_JS, [pg.base + 'tests/data/lois_sample.csv', 'lois_sample.csv'])
    assert 'Drop a PDF' in pg.text_content('#toast')
    assert pg.evaluate(DROP_JS, [pg.base + 'tests/data/sample_planset.pdf', 'sample_planset.pdf'])
    pg.wait_for_function("/Found/.test(document.getElementById('scanStatus').textContent)", timeout=60000)
    assert pg.input_value('#lcPages') == '2-3'
