"""Items on more than one SLI schedule (lib/overlap.js, lib/plannotes.js): found across Lighting, Signal and ITS, the plan notes
beside them read, the schedule they are paid under suggested or asked, counted once against the AEB, and named in the Notes
column of the export. Everything here is made up."""
import base64

import pytest
from test_sli_export import sheets, std_rows

P = 'proj_ovl'
NOTE10 = 'PULL BOX QUANTIFIED AND PAID FOR AS PART OF SIGNAL INSTALLATION.'
SEED = """async P => {
  await ftSaveProject({ id: P, name: 'Overlap', contractNumber: '9001', projectId: '70001' });
  const it = (schedule, kind, itemNo, sta, offAbs, side, type, x = {}) => ({ id: [P, schedule, kind, itemNo].join('|'), projectId: P, schedule, kind, itemNo, align: 'L1', sta, off: side === 'LT' ? -offAbs : offAbs, offAbs, side, type,
    existing: false, comments: '', fields: {}, sub: [], flags: [], greenCells: [], exParts: [], source: { file: 'a.pdf', page: 1, sheet: schedule[0] + '1' }, status: 'not_started', history: [], ...x });
  const n = (n, text, sheet) => ({ planNotes: [{ n, text, sheet, page: 3 }] });
  const B7 = 'NO. 7 PULL BOX, MOD';
  const list = [
    it('Lighting', 'pullbox', '10a', 1000, 40, 'LT', B7, n('10', '%s', 'LT10')), it('Signal', 'pullbox', '04a', 1000, 40, 'LT', 'NO. 7 PULL BOX MODIFIED', n('16', 'REPLACE WITH NEW PULL BOX. SHALL BE PAID FOR UNDER BID ITEM 623 0236', 'T04')),
    it('Lighting', 'pullbox', '10b', 1100, 40, 'LT', B7), it('Signal', 'pullbox', '04b', 1101, 41, 'LT', B7), it('ITS', 'pullbox', '02c', 1100, 40, 'LT', B7),
    it('Signal', 'pullbox', '04d', 1200, 30, 'RT', B7), it('ITS', 'pullbox', '02d', 1200, 30, 'RT', B7),
    it('Lighting', 'pullbox', '10e', 1300, 30, 'RT', B7), it('Lighting', 'pullbox', '10f', 1300, 30, 'LT', B7), it('Signal', 'pullbox', '04e', 1300, 35, 'RT', B7),
    it('Lighting', 'pullbox', '10g', 1400, 1, 'RT', B7, { flags: ['OCR not sure: offset'] }), it('Signal', 'pullbox', '04g', 1400, 77, 'RT', B7),
    it('Lighting', 'pullbox', '10h', 1500, 50, 'RT', B7, { existing: true, green: true, exParts: null }), it('Signal', 'pullbox', '04h', 1500, 50, 'RT', B7, { existing: true, green: true, exParts: null }),
  ];
  for (const i of list) await ftSaveScheduleItem(i);
  await ftSaveBidContract({ id: 'c1', pmProjectId: P, contractNo: '9001', projectId: '70001', breakouts: [{ no: '03', description: 'SLI', constructionType: 'Y031', items: [{ bidItem: '6230236', description: 'NO. 7 PULL BOX, MODIFIED', unitMeas: 'EACH', quantity: 7, unitPrice: 1 }] }] });
}""" % NOTE10


def seed(pg, page):
    pg.goto(pg.base + 'export.html'); pg.evaluate(SEED, P)
    pg.goto(pg.base + f'{page}?project={P}'); pg.wait_for_selector('#overlaps .ovl')


def total(pg):
    return pg.evaluate(f"FTBreak.load('{P}').then(c => FTBreak.totals(c).map(t => t.sched))")


def test_found_asked_and_counted_once(new_page):
    pg = new_page(1280); seed(pg, 'export.html')
    gs = pg.evaluate(f"FTBreak.load('{P}').then(c => c.overlaps.map(g => [g.items.map(i => i.schedule + ' ' + i.itemNo).join('='), g.paid, g.count, g.unsure]))")
    assert gs == [['Lighting 10a=Signal 04a', 'Signal', True, False], ['Lighting 10b=Signal 04b=ITS 02c', '', True, False], ['Lighting 10g=Signal 04g', '', True, True],
                  ['Lighting 10h=Signal 04h', '', False, False], ['Signal 04d=ITS 02d', '', True, False]]       # 10e is 5 ft from 04e, 10f on the other side
    assert total(pg) == [11]                 # 12 new boxes; 10a is counted as 04a, the ones not settled on each schedule
    txt = pg.inner_text('#overlaps')
    assert '5 items are on more than one schedule' in txt and 'these 3 are' in txt and 'No plan note was found' in txt and 'Check the offset' in txt
    pg.locator('#overlaps .qr', has_text='Lighting 10b').locator('[data-pay="ITS"]').click()
    pg.wait_for_function("document.querySelectorAll('#overlaps .ovl > .qr').length === 2"); assert total(pg) == [9]
    pg.locator('#overlaps .qr', has_text='Signal 04d').locator('[data-pay="!each"]').click()
    pg.wait_for_function("document.querySelectorAll('#overlaps .ovl > .qr').length === 1"); assert total(pg) == [9]
    # the suggestion can be changed, and undone; it shows the notes of both sheets
    pg.click('#overlaps summary'); row = pg.locator('#overlaps .qr', has_text='Lighting 10a')
    t = row.inner_text(); assert 'Suggested: Signal.' in t and NOTE10 in t and 'Signal sheet T04, note 16' in t
    row.locator('[data-pay="Lighting"]').click(); pg.wait_for_function(f"FTBreak.load('{P}').then(c => c.overlaps[0].how === 'hand')")
    assert total(pg) == [9] and pg.evaluate(f"FTBreak.load('{P}').then(c => c.lines.filter(l => l.paid).map(l => l.list + l.number).sort())") == ['Lighting10b', 'Signal04a', 'Signal04b']
    row.locator('[data-pay=""]').click(); pg.wait_for_function(f"FTBreak.load('{P}').then(c => c.overlaps[0].how === 'note')")


