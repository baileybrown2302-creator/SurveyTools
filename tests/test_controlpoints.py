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
