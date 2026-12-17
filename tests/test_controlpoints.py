"""Control Points: CSV export (status columns only when changed from Uncategorized) and desktop table."""
import csv, io
from conftest import open_beta_with_sample


def test_export_csv(new_page):
    pg = new_page(1440, downloads=True)
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/controlpoints.html'); pg.wait_for_timeout(1200)
    pg.evaluate("""(async () => { const c = await ftGetControlPointsByProject('beta_test');
        const x = c.find(p => p.name === 'CP 103'); x.status = 'uncategorized'; await ftSaveControlPoint(x);
        const y = c.find(p => p.name === 'CP 102'); y.statusNote = 'Cap bent, "needs" reset'; await ftSaveControlPoint(y); })()""")
    pg.evaluate("openProject('beta_test')"); pg.wait_for_timeout(800)
    assert pg.locator('table.cp-table tbody tr').count() == 5          # desktop table view
    with pg.expect_download() as d:
        pg.click('text=⤓ Export')
    rows = list(csv.DictReader(io.StringIO(open(d.value.path(), encoding='utf-8-sig').read())))
    by = {r['Point']: r for r in rows}
    assert len(rows) == 5
    assert by['CP 103']['Status'] == '' and by['CP 103']['Status Date'] == ''
    assert by['CP 102']['Status'] and by['CP 102']['Status Note'] == 'Cap bent, "needs" reset'
    assert by['CP 104']['Status']


def _load_csv(pg, tmp_path, text):
    f = tmp_path / 'points.csv'; f.write_text(text)
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/controlpoints.html'); pg.wait_for_timeout(1000)
    pg.evaluate("openProject('beta_test')"); pg.wait_for_timeout(600)
    pg.evaluate("openImportModal()")
    pg.set_input_files('#fileInput', str(f)); pg.wait_for_timeout(600)


def test_import_csv_without_header(new_page, tmp_path):
    """TBC / collector export: no header, Name, N, E, Elev, Code."""
    pg = new_page()
    _load_csv(pg, tmp_path, 'CP500,14012345.678,523456.789,4567.12,CP REBAR\nCP501,14012400.1,523500.2,4570.5,CHK\n')
    assert not pg.is_checked('#csvHasHeader')
    pg.check('#csvImportElev')
    pg.evaluate('parseCsv()'); pg.wait_for_timeout(300)
    pts = pg.evaluate('_parsedPoints')
    assert [p['name'] for p in pts] == ['CP500', 'CP501']
    assert pts[0]['northing'] == 14012345.678 and pts[0]['easting'] == 523456.789
    assert pts[0]['elevation'] == 4567.12 and pts[0]['note'] == 'CP REBAR'


def test_import_csv_choose_columns(new_page, tmp_path):
    """Header matched by name, then the user re-maps columns (E,N swapped file)."""
    pg = new_page()
    _load_csv(pg, tmp_path, 'Point,Description,Easting,Northing\nCP9,TOP PIN,523000.5,14010000.25\n')
    assert pg.is_checked('#csvHasHeader')
    m = pg.evaluate('_csvColMap')
    assert (m['NAME'], m['NOTE'], m['EASTING'], m['NORTHING'], m['ELEVATION']) == (0, 1, 2, 3, -1)
    # user swaps: says column 3 is Northing → Easting column is freed, then set to column 4
    pg.select_option('#csvmap_NORTHING', '2'); pg.select_option('#csvmap_EASTING', '3')
    pg.evaluate('parseCsv()'); pg.wait_for_timeout(300)
    p = pg.evaluate('_parsedPoints')[0]
    assert p['name'] == 'CP9' and p['northing'] == 523000.5 and p['easting'] == 14010000.25 and p['note'] == 'TOP PIN'


def test_point_list_search(new_page):
    """The search box above the point list narrows the cards (phone) and the table (desktop)."""
    import os
    for width in (430, 1280):
        pg = new_page(width=width)
        open_beta_with_sample(pg)
        pg.goto(pg.base + 'beta/controlpoints.html'); pg.wait_for_timeout(1200)
        pg.evaluate("openProject('beta_test')"); pg.wait_for_timeout(800)
        names = pg.evaluate("currentPoints.map(p => p.name)")
        row = '.point-card' if width < 1000 else '.cp-row'
        assert pg.locator(row).count() == len(names)
        target = sorted(names)[-1]
        pg.fill('#cpQuery', target); pg.wait_for_timeout(150)
        shown = pg.locator(row)
        assert 1 <= shown.count() < len(names) and target in shown.first.inner_text()
        assert pg.input_value('#cpQuery') == target            # typing isn't interrupted by the re-render
        shot = os.environ.get('CPSEARCH_SHOT')
        if shot:
            pg.screenshot(path=f'{shot}_{width}.png')
        pg.fill('#cpQuery', 'zzz-no-such-point'); pg.wait_for_timeout(150)
        assert pg.locator(row).count() == 0 and 'No points match' in pg.inner_text('#pointList')
        pg.click('#cpQueryClear'); pg.wait_for_timeout(150)
        assert pg.locator(row).count() == len(names) and pg.input_value('#cpQuery') == ''
