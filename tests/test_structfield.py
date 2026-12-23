"""Field status of the structure list notes (Beta): status, date, initials, note and photos on structures.html, the
status on the map pop-up, how marks hold when the plan set is read again, and how two phones' marks merge."""
import os
from conftest import DATA, open_beta_with_sample

P = 'beta_test'
KEY = "S|ROADWAY||3||2|'S1' 12+40 RT"
PNG = os.path.join(os.path.dirname(DATA), '..', 'icon.png')


def open_lists(pg, extra=''):
    open_beta_with_sample(pg)
    pg.evaluate("ftSetSetting('ftInitials', 'BB')")
    pg.goto(pg.base + f'beta/structures.html?project={P}{extra}')
    pg.wait_for_selector('.note-card')


def test_same_steps_as_schedules(new_page):
    pg = new_page(); open_lists(pg)
    pg.add_script_tag(url='lib/schedules.js')
    assert pg.evaluate("JSON.stringify(FTStruct.STATUSES) === JSON.stringify(FTSched.STATUSES)")


def test_mark_note_photo_and_filter(new_page):
    pg = new_page(); open_lists(pg)
    card = pg.locator('.note-card', has_text='INSTALL SIGN (R2-1')
    assert card.get_attribute('data-key') == KEY
    card.locator('.pill').click()
    pg.click('#noteSheet [data-st="installed"]')
    pg.wait_for_selector('#noteSheet .stbtn.on[data-st="installed"]')
    assert 'BB' in pg.inner_text('#noteSheet .hist')
    pg.fill('#noteBox', 'Post moved 2 ft <b>')
    pg.set_input_files('#photoInput', PNG)
    pg.wait_for_selector('#photoBox .ph img')
    pg.click('#noteSheet .x')
    # the note is saved as the sheet closes: a reload in the same moment would cut that off
    pg.wait_for_function("async ([p, k]) => { const f = await ftGetStructField(p); return f && f.notes[k] && f.notes[k].note; }", arg=[P, KEY])
    pg.reload(); pg.wait_for_selector('.note-card')
    card = pg.locator('.note-card', has_text='INSTALL SIGN (R2-1')
    assert 'Installed' in card.inner_text() and '1 photo' in card.inner_text()
    card.locator('.note-header').click()
    assert 'BB' in card.locator('.field-row').inner_text() and 'Post moved 2 ft <b>' in card.inner_text()
    # filter by status
    pg.click('#stChips [data-st="installed"]')
    assert pg.locator('.note-card').count() == 1
    pg.click('#stChips [data-st="issue"]')
    assert 'No notes with this status' in pg.inner_text('#out')
    # delete the photo
    pg.click('#stChips [data-st="all"]')
    pg.on('dialog', lambda d: d.accept())
    pg.locator('.note-card', has_text='INSTALL SIGN (R2-1').locator('.pill').click()
    pg.click('#photoBox .ph button')
    pg.wait_for_function("!document.querySelector('#photoBox .ph')")
    assert pg.evaluate(f"ftCountStructPhotos('{P}')") == {}


def test_first_mark_asks_for_initials(new_page):
    pg = new_page(); open_lists(pg)
    pg.evaluate("ftSetSetting('ftInitials', '')")
    pg.on('dialog', lambda d: d.accept('jd'))
    pg.locator('.note-card .pill').first.click()
    pg.click('#noteSheet [data-st="staked"]')
    pg.wait_for_selector('#noteSheet .stbtn.on[data-st="staked"]')
    assert 'JD' in pg.inner_text('#noteSheet .hist')
    # text still being typed is kept when a status button or Close is tapped without leaving the box (iPhone)
    pg.evaluate("document.getElementById('noteBox').value = 'typed'; setStatus('installed')")
    pg.wait_for_selector('#noteSheet .stbtn.on[data-st="installed"]')
    assert pg.input_value('#noteBox') == 'typed'
    pg.evaluate("document.getElementById('noteBox').value = 'typed more'; closeNote()")
    pg.wait_for_function("document.getElementById('out').textContent.includes('typed more')")


