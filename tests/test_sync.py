"""Crew sync (lib/sync.js, beta/sync.html): an office computer and two phones share a project through a mailbox.
The mailbox is tests/mailbox_fake.py, or the real Worker when CREW_MAILBOX is set (see there). Covers joining, office-only data,
elevations from level loops, owned tests, both-changed merges, deletes, older versions, going back a day and cutting a phone off."""
import os, re
import pytest
from conftest import open_beta_with_sample
from mailbox_fake import Mailbox

PID = 'job1'
SEED = """async () => {
  await ftSaveProject({id:'job1', name:'Made-up Job', contractNumber:'3999', created:'2026-12-01'});
  for (const [i, el] of [[1, 100], [2, 200]]) await ftSaveControlPoint({id:'cp'+i, projectId:'job1', name:'CP '+i, northing:1000*i, easting:2000*i, elevation:el, status:'uncategorized', statusNote:'', statusDate:'',
    observations:[{id:'o'+i, source:'manual', label:'Plans', northing:1000*i, easting:2000*i, elevation:el}], preferNorthing:'o'+i, preferEasting:'o'+i, preferElevation:'o'+i});
  await ftSaveAlignment({id:'al1', projId:'job1', name:'CL', staStart:0, els:[{t:'L', s:{x:2000, y:1000}, e:{x:2000, y:3000}}], eqs:[]});
  await ftSetSetting('ftStationing', {g:{}, p:{job1:{zone:'NV_W', units:'usft', cf:0.9997, shiftN:5, stakeListId:'l1', stakeList:[{id:'p1', name:'A', sta:100, off:0, done:false}, {id:'p2', name:'B', sta:200, off:0, done:false}], stakeLists:[{id:'l1', name:'Culverts'}]}}});
  const c = document.createElement('canvas'); c.width = 600; c.height = 400; c.getContext('2d').fillRect(10, 10, 50, 50);
  const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg'));
  await ftSetSetting('ftSheetImg:sh1', b);
  await ftSetSetting('ftSheetLayers:job1', {projectId:'job1', updatedAt:1, look:'auto', types:{}, sheets:[{id:'sh1', at:1, file:'p.pdf', page:1, part:0, sheetNo:'R1', type:'roadway', on:true, W:600, H:400, imgW:600, imgH:400, fit:{T:{a:1,b:0,tx:0,ty:0}}, clip:[], adj:{dE:0,dN:0,rot:0}}]});
  await ftSaveScheduleProject({projectId:'job1', files:[]});
  await ftSaveScheduleItem({id:'it1', projectId:'job1', itemNo:'01A', schedule:'Pole', kind:'pole', station:'10+00', status:'not_started', history:[], note:'', photos:0});
}"""


class Crew:
    def __init__(self, new_page):
        self.box, self.new_page, self.real = Mailbox(), new_page, os.environ.get('CREW_MAILBOX')
        self.url = self.real or self.box.url

    def device(self, width=430):
        pg = self.new_page(width)
        pg.route((self.real or self.box.url) + '/**', (lambda r: r.continue_()) if self.real else self.box.handle)
        open_beta_with_sample(pg)
        pg.goto(pg.base + 'beta/sync.html')
        pg.wait_for_function("typeof FTSync !== 'undefined'")
        pg.set_default_timeout(8000)
        pg.on('dialog', lambda d: d.accept())
        return pg

    def office(self):
        pg = self.device(1200)
        pg.evaluate(SEED)
        pg.click('#newBox summary')
        pg.fill('#newName', 'Crew 905'); pg.fill('#newPerson', 'Office'); pg.fill('#newUrl', self.url)
        pg.click('#newBtn')
        pg.wait_for_selector('#in:not(.hidden)')
        pg.check('#projs input[data-pid="job1"]')
        sync(pg)
        return pg

    def phone(self, office, name):
        code = office.evaluate("FTSync.invite('crew', 24).then(r => r.code)")
        pg = self.device()
        pg.fill('#joinName', name)
        pg.click('text=Paste join code'); pg.fill('#codeIn', 'Here it is: ' + code); pg.click('#pasteBox .btn')
        pg.wait_for_selector('#in:not(.hidden)')
        sync(pg)
        return pg


