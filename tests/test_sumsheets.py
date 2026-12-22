"""Quantity summary sheets (lib/sumsheets.js): paving, earthwork and guide posts read in Plan Set Import, put in AEB breakouts and
checked against the AEB. tests/data/sample_sumsheets.pdf is MADE UP (tools/make_sumsheet_sample.py)."""
import os
from conftest import open_beta_with_sample

PDF = os.path.join(os.path.dirname(__file__), 'data', 'sample_sumsheets.pdf')
P = 'sum_test'
# 01 and 02 are both roadway work in Churchill: only the headings' quantities tell them apart
SEED = """async P => {
  await ftSaveProject({ id: P, name: 'Summary Sample', contractNumber: '3997', created: '2026-12-01' });
  const it = (bidItem, description, unitMeas, quantity) => ({ id: 'b' + bidItem + Math.random(), bidItem, description, unitMeas, quantity });
  const base = q => it('3020140', 'TYPE 1 CLASS B AGGREGATE BASE', 'CUYD', q), dense = q => it('4020180', 'PLANTMIX SURFACING (TYPE 2) (WET)', 'TON', q), open = q => it('4030110', 'PLANTMIX OPEN-GRADED SURFACING (3/8-INCH) (WET)', 'TON', q),
    ex = q => it('2030140', 'ROADWAY EXCAVATION', 'CUYD', q), bo = q => it('2030230', 'BORROW EMBANKMENT', 'CUYD', q), gp = q => it('6190210', 'GUIDE POSTS (FLEXIBLE)', 'EACH', q);
  await ftSaveBidContract({ id: 'c7', contractNo: '3997', breakouts: [
    { no: '01', description: 'ROADWAY US-50 CHURCHILL', county: 'Churchill County', items: [it('2020990', 'REMOVAL OF BITUMINOUS SURFACE (COLD MILLING)', 'SQYD', 10100), it('2020995', 'REMOVAL OF BITUMINOUS SURFACE (MISCELLANEOUS COLD MILLING)', 'SQYD', 404), ex(110), bo(5), base(60), dense(410), open(61), gp(24)] },
    { no: '02', description: 'ROADWAY SAFETY US-50 CHURCHILL', county: 'Churchill County', items: [ex(250), bo(80), base(99), dense(120), open(12)] },
    { no: '03', description: 'ROADWAY US-50 PERSHING', county: 'Pershing County', items: [ex(900), bo(300), base(300), dense(250), open(25), gp(30), it('6190280', 'OBJECT MARKERS, TYPE 3', 'EACH', 6)] },
    { no: '04', description: 'HYDRAULICS US-50 CHURCHILL', county: 'Churchill County', items: [ex(60), it('2030160', 'DRAINAGE EXCAVATION', 'CUYD', 40)] },
    { no: '05', description: 'SLI US-50 PERSHING', county: 'Pershing County', items: [base(20)] } ] });
  const row = (id, sheet, county, sta, q) => ({ id, sheet, county, group: '', note: '1', desc: 'NOTE', sta, q });
  await ftSaveStructureLists({ projectId: P, lists: [
    { kind: 'roadway', label: 'Roadway Structure List', items: [{ key: '3020140', desc: 'BASE', unit: 'CUYD' }], rows: [row('r1', '20A', '', '"E" 41+10', { '3020140': 46 })] },
    { kind: 'drainage', label: 'Drainage Structure List', items: [{ key: '2030140', desc: 'ROADWAY EXCAVATION', unit: 'CUYD' }, { key: '2030160', desc: 'DRAINAGE EXCAVATION', unit: 'CUYD' }], rows: [row('d1', 'D1', 'CHURCHILL', '"E" 31+00 to "E" 33+00', { '2030140': 60 }), row('d2', 'D1', 'CHURCHILL', '"E" 12+00 to "E" 14+00', { '2030160': 40 })] },
    { kind: 'lighting', label: 'Lighting & ITS Structure List', items: [{ key: '3020140', desc: 'BASE', unit: 'CUYD' }], rows: [row('l1', 'ITS01', 'PERSHING', '"E" 65+00', { '3020140': 20 })] }] });
}"""


def imported(pg):
    open_beta_with_sample(pg)
    pg.evaluate(SEED, P)
    pg.goto(pg.base + f'beta/planset.html?project={P}')
    pg.locator('#pdfInput').set_input_files(PDF)
    pg.wait_for_function("/^Found/.test(document.getElementById('scanStatus').textContent)", timeout=30000)
    assert pg.locator('#slList label').count() == 4 and 'Earthwork Summary' in pg.locator('#slList').inner_text()
    pg.evaluate('readAll()')
    pg.wait_for_selector('#incSums')