@pytest.mark.parametrize('page', ['export.html', 'desktop/app/quantity_tracker.html'])
def test_export_names_the_matching_number(new_page, page):
    pg = new_page(1280, downloads=True); seed(pg, page); msgs = []; pg.on('dialog', lambda d: (msgs.append(d.message), d.accept()))
    got = {}
    for d in ('Lighting', 'Signal', 'ITS'):
        with pg.expect_download() as x: pg.click(f'#expBtns button[data-d="{d}"]')
        sh = sheets(x.value.path())[1]; q = sh['QUANTITIES']
        assert q[0][-1] == 'Notes' and q[0][11] == 'Breakout Description'
        got.update({(d, r[2]): (r[6], r[12] if len(r) > 12 else None) for r in q[1:]})
        ft = {r['FT NUMBER']: r.get('FT NOTES') for r in std_rows(sh['PULL BOX SCHEDULE'], 7)}
        got[d] = ft
    assert any('3 items are on more than one schedule' in m for m in msgs)
    # on both schedules, each with its quantity
    assert got['Lighting', '10a'] == (1, 'Also on Signal schedule as 04a') and got['Signal', '04a'] == (1, 'Also on Lighting schedule as 10a')
    assert got['ITS', '02c'] == (1, 'Also on Lighting schedule as 10b and Signal schedule as 04b')
    assert not got['Lighting', '10e'][1] and got['Lighting']['10h'] == 'Also on Signal schedule as 04h' and not got['Signal']['04e']


def test_what_the_notes_say(new_page):
    pg = new_page(1280); pg.goto(pg.base + 'export.html')
    say = lambda a, b: pg.evaluate("""([a, b]) => { const i = (schedule, t) => ({ schedule, kind: 'pedestal', itemNo: 'SP-04a', planNotes: t ? [{ n: '1', text: t, sheet: 'X1' }] : [] });
        return FTOverlap.suggest({ items: [i('Lighting', a), i('Signal', b)] }).sch; }""", [a, b])
    paid = 'MODIFY EXISTING SERVICE PEDESTAL. SHALL BE PAID FOR UNDER BID ITEMS 623 1635.'
    assert say(NOTE10, '') == 'Signal' and say('', 'PEDESTAL IS INCLUDED IN THE LIGHTING SCHEDULE.') == 'Lighting'
    assert say('NEW SERVICE PANEL SHOWN ON SHEET T05. NO ADDITIONAL PAYMENT.', paid) == 'Signal'
    assert say('SEE SERVICE PANEL SCHEDULE ON SHEET T10.', paid) == 'Signal'
    assert say('', paid) == '' and say(paid, paid) == '' and say('', '') == ''            # the other note is missing, both are paid
    assert say(NOTE10, 'PEDESTAL PAID FOR AS PART OF LIGHTING.') == ''                       # they don't agree
    assert say('SHALL BE INCIDENTAL TO SIGNAL POLE BID ITEM', '') == ''


SHEET = """<svg xmlns="http://www.w3.org/2000/svg" width="1224" height="792" viewBox="0 0 1224 792" style="display:block;font:%s">
<style>text{font-family:Arial,sans-serif}</style><rect x="20" y="20" width="1184" height="752" fill="none" stroke="#000"/>
<text x="1140" y="34" font-size="8">SHEET NO.</text><text x="1145" y="52" font-size="11">%s</text>%s</svg>"""