def test_bid_items_done_one_at_a_time(new_page):
    pg = new_page(); open_lists(pg, '&tab=drainage')
    card = pg.locator('.note-card').first
    card.locator('.note-header').click()
    box = card.locator('.tickbox input')
    assert box.count() == 2
    box.nth(0).click()
    pg.wait_for_selector('.note-card .pill:text-is("1 of 2 done")')
    assert 'BB' in card.locator('.item-row.done').inner_text() and card.locator('.item-row.done').count() == 1
    pg.click('#stChips [data-st="partial"]'); assert pg.locator('.note-card').count() == 1
    pg.click('#stChips [data-st="all"]')
    # the last one makes the note Installed; taking one off makes it part done again
    card.locator('.pill').click()
    pg.locator('#noteItems .tickbox input').nth(1).click()
    pg.wait_for_selector('#noteSheet .stbtn.on[data-st="installed"]')
    pg.locator('#noteItems .tickbox input').nth(0).click()
    pg.wait_for_selector('#noteItems h4:has-text("1 of 2")')
    assert pg.locator('#noteSheet .stbtn.on').count() == 0
    # Installed on the whole note is every item; Staked out asks first, then takes the marks off
    pg.click('#noteSheet [data-st="installed"]'); pg.wait_for_selector('#noteItems h4:has-text("2 of 2")')
    said = []
    pg.on('dialog', lambda d: (said.append(d.message), d.accept()))
    pg.click('#noteSheet [data-st="staked"]'); pg.wait_for_selector('#noteItems h4:has-text("0 of 2")')
    assert '2 bid items' in said[0]
    pg.click('#noteSheet .x')
    # by bid item: the same marks
    pg.click('#viewSeg button[data-v="item"]')
    c = pg.locator('.note-card', has_text='603 0170'); c.locator('.note-header').click()
    c.locator('.tickbox input').first.click()
    pg.wait_for_selector('.note-card .item-done:has-text("1 of 2 notes done")')


def test_note_state_rules_and_item_merge(new_page):
    pg = new_page(); open_lists(pg)
    r = pg.evaluate("""() => {
      const at = d => `2026-12-${d}T10:00:00.000Z`, h = (status, d, items) => ({ status, at: at(d), by: 'BB', items }), m = (done, d) => ({ done, at: at(d), by: 'JD' });
      const s = (f, ks) => { const x = FTStruct.noteState(f, ks); return [x.k, [...x.done.keys()].join(), x.by]; }, ks = ['a', 'b'];
      const A = { history: [h('installed', 10, ks)], items: { a: m(false, 12) }, note: '', updatedAt: 1 }, B = { history: [h('installed', 10, ks)], items: { a: m(true, 11), b: m(false, 13) }, note: '', updatedAt: 2 };
      const ab = ftMergeStructNote(A, B), ba = ftMergeStructNote(B, A);
      return { none: s(undefined, ks), old: s({ history: [{ status: 'installed', at: at(10), by: 'BB' }] }, ks), added: s({ history: [h('inspected', 10, ks)] }, ['a', 'b', 'c']),
        issue: s({ history: [h('issue', 12, ks)], items: { a: m(true, 11) } }, ks), staked: s({ history: [h('staked', 12, ks)], items: { a: m(true, 11) } }, ks),
        ticks: s({ history: [h('staked', 10, ks)], items: { a: m(true, 11), b: m(true, 12) } }, ks), off: s({ history: [h('installed', 10, ['a'])], items: { a: m(false, 11) } }, ['a']),
        noItems: s({ history: [h('installed', 10, [])] }, []), same: _ftSameJson(ab) === _ftSameJson(ba), merged: [ab.items.a.done, ab.items.b.done] }; }""")
    assert r['none'] == ['not_started', '', '']
    assert r['old'] == ['installed', 'a,b', 'BB']
    assert r['added'][:2] == ['partial', 'a,b']                   # a bid item the new plans added is still to do
    assert r['issue'] == ['issue', 'a', 'BB'] and r['staked'] == ['staked', '', 'BB']
    assert r['ticks'] == ['installed', 'a,b', 'JD'] and r['off'] == ['not_started', '', 'JD']
    assert r['noItems'][0] == 'installed'
    assert r['same'] and r['merged'] == [False, False]