def test_read_and_saved(new_page):
    pg = new_page(); imported(pg)
    s = pg.evaluate('res.sums')
    assert [(L['kind'], len(L['rows'])) for L in s] == [('paving', 7), ('earth', 6), ('posts', 4)]
    assert not [w for L in s for w in L['warnings']] and s[0]['ok'] >= 7 and s[1]['ok'] >= 5
    a, b, c, pads = s[0]['rows'][:4]
    # the heading and the county go on over the page break; the sheet number comes from the bookmarks
    assert a['q'] == {'PLANTMIX DENSE GRADE': 200.1, 'PLANTMIX OPEN GRADE': 30.05, 'COLD MILLING': 5000} and (a['sheet'], b['sheet']) == ('3', '3A')
    assert b['group'] == 'US50 NB MILL & OVERLAY' and a['county'] == b['county'] == 'CHURCHILL' and s[0]['rows'][4]['county'] == 'PERSHING'
    assert c['group'] == 'US 50 NB WIDENING RIVER EAST' and c['sta'] == '"E" 30+00.00 to "E" 40+00.00' and pads['q'] == {'BASE AGGREGATE': 46}
    assert [r['q'] for r in s[1]['rows'] if r['group'] == 'APPROACH EXCAVATION'] == [{'ROADWAY EXCAVATION': 20.25}, {'ROADWAY EXCAVATION': 14.25}]
    assert [r['q'].get('BORROW') for r in s[1]['rows'][:4]] == [80, -65.5, -885, 300]
    assert 'Change Order 9 revised sheets 3, 3A, 3B' in pg.locator('.card:has(#incSums)').inner_text()
    pg.locator('#saveBtn').click(); pg.wait_for_function("/summary sheets/.test(document.getElementById('doneSummary').textContent)")
    rec = pg.evaluate("P => ftGetStructureLists(P)", P)
    assert len(rec['lists']) == 3 and len(rec['sums']) == 3        # the structure lists already there stay


def test_breakouts_and_check(new_page):
    pg = new_page(); imported(pg)
    pg.locator('#saveBtn').click(); pg.wait_for_function("/summary sheets/.test(document.getElementById('doneSummary').textContent)")
    pg.goto(pg.base + f'beta/breakouts.html?project={P}'); pg.wait_for_selector('#main:not(.hidden)')
    g = {(l[0], l[1]): l[2:] for l in pg.evaluate("ctx.lines.filter(l => l.sum).map(l => { const r = ctx.res.get(l.id); return [l.grp || l.desc, l.component, r.parts.map(p => p.b.no).join('+'), r.notPaid, r.check, l.dup]; })")}
    mill, wide = 'US50 NB MILL & OVERLAY', 'US 50 NB WIDENING RIVER EAST'
    # two breakouts of one county: the headings that add up to the AEB decide
    assert g[mill, 'PLANTMIX DENSE GRADE'][:3] == ['01', False, ''] and g[wide, 'PLANTMIX DENSE GRADE'][:3] == ['02', False, '']
    assert g[wide, 'BASE AGGREGATE'][0] == '02' and 'Other items under this heading' in g[wide, 'BASE AGGREGATE'][2]
    assert g['RIVER EAST', 'ROADWAY EXCAVATION'][0] == '02' and g['APPROACH EXCAVATION', 'ROADWAY EXCAVATION'][0] == '01'
    assert g['US 50 SB WIDENING DEPOT', 'BASE AGGREGATE'][:3] == ['03', False, '']
    assert 'Only 01' in g['MISCELLANEOUS COLD MILLING 4%', 'MISCELLANEOUS COLD MILLING'][2]
    # what a structure list has too is not counted twice
    for k, where in ((('RIVER EAST', 'ROADWAY EXCAVATION (HYDRAULICS)'), 'Drainage'), (('DITCH REALIGNMENT', 'DRAINAGE EXCAVATION'), 'Drainage'), (('ITS QUANTITIES', 'BASE AGGREGATE'), 'Lighting'), (('GRAVEL ACCESS PADS', 'BASE AGGREGATE'), 'Roadway')):
        assert g[k][:3] == ['', True, ''] and where in g[k][3], k
    # borrow: the places that need material, in the breakout of their excavation; left over material is not taken off
    assert g['RIVER EAST', 'BORROW'][0] == '02' and g['DITCH REALIGNMENT', 'BORROW'][1] and 'Left over' in g['DITCH REALIGNMENT', 'BORROW'][3] and g['DEPOT FILL', 'BORROW'][:2] == ['03', False]
    v = {x['key']: x for x in pg.evaluate("FTBreak.verify(ctx).map(v => ({ key: v.key, status: v.status, revs: v.revs, rows: v.rows.map(x => [x.t.b.no, x.val, x.ok]) }))")}
    assert all(v[k]['status'] == 'ok' for k in ('2020990', '2020995', '2030140', '2030160', '4020180', '4030110', '6190210', '6190280')), v
    assert v['3020140']['status'] == 'off' and v['3020140']['revs'] == ['Change Order 9']
    pg.locator('#vfFold').click(); assert 'revised by Change Order 9' in pg.locator('#vf').inner_text()
    # a duplicate can still be put in a breakout by hand, and undone
    i = pg.evaluate("ctx.lines.find(l => l.dup && l.component === 'DRAINAGE EXCAVATION').id")
    assert pg.evaluate("async i => { await put([i], 'c7|04'); const a = ctx.res.get(i).parts.length; await put([i], '!auto'); return [a, ctx.res.get(i).notPaid]; }", i) == [1, True]
    # a bid item picked for a column is used
    pg.evaluate("setBid('BASE AGGREGATE', '4020180')"); pg.wait_for_function("ctx.lines.filter(l => l.component === 'BASE AGGREGATE').every(l => l.bid === '4020180')")
    x = pg.evaluate("FTBreak.sheets(ctx, {}).find(s => s.name === 'STRUCTURE LISTS').rows.filter(r => r[10] === 'Earthwork Summary').map(r => [r[7], r[8] && r[8].v || r[8], r[12], r[13]])")
    assert ['Not paid', 'Already on the Drainage Structure List', '3B', 'DITCH REALIGNMENT'] in x