def sync(pg):
    pg.wait_for_function("FTSync.getState().then(s => s.last > 0)")
    st = pg.evaluate("async () => { let s = null; while (!s) { s = await FTSync.run(); if (!s) await new Promise(r => setTimeout(r, 50)); } return s; }")
    assert st['error'] == '', st['error']
    return st


def cp(pg, i):
    return pg.evaluate("i => ftGetControlPoint('cp' + i)", i)


@pytest.fixture
def crew(new_page):
    c = Crew(new_page)
    if c.real:
        pytest.skip('only test_everything_against_the_mailbox runs on the real Worker')
    return c


def everything(c):
    office = c.office(); a = c.phone(office, 'Ana'); b = c.phone(office, 'Ben')
    # ── all of it arrives ──
    got = a.evaluate("""async () => { const r = await ftGetSheetLayers('job1'), s = (await ftGetSetting('ftStationing')).p.job1; return { cps: (await ftGetControlPointsByProject('job1')).length, al: (await ftGetAlignmentsForProject('job1')).map(x => x.name),
      zone: s.zone, cf: s.cf, shift: s.shiftN || 0, stakes: s.stakeList.length, sheet: r.sheets[0].sheetNo, on: r.sheets[0].on, pic: !!(await ftGetSetting('ftSheetImg:sh1')), sched: (await ftGetScheduleItem('it1')).status,
      other: (await FTSync.getState()).share.beta_test || null }; }""")
    assert got == {'cps': 2, 'al': ['CL'], 'zone': 'NV_W', 'cf': 0.9997, 'shift': 0, 'stakes': 2, 'sheet': 'R1', 'on': True, 'pic': True, 'sched': 'not_started', 'other': None}
    posts = c.box.posts
    sync(office); sync(a); sync(b)
    assert c.box.posts == posts                      # nothing changed: nothing is sent, no ping-pong

    # ── a crew phone changes an elevation from its level loop (allowed) and a northing (not allowed) ──
    a.evaluate("""async () => { const p = await ftGetControlPoint('cp1'); p.observations.push({id:'lv-1', source:'leveling', label:'Loop 1', elevation:100.25, northing:null, easting:null}); p.preferElevation = 'lv-1'; p.elevation = 100.25; p.northing = 1; await ftSaveControlPoint(p); }""")
    st = sync(a); sync(office); sync(b)
    for pg in (office, a, b):
        p = cp(pg, 1)
        assert (p['elevation'], p['preferElevation'], p['northing'], len(p['observations'])) == (100.25, 'lv-1', 1000, 2)
    assert [x['n'] for x in st['back']] == ['job1|controlPoints|cp1']
    a.wait_for_selector('#backCard:not(.hidden)')
    # two loops on the same point: both elevations stay in its list
    for pg, oid, el in ((a, 'lv-2', 100.3), (b, 'lv-3', 100.4)):
        pg.evaluate("""async ([id, el]) => { const p = await ftGetControlPoint('cp1'); p.observations.push({id, source:'leveling', label:id, elevation:el}); p.preferElevation = id; p.elevation = el; await ftSaveControlPoint(p); }""", [oid, el])
        pg.wait_for_timeout(5)
    sync(a); sync(b); sync(a); sync(office)
    for pg in (office, a, b):
        p = cp(pg, 1)
        assert p['elevation'] == 100.4 and {o['id'] for o in p['observations']} == {'o1', 'lv-1', 'lv-2', 'lv-3'}

    # ── a test belongs to who made it ──
    a.evaluate("ftSaveSoilTest({id:'t1', projectId:'job1', station:'10+00', density:95})")
    sync(a); sync(b); sync(office)
    b.evaluate("async () => { const t = await ftGetSoilTest('t1'); t.density = 80; await ftSaveSoilTest(t); }")
    sync(b); sync(a)
    assert a.evaluate("ftGetSoilTest('t1')")['density'] == 95 and b.evaluate("ftGetSoilTest('t1')")['density'] == 95
    b.evaluate("ftDeleteSoilTest('t1')"); sync(b)
    assert b.evaluate("ftGetSoilTest('t1')")['density'] == 95
    vs = office.evaluate("FTSync.versions('job1|soilTests|t1').then(r => r.list.map(v => [v.r.density, v.who, v.now, v.side]))")
    assert [95, 'Ana', 1, 0] in vs and [80, 'Ben', 0, 1] in vs       # Ben's copy is kept, not used
    a.evaluate("async () => { const t = await ftGetSoilTest('t1'); t.density = 96; await ftSaveSoilTest(t); }")
    sync(a); sync(b)
    assert b.evaluate("ftGetSoilTest('t1')")['density'] == 96

    # ── stakeout points checked off on two phones, one of them without signal ──
    done = "async id => { const s = await ftGetSetting('ftStationing'); s.p.job1.stakeList.find(p => p.id === id).done = true; await ftSetSetting('ftStationing', s); }"
    a.evaluate(done, 'p1'); b.evaluate(done, 'p2')
    if not c.real:
        c.box.offline = True
        assert a.evaluate("FTSync.run()")['offline'] is True
        c.box.offline = False
    sync(a); sync(b); sync(a); sync(office)
    for pg in (office, a, b):
        assert pg.evaluate("async () => (await ftGetSetting('ftStationing')).p.job1.stakeList.map(p => p.done)") == [True, True]

    # ── deletes, and bringing one back ──
    a.evaluate("async () => { await ftSaveSchedulePhoto({id:'ph1', itemId:'it1', projectId:'job1', at:'x', blob:new Blob([new Uint8Array(500)], {type:'image/jpeg'})}); await ftDeleteSoilTest('t1'); }")
    sync(a); sync(b)
    assert b.evaluate("ftGetSoilTest('t1')") is None and b.evaluate("ftGet('schedulePhotos', 'ph1').then(p => p.blob.size)") == 500
    a.evaluate("ftDeleteSchedulePhoto('ph1')"); sync(a); sync(b); sync(b); sync(a)
    assert b.evaluate("ftGet('schedulePhotos', 'ph1')") is None and a.evaluate("ftGet('schedulePhotos', 'ph1')") is None
    a.evaluate("FTSync.versions('job1|soilTests|t1').then(r => FTSync.bringBack('job1|soilTests|t1', r.list.find(v => !v.del && !v.side)))")
    sync(a); sync(b)
    assert b.evaluate("ftGetSoilTest('t1')")['density'] == 96

    # ── the office goes back to an earlier moment ──
    office.wait_for_timeout(20); t = office.evaluate('Date.now()'); office.wait_for_timeout(20)
    a.evaluate("async () => { const p = await ftGetControlPoint('cp2'); p.status = 'missing'; p.elevation = 1; await ftSaveControlPoint(p); await ftDeleteSoilTest('t1'); await ftSaveSoilTest({id:'t2', projectId:'job1', density:99}); }")
    sync(a); sync(office)
    n = office.evaluate("async t => { const l = await FTSync.asOf('job1', t); for (const x of l) await FTSync.bringBack(x.n, x.v); return l.map(x => x.n).sort(); }", t)
    assert n == ['job1|cpField|cp2', 'job1|soilTests|t1']
    sync(office); sync(a); sync(b)
    for pg in (a, b):
        p = cp(pg, 2)
        assert (p['elevation'], p['status']) == (200, 'uncategorized')
        assert pg.evaluate("ftGetSoilTest('t1')")['density'] == 96 and pg.evaluate("ftGetSoilTest('t2')")['density'] == 99

    # ── a phone is cut off; the others go on ──
    dev = b.evaluate("FTSync.getCfg()")['dev']
    office.evaluate("id => FTSync.cutOff(id)", dev)
    assert 'cut this device off' in b.evaluate("FTSync.run()")['error']
    assert b.evaluate("ftGetControlPoint('cp1')") is not None        # what it has stays on it
    sync(a)
    return office, a, b