def test_several_at_once(new_page):
    pg = new_page(); open_lists(pg, '&tab=drainage')
    pg.click('#selectBtn')
    pg.locator('.note-header').first.click()
    assert '1 selected' in pg.inner_text('#bulkBar')
    pg.click('#bulkBar .stbtn >> nth=0')
    assert '2 selected' in pg.inner_text('#bulkBar')
    pg.click('#bulkBar [data-st="inspected"]')
    pg.wait_for_function("document.querySelectorAll('.note-card.marked').length === 2")
    pg.click('#selectBtn')
    assert not pg.is_visible('#bulkBar')
    f = pg.evaluate(f"ftGetStructField('{P}')")['notes']
    assert len(f) == 2 and all(x['status'] == 'inspected' and x['history'][0]['by'] == 'BB' for x in f.values())


def test_marks_hold_when_plans_are_read_again(new_page):
    pg = new_page(); open_lists(pg)
    r = pg.evaluate("""async P => {
      const lists = (await ftGetStructureLists(P)).lists, L = lists[0], keys = () => [...FTStruct.matchField(lists, {}).rows.keys()], k = keys();
      const mark = i => ({ key: k[i], ref: FTStruct.refOf(L, L.rows[i]) });
      await ftUpdateStructNotes(P, [mark(0), mark(1), mark(3)], { status: 'installed', by: 'BB' });
      const notes = (await ftGetStructField(P)).notes;
      L.rows.unshift({ ...L.rows[0], id: 'new', note: '9', sta: "'S1' 9+00" });   // a new note first: positions shift
      L.rows[2].sta = "'S1' 12+45 RT";                                             // note 2 moved
      L.rows[4].desc = 'SOMETHING ELSE'; L.rows[4].sta = "'S1' 23+00";             // the same number for other work
      const m = FTStruct.matchField(lists, notes), at = i => [...m.rows].find(([, x]) => x.r === L.rows[i]);
      const out = { k, k1: at(1), k2: at(2), k4: at(4)[0], lost: m.lost };
      await ftSaveStructureLists({ projectId: P, lists }); return out; }""", P)
    assert r['k1'][0] == r['k'][0] and not r['k1'][1]['changed']
    assert r['k2'][0] == r['k'][1] and r['k2'][1]['changed']
    assert r['lost'] == [r['k'][3]] and r['k4'] != r['k'][3]
    pg.reload(); pg.wait_for_selector('.note-card')
    assert 'Not on the plans any more' in pg.inner_text('#out')
    assert pg.locator('.note-card.lost').count() == 1
    pg.locator('.note-card.lost .pill').click()
    pg.wait_for_selector('#noteModal:not(.hidden)')
    assert 'no matching note' in pg.inner_text('#noteSheet')
    pg.click('#noteSheet .x')
    pg.locator('.note-card', has_text='INSTALL SIGN (R2-1').locator('.pill').click()
    pg.wait_for_selector('#noteModal:not(.hidden)')
    assert '12+40' in pg.inner_text('#noteSheet .list-warn')


def test_two_phones_merge_note_by_note(new_page):
    pg = new_page(); open_lists(pg)
    r = pg.evaluate("""async P => {
      const h = (status, d, by) => ({ status, at: `2026-12-${d}T10:00:00.000Z`, by }), t = d => Date.parse(`2026-12-${d}T10:00:00Z`);
      const a = { both: { status: 'installed', history: [h('staked', 20, 'BB'), h('installed', 21, 'BB')], note: 'mine', noteAt: t(23), noteBy: 'BB', updatedAt: t(23) }, onlyA: { status: 'issue', history: [h('issue', 20, 'BB')], note: '', updatedAt: t(20) } };
      const b = { both: { status: 'inspected', history: [h('staked', 20, 'BB'), h('inspected', 22, 'JD')], note: 'old', noteAt: t(20), noteBy: 'JD', updatedAt: t(22) }, onlyB: { status: 'staked', history: [h('staked', 20, 'JD')], note: '', updatedAt: t(20) } };
      const run = async (x, y) => { await ftSetSetting('ftStructField:' + P, { projectId: P, updatedAt: 1, notes: structuredClone(x) }); const n = await ftMergeStructField(P, { notes: y }); return { n, notes: (await ftGetStructField(P)).notes }; };
      const ab = await run(a, b), ba = await run(b, a), again = await ftMergeStructField(P, { notes: ab.notes });
      return { ab, again, same: _ftSameJson(ab.notes) === _ftSameJson(ba.notes) && ab.notes.both.updatedAt === ba.notes.both.updatedAt }; }""", P)
    both = r['ab']['notes']['both']
    assert both['status'] == 'inspected' and [x['status'] for x in both['history']] == ['staked', 'installed', 'inspected']
    assert both['note'] == 'mine' and set(r['ab']['notes']) == {'both', 'onlyA', 'onlyB'}
    assert r['ab']['n'] == {'added': 1, 'updated': 1, 'same': 0, 'kept': 0}
    assert r['same'] and r['again'] == {'added': 0, 'updated': 0, 'same': 3, 'kept': 0}