def plan_pdf(pg, tmp_path, scan):
    """Page 1 a lighting plan sheet LT04, page 2 the lighting schedule sheet LT05."""
    circ = lambda x, y, n: f'<circle cx="{x}" cy="{y}" r="8" fill="none" stroke="#000" stroke-width=".8"/><text x="{x}" y="{y + 3}" font-size="8.5" text-anchor="middle">{n}</text>'
    note = lambda y, n, *ls: circ(700, y, n) + ''.join(f'<text x="716" y="{y + 3 + i * 11}" font-size="8.5">{t}</text>' for i, t in enumerate(ls))
    plan = (note(120, 7, 'REMOVE EXISTING PULL BOX AND REPLACE WITH NEW PULL BOX. SHALL BE', 'PAID FOR UNDER BID ITEM 623 0226, EACH.') + note(160, 10, 'PULL BOX QUANTIFIED AND PAID FOR AS PART OF SIGNAL', 'INSTALLATION.')
            + note(200, 12, 'REMOVE EXISTING CONDUCTORS BACK TO NEAREST PULL BOX.') + '<path d="M60 500H1100M300 300L420 640" stroke="#000" fill="none"/>'
            + '<text x="200" y="420" font-size="8.5">(04a)</text>' + circ(236, 417, 10) + '<text x="500" y="440" font-size="8.5">(04b)</text>' + circ(536, 437, 7)
            + '<text x="800" y="560" font-size="8.5">(04c)</text>' + circ(900, 610, 12))
    svgs = [SHEET % ('8px Arial', 'LT04', plan), SHEET % ('8px Arial', 'LT05', '<text x="300" y="300" font-size="10">PULL BOX SCHEDULE</text>' + ''.join(f'<text x="100" y="{400 + i * 12}" font-size="8">ROW {i} SAMPLE TEXT FOR THE TEXT LAYER</text>' for i in range(12)))]
    if scan:
        pg.set_viewport_size({'width': 1224, 'height': 792}); out = []
        for s in svgs:
            pg.set_content(f'<body style="margin:0;zoom:1">{s}'); out.append(f'<img style="display:block;width:1224px;height:792px" src="data:image/png;base64,{base64.b64encode(pg.screenshot()).decode()}">')
        svgs = out
    pg.set_content('<style>@page{size:1224px 792px;margin:0}body{margin:0}</style>' + ''.join(svgs))
    f = tmp_path / 'plan.pdf'; pg.pdf(path=str(f), width='1224px', height='792px'); return f


@pytest.mark.parametrize('scan', [False, True])
def test_reads_the_note_beside_an_item(new_page, tmp_path, scan):
    pg = new_page(1280); ctx = pg.context.browser.new_context(device_scale_factor=4 if scan else 1); f = plan_pdf(ctx.new_page(), tmp_path, scan); ctx.close()
    pg.goto(pg.base + 'planset.html')
    pg.evaluate("() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'ff'; document.body.append(i); }"); pg.set_input_files('#ff', str(f))
    r = pg.evaluate("""async () => { const pdf = await (await FTPlans.loadPdfJs()).getDocument({ url: URL.createObjectURL(document.getElementById('ff').files[0]) }).promise;
      const all = ['04a', '04b', '04c'].map((itemNo, k) => ({ schedule: 'Lighting', kind: 'pullbox', itemNo, sta: 100 * k, page: 2, sheet: 'LT05', type: 'NO. 7' })), debug = [];
      const r = await FTPlanNotes.read(pdf, all, { debug }); return { r, debug, notes: Object.fromEntries(all.map(i => [i.itemNo, (i.planNotes || []).map(n => [n.n, n.sheet, n.page, !!n.guess, n.text])])) }; }""")
    assert r['r']['sheets'] == ['LT04'], r
    assert r['notes']['04a'] == [['10', 'LT04', 1, False, NOTE10]], r
    assert [n[0] for n in r['notes']['04b']] == ['7'] and '623 0226' in r['notes']['04b'][0][4]
    assert [(n[0], n[3]) for n in r['notes']['04c']] == [('10', True)]        # no circle beside it: the sheet's note about signal, marked


def test_moved_pole_is_not_a_new_one(new_page):
    pg = new_page(1280); pg.goto(pg.base + 'export.html')
    r = pg.evaluate("""() => { const p = (itemNo, comments, x) => ({ schedule: 'Signal', kind: 'signalpole', itemNo, type: '35A', sta: 1, comments, fields: {}, flags: [], ...x }), h = (parentNo, n) => ({ schedule: 'Signal', kind: 'head', itemNo: parentNo + '-H' + n, parentNo, type: '1W1C', flags: [], fields: {} });
      const l = FTSched.checkItems([p('03A', 'REMOVE EXISTING POLE', { remove: true }), h('03A', 1), p('05E', 'REINSTALL POLE 03A'), h('05E', 1), p('05F', ''), h('05F', 1), p('05G', 'REINSTALL POLE 09Z')]);
      return Object.fromEntries(l.map(i => [i.itemNo, FTSli.components(i).map(c => c.component).join()])); }""")
    assert r == {'03A': '', '03A-H1': '', '05E': 'REMOVE AND RESET SIGNAL POLE', '05E-H1': '', '05F': 'SIGNAL POLE 35A', '05F-H1': 'SIGNAL HEAD 1W1C', '05G': 'SIGNAL POLE 35A'}
