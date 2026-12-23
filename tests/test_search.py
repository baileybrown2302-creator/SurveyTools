"""Home page search (lib/search.js): one box over every project's points, bid items, plan notes, schedules, tests, level
loops, photos and materials. Each result opens its item, Back returns to the results, archived projects are left out.
The Office dashboard has the same box."""
import re
from conftest import open_beta_with_sample
from test_breakouts import P as P2, SEED

P = 'beta_test'
MORE = """async P => {
  await ftSaveCompactionTest({ id: 'thin1', projectId: P, created: '2026-12-05T10:00:00Z', date: '2026-12-05', materialType: 'PLANTMIX 2C', stationType: 'station', beginStation: 1200, endStation: 1850,
    testedBy: 'Casey', remarks: 'Cold joint near the driveway', tests: [] });
  await ftSaveSoilTest({ id: 'soil1', projectId: null, contractNumber: '7001', created: '2026-12-04T10:00:00Z', date: '2026-12-04', remarks: '', runs: [{ testCode: 'EM-4', station: '14+25', materialType: 'BORROW', densityCounts: [], wetDensities: [], moistureCounts: [], moisturePcf: [], moisturePct: [] }] });
  await ftSaveMaterials({ id: P, number: '0000', materials: [{ id: 'mat1', category: 'Granular', gran_name: 'Pit Run Borrow', gran_source: 'Sandhill Pit', photos: ['data:image/png;base64,ZZTOPZZ'] }] });
  await FTAlign.apPut('photos', { id: 'ph1', projId: P, takenAt: Date.parse('2026-12-03T12:00:00'), staText: '15+20.0', offText: '12.0 RT', desc: 'Broken headwall', thumb: 'data:,', stored: false, fileName: 'a.jpg' });
  const cp = await ftGetControlPoint('betacp-CP102'); cp.note = 'Cap bent <img src=x onerror=boom()>'; await ftSaveControlPoint(cp);
  await ftSaveProject({ id: 'old', name: 'Finished job', archived: true, created: '2026-01-01' });
  await ftSaveControlPoint({ id: 'oldcp', projectId: 'old', name: 'CP 101 OLD' });
}"""


def start(pg):
    open_beta_with_sample(pg)
    pg.evaluate("() => new Promise(r => { const s = document.createElement('script'); s.src = 'lib/alignments.js'; s.onload = r; document.head.append(s); })")
    pg.evaluate(SEED, P2); pg.evaluate(MORE, P)
    pg.goto(pg.base + 'beta/index.html?t=1')


def find(pg, text, kind):
    """Search on a fresh home page; the hits of one kind"""
    pg.goto('about:blank'); pg.goto(pg.base + 'beta/index.html'); pg.fill('#homeSearch', text)
    pg.wait_for_selector(f'section[data-kind="{kind}"] .fs-hit')
    return pg.locator(f'section[data-kind="{kind}"] .fs-hit')


def test_finds_every_kind(new_page):
    pg = new_page(); start(pg)
    h = find(pg, 'cp 101', 'cp'); assert h.count() == 1 and 'Undisturbed' in h.inner_text()      # not the archived project's
    assert 'Archived projects are not searched' in pg.inner_text('.fs-out') and not pg.is_visible('#homeGroups')
    h = find(pg, 'bent', 'cp'); assert '<img' in h.inner_text() and pg.locator('.fs-out img').count() == 0
    assert find(pg, 'mh-1', 'stake').count() == 1
    assert '10+00' not in find(pg, 'water valve', 'stake').inner_text()                          # a list that isn't the open one
    for q in ('203 0140', '2030140', 'roadway excav'):
        h = find(pg, q, 'bid'); assert h.count() == 2 and '203 0140 ROADWAY EXCAVATION' in h.all_inner_texts()[0], q
    assert '1,200 CUYD \u00b7 Breakouts 01, 02' in find(pg, '3998 2030140', 'bid').inner_text()  # word from the project's name
    assert 'Sheet 3 \u00b7 Note 2' in find(pg, 'install sign r2-1', 'struct').inner_text()
    assert 'G-9002' in find(pg, 'G-9002', 'struct').inner_text()
    assert 'Pull box 01c' in find(pg, 'pull box 01c beta', 'sched').inner_text()
    for q in ('driveway', '12/5/2026', 'casey'):
        assert 'PLANTMIX 2C' in find(pg, q, 'test').inner_text(), q
    assert 'Sta. 14+25' in find(pg, 'borrow 7001', 'test').inner_text()                          # a test without a project
    assert 'Point TP1' in find(pg, 'tp1', 'loop').inner_text()
    assert 'Sta. 15+20.0' in find(pg, 'headwall', 'photo').inner_text()
    assert 'Sandhill Pit' in find(pg, 'sandhill', 'mat').inner_text()
    assert find(pg, 'leveling', 'tool').count() == 1 and find(pg, 'breakout sample', 'project').count() == 1
    pg.fill('#homeSearch', 'zztopzz'); pg.wait_for_selector('.fs-msg:has-text("Nothing found")')  # pictures are not text
    find(pg, 'signal', 'sched'); assert 'false' not in pg.inner_text('.fs-out')
    pg.click('.fs-box button'); assert pg.is_visible('#homeGroups') and '#' not in pg.url