def test_marks_and_photos_travel_in_a_backup(new_page):
    pg = new_page(); open_lists(pg)
    pg.locator('.note-card', has_text='INSTALL SIGN (R2-1').locator('.pill').click()
    pg.set_input_files('#photoInput', PNG); pg.wait_for_selector('#photoBox .ph img')
    pg.click('#noteSheet [data-st="installed"]'); pg.wait_for_selector('#noteSheet .stbtn.on[data-st="installed"]')
    r = pg.evaluate("""async P => {
      const of = pkg => pkg.projects.find(p => p.project.id === P);
      const plain = of(await ftBackupEverything()), pkg = JSON.parse(JSON.stringify(await ftBackupEverything({ schedulePhotos: true })));
      await ftDeleteSchedulesForProject(P);
      const gone = [await ftGetStructField(P), await ftCountStructPhotos(P)];
      await ftImportSelected(pkg, null); await ftImportSelected(pkg, null);
      return { plain: !!plain.structField && !plain.structPhotos, gone, f: (await ftGetStructField(P)).notes, n: await ftCountStructPhotos(P) }; }""", P)
    assert r['plain'] and r['gone'] == [None, {}]
    assert r['f'][KEY]['status'] == 'installed' and list(r['n'].values()) == [1]
    pg.goto(pg.base + 'beta/project_manager.html')
    pg.evaluate("openBackupExport()")
    pg.wait_for_selector('#schedPhotosRow:not(.hidden)')


def test_map_popup_shows_status_and_opens_the_note(new_page):
    pg = new_page(); open_lists(pg)
    pg.locator('.note-card', has_text='Sheet 3 \u00b7 Note D1').locator('.pill').click()
    pg.click('#noteSheet [data-st="installed"]'); pg.wait_for_selector('#noteSheet .stbtn.on[data-st="installed"]')
    pg.goto(pg.base + f'beta/stationing.html?project={P}&tab=nav')
    pg.wait_for_function("document.querySelectorAll('.ftmap-str').length >= 1", timeout=15000)
    pg.evaluate("""() => { const m = FTMap.mapOf(document.querySelector('.ftmap.leaflet-container'));
      m.eachLayer(l => { if (l._ft && l._ft.title === 'SHT3-D1' && l.getLatLng) { m.setView(l.getLatLng(), 22, { animate: false });
        l.fire('click', { latlng: l.getLatLng(), containerPoint: m.latLngToContainerPoint(l.getLatLng()) }); } }); }""")
    pop = pg.locator('.leaflet-popup', has_text='18-INCH CULVERT')
    pop.wait_for()
    assert 'Installed' in pop.inner_text() and 'BB' in pop.inner_text()
    pop.locator('.ftmap-strst').click()
    pg.wait_for_selector('#noteModal:not(.hidden)')
    assert '18-INCH CULVERT' in pg.inner_text('#noteSheet')



def test_home_search_finds_the_field_note(new_page):
    pg = new_page(); open_lists(pg)
    pg.evaluate("a => ftUpdateStructNotes(a[0], [{ key: a[1], ref: { label: 'Roadway Structure List', sheet: '3', note: '2', desc: 'INSTALL SIGN' } }], { note: 'Post hit a boulder', by: 'BB' })", [P, KEY])
    pg.goto(pg.base + 'beta/index.html')
    pg.fill('#homeSearch', 'boulder'); pg.click('section[data-kind="struct"] .fs-hit')
    pg.wait_for_selector('#noteModal:not(.hidden)')
    assert pg.input_value('#noteBox') == 'Post hit a boulder'