def test_everything_against_the_mailbox(new_page):
    everything(Crew(new_page))


def test_office_only_buttons_and_versions_on_the_page(crew):
    office = crew.office(); a = crew.phone(office, 'Ana')
    assert office.is_visible('#devBox') and not a.is_visible('#devBox') and not a.is_visible('#dayBox')
    a.evaluate("async () => { const p = await ftGetControlPoint('cp1'); p.elevation = 101.5; await ftSaveControlPoint(p); }")
    sync(a); sync(office)
    office.click('#recentBox summary')
    row = office.locator('#recents .vbtn', has_text='elevation / status CP 1')
    assert 'Ana' in row.inner_text()
    row.click()
    office.locator('.vrow', has_text='El 100').get_by_text('Bring back').click()
    office.wait_for_function("ftGetControlPoint('cp1').then(p => p.elevation === 100)")
    sync(office); sync(a)
    assert cp(a, 1)['elevation'] == 100
    office.click('#devBox summary')
    office.wait_for_selector('#devs .proj:has-text("Ana") .btn')
    office.click('text=Crew phone')
    office.wait_for_selector('#qr img, #qr canvas')
    assert office.input_value('#codeOut').startswith('FTCREW1.')


def test_mailbox_never_sees_plain_data(crew):
    office = crew.office()
    raw = b''.join(r['d'] for r in crew.box.items.values()) + str(crew.box.devices).encode()
    for word in (b'Made-up', b'job1', b'CP 1', b'Office'):
        assert word not in raw
    code = office.evaluate("FTSync.invite('crew', 24).then(r => r.code)")
    phone = crew.device()
    phone.fill('#joinName', 'X'); phone.click('text=Paste join code')
    phone.fill('#codeIn', code[:60]); phone.click('#pasteBox .btn')
    phone.wait_for_function("/cut off|damaged/.test(document.getElementById('joinMsg').textContent)")
    crew.box.invites.clear()
    phone.fill('#codeIn', code); phone.click('#pasteBox .btn')
    phone.wait_for_function("/run out/.test(document.getElementById('joinMsg').textContent)")