def test_best_match_first_and_show_all(new_page):
    pg = new_page(); start(pg); find(pg, 'bm-1', 'cp')
    assert pg.locator('.fs-out section').first.get_attribute('data-kind') == 'cp'
    h = find(pg, 'light', 'sched'); assert h.count() == 4
    n = int(pg.inner_text('section[data-kind="sched"] .fs-n')); assert n > 4
    pg.click('[data-more="sched"]'); pg.wait_for_function("n => document.querySelectorAll('section[data-kind=\"sched\"] .fs-hit').length === n", arg=n)


def test_results_open_the_item_and_back_returns(new_page):
    pg = new_page(); start(pg)
    def go(q, kind): find(pg, q, kind).first.click()
    go('cp 103', 'cp'); pg.wait_for_selector('#editorView:not(.hidden)'); assert pg.input_value('#e_name') == 'CP 103'
    pg.go_back(); pg.wait_for_selector('section[data-kind="cp"] .fs-hit'); assert pg.input_value('#homeSearch') == 'cp 103'
    go('wv-1', 'stake'); pg.wait_for_selector('#tab-nav:not(.hidden)')
    pg.wait_for_function("typeof PS === 'function' && PS().stakeListId === 'bl_util' && PS().stakeActive === 'u1' && PS().target.sta === 1250")
    assert pg.evaluate("stakeLists().find(l => l.id === 'bl_struct').points.length") == 5
    go('6180100', 'bid'); pg.wait_for_selector('.breakout-card.open .item-row'); assert pg.locator('.item-row:visible').count() == 1
    go('west roadway', 'bid'); pg.wait_for_selector('#bcard-1.open')
    go('install sign r2-1', 'struct'); pg.wait_for_selector('.note-card'); assert pg.locator('.note-card').count() == 1
    go('G-9002', 'struct'); pg.wait_for_selector('.note-card:has-text("G-9002")')
    go('pull box 01c beta', 'sched'); pg.wait_for_function(f"typeof openId !== 'undefined' && openId === '{P}|Lighting|pullbox|01c'")
    go('driveway', 'test'); pg.wait_for_function("typeof currentRecord !== 'undefined' && currentRecord && currentRecord.id === 'thin1'")
    go('em-4', 'test'); pg.wait_for_selector('#editorView:not(.hidden)')
    go('headwall', 'photo'); pg.wait_for_selector('.sheet-title:has-text("15+20.0")')
    go('sandhill', 'mat'); pg.wait_for_selector('#body-mat1:not(.hidden)')
    go('breakout sample', 'project'); pg.wait_for_function(f"typeof currentDetailProjectId !== 'undefined' && currentDetailProjectId === '{P2}'")


def test_loop_opens_and_keeps_the_one_being_worked_on(new_page):
    pg = new_page(); start(pg)
    # another loop is open, with a reading that is only in the working copy so far
    pg.evaluate("""async P => { const p = await ftGetLevelProject(P); p.loops.push({ id: 'l2', name: 'Night loop', date: '2026-12-06', operator: '', closed: false }); await ftSaveLevelProject(p);
      await ftSaveLevelLoop({ id: 'l2', projectId: P, levelRows: [] });
      await ftSaveLevelLoop({ id: 'legacy', projectId: P, projectDetails: {}, levelRows: [{ id: 'x', pointName: 'TBM-77', type: 'BM', elevation: 10, remarks: '' }] });
      await ftSetSetting('levelingActiveLoop', { projectId: P, loopId: 'l2' }); }""", P)
    assert 'Night loop' in find(pg, 'tbm-77', 'loop').inner_text()
    find(pg, 'sample loop', 'loop').first.click(); pg.wait_for_url('**/leveling.html')
    assert pg.evaluate("ftGetSetting('levelingActiveLoop').then(a => a.loopId)") == 'loop_beta_sample'
    assert pg.evaluate("ftGetLevelLoop('l2').then(l => l.levelRows[0].pointName)") == 'TBM-77'
    pg.go_back(); pg.wait_for_url(re.compile('leveling_home.html$')); pg.wait_for_timeout(500); assert pg.url.endswith('leveling_home.html')


def test_search_in_one_project(new_page):
    pg = new_page(); start(pg); assert find(pg, '2030140', 'bid').count() == 2      # All projects to begin with
    pg.select_option('#homeSearchProj', P2)
    pg.wait_for_function("document.querySelectorAll('section[data-kind=\"bid\"] .fs-hit').length === 1")
    assert '1,200 CUYD' in pg.inner_text('section[data-kind="bid"]') and pg.locator('.fs-p').count() == 0
    # opening a result and coming back keeps the project, and so does a fresh start
    pg.click('section[data-kind="bid"] .fs-hit'); pg.wait_for_selector('.item-row'); pg.go_back(); pg.wait_for_selector('section[data-kind="bid"] .fs-hit')
    assert pg.input_value('#homeSearchProj') == P2 and pg.locator('section[data-kind="bid"] .fs-hit').count() == 1
    assert find(pg, '2030140', 'bid').count() == 1 and find(pg, 'leveling', 'tool').count() == 1
    # nothing here, but another project has it
    pg.fill('#homeSearch', 'wv-1'); pg.wait_for_selector('.fs-msg:has-text("Nothing found")'); assert 'Breakout Sample' in pg.inner_text('.fs-msg')
    pg.click('[data-all]'); pg.wait_for_selector('section[data-kind="stake"] .fs-hit'); assert pg.input_value('#homeSearchProj') == ''
    # a chosen project that is archived later falls back to all
    pg.select_option('#homeSearchProj', P2); pg.wait_for_selector('.fs-msg:has-text("Nothing found")')
    pg.evaluate("async P => { const p = await ftGet('projects', P); p.archived = true; await ftSaveProject(p); }", P2)
    assert find(pg, 'wv-1', 'stake').count() == 1 and not pg.is_visible('#homeSearchProj')       # one project left: no picker


def test_rebar(new_page):
    pg = new_page(); start(pg)
    pg.evaluate("""async P => { const rec = await ftGetStructureLists(P), bar = (pre, mark, suf, size, ft, inch, n, x) => ({ pre, mark, suf, size, ft, in: inch, n, wt: 10, ...x });
      const part = (name, each, bars) => ({ name, each, sheet: 'B20', page: 1, bars, tot: [] }), S = (label, parts) => ({ struct: label, label, sheets: ['B20'], pages: [], parts, totals: [], ok: 1, warnings: [], notes: [] });
      rec.rebar = [S('G-9001 N', [part('DECK', 1, [bar('', '5400', 'E', 5, 40, 0, 90)])]),
        S('I-9002', [part('ABUTMENT 1N & 2N FOOTING', 2, [...Array(40)].map((_, i) => bar('', '4203', '', 4, 20, 3, 11 + i)).concat(bar('', '5046', 'E', 5, 4, 6, 10))),
          part('ABUTMENT 1N WINGWALL 3', 1, [bar('W', '7100', 'E', 7, 10, 0, 14, { sets: 2, per: 7, to: { pre: 'W', mark: '7060', suf: 'E', ft: 6, in: 0 } })])])];
      await ftSaveStructureLists(rec); }""", P2)
    h = find(pg, '5046', 'rebar'); assert h.count() == 1
    assert "5046 E\n#5, 4'-6\" \u00b7 10 bars \u00b7 Epoxy \u00b7 I-9002 \u00b7 ABUTMENT 1N & 2N FOOTING (each) \u00b7 Sheet B20" in h.inner_text()
    h.click(); pg.wait_for_selector('tr.found'); assert '5046 E' in pg.inner_text('tr.found') and pg.inner_text('.list-head h2') == 'I-9002'
    pg.wait_for_function("(r => r.top > 0 && r.bottom < innerHeight)(document.querySelector('tr.found').getBoundingClientRect())")
    pg.go_back(); pg.wait_for_selector('section[data-kind="rebar"] .fs-hit')
    for q in ('w7100e', '7060', 'wingwall i9002', 'abutment 1n bent'): assert 'W 7100 E to W 7060 E' in find(pg, q, 'rebar').inner_text(), q
    assert find(pg, '#5 deck', 'rebar').count() == 1


def test_office_dashboard_search(new_page):
    pg = new_page(1440); pg.goto(pg.base + 'desktop/index.html'); pg.evaluate(SEED, P2)
    pg.evaluate("ftSaveControlPoint({ id: 'o1', projectId: 'bk_test', name: 'CP 501', status: 'missing' })")
    pg.reload(); pg.fill('#homeSearch', 'cp 501'); pg.wait_for_selector('section[data-kind="cp"] .fs-hit')
    assert not pg.is_visible('#list'); pg.click('section[data-kind="cp"] .fs-hit')
    f = pg.frame_locator('#frame'); f.locator('#editorView:not(.hidden)').wait_for(); assert f.locator('#e_name').input_value() == 'CP 501'
    assert '#controlpoints.html' in pg.url
    # back on the dashboard the results are still there, with what changed since; schedule items get their names
    pg.evaluate("ftSaveControlPoint({ id: 'o1', projectId: 'bk_test', name: 'CP 501', status: 'undisturbed' })")
    pg.click('#nav a[data-page=""]'); pg.wait_for_selector('section[data-kind="cp"]:has-text("Undisturbed")')
    pg.fill('#homeSearch', 'pull box 01c'); pg.wait_for_selector('section[data-kind="sched"] .fs-hit:has-text("Pull box 01c")')
    pg.click('.fs-box button'); assert pg.is_visible('#list')


def test_main_app_has_it_too(new_page):
    pg = new_page(); pg.goto(pg.base + 'index.html'); pg.evaluate(SEED, P2); pg.reload()
    pg.fill('#homeSearch', 'G-9002'); pg.click('section[data-kind="struct"] .fs-hit'); pg.wait_for_selector('.note-card:has-text("G-9002")')