def test_stop_sharing_and_project_deleted_on_a_phone(crew):
    office = crew.office(); a = crew.phone(office, 'Ana')
    a.evaluate("async () => { await ftDeleteProject('job1'); await ftDeleteControlPointsForProject('job1'); }")
    sync(a); sync(office)
    assert cp(office, 1) and a.evaluate("ftGet('projects', 'job1')") is None      # only gone on that phone
    a.click('text=Get it back')
    a.wait_for_function("ftGetControlPoint('cp1').then(p => !!p)", timeout=10000)
    office.uncheck('#projs input[data-pid="job1"]'); office.wait_for_timeout(100); sync(office); sync(a)
    assert not crew.box.history or all(h['side'] for h in crew.box.history) or len(crew.box.history) < 5
    assert cp(a, 1) and cp(office, 1)                                             # both keep their copy
    a.evaluate("ftSaveSoilTest({id:'t9', projectId:'job1'})"); n = len(crew.box.items); sync(a)
    assert len(crew.box.items) == n                                              # and nothing more is sent


def test_home_shows_status_and_tools_send(crew):
    office = crew.office(); a = crew.phone(office, 'Ana')
    a.goto(a.base + 'beta/index.html')
    a.wait_for_function("/Crew 905: up to date/.test(document.getElementById('syncTitle').textContent)", timeout=10000)
    a.goto(a.base + 'beta/soilcompaction.html')
    a.wait_for_function("typeof FTSync !== 'undefined'")
    a.evaluate("async () => { await ftSaveSoilTest({id:'t5', projectId:'job1', density:91}); }")
    for _ in range(50):
        if a.evaluate("FTSync.run().then(s => !!s && s.items['job1|soilTests|t5'] !== undefined)"):
            break
        a.wait_for_timeout(100)
    sync(office)
    assert office.evaluate("ftGetSoilTest('t5')")['density'] == 91
