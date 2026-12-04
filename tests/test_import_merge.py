"""Importing (Transfer and Project Manager Restore): newer copy wins.

Saves stamp updatedAt. On import a record that's already here is replaced only when the incoming copy
was saved later; identical copies count as up to date; this device's newer copy is kept.
"""

SETUP = """async () => {
    await ftSaveProject({ id: 'mp', name: 'Merge Test', created: '2026-12-01' });
    await ftSaveControlPoint({ id: 'cp1', projectId: 'mp', name: 'CP 1', n: 100, e: 200, z: 50 });
    await ftSaveControlPoint({ id: 'cp2', projectId: 'mp', name: 'CP 2', n: 110, e: 210, z: 51 });
    await ftSaveMaterials({ id: 'mp', projectId: 'mp', materials: [
        { category: 'HMA', hma_id: 'Mix A', rice: 2.45 }, { category: 'HMA', hma_id: 'Mix B', rice: 2.50 }] });
    const sel = [{ projectId: 'mp', levelLoops: [], controlPoints: ['cp1', 'cp2'], stakeSessions: [], materialIndices: [0, 1],
        compactionTests: [], soilTests: [], bidContracts: [], alignments: [] }];
    return { pkg: await ftExportSelected(sel), sel };
}"""


def _cp(pg, cid):
    return pg.evaluate("id => ftGetControlPoint(id)", cid)


def test_saves_are_stamped(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SETUP)
    a = _cp(pg, 'cp1')['updatedAt']
    assert isinstance(a, (int, float)) and a > 1.7e12
    pg.wait_for_timeout(5)
    pg.evaluate("async () => { const p = await ftGetControlPoint('cp1'); p.z = 52; await ftSaveControlPoint(p); }")
    assert _cp(pg, 'cp1')['updatedAt'] > a
    # Settings are not records and are left alone
    pg.evaluate("ftSetSetting('x', { a: 1 })")
    assert pg.evaluate("ftGetSetting('x')") == {'a': 1}


def test_newer_copy_wins(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    out = pg.evaluate("""async () => {
        const { pkg, sel } = await (%s)();
        const pd = pkg.projects[0];
        const later = Date.now() + 60000;
        // Incoming: cp1 edited later on the other device, cp2 unchanged, cp3 new, Mix B edited, Mix C new
        const cp1 = pd.controlPoints.find(c => c.id === 'cp1');
        cp1.z = 99; cp1.updatedAt = later;
        pd.controlPoints.push({ id: 'cp3', projectId: 'mp', name: 'CP 3', n: 1, e: 2, z: 3, updatedAt: later });
        sel[0].controlPoints.push('cp3');
        pd.materials = { ...pd.materials, updatedAt: later, materials: [pd.materials.materials[0],
            { category: 'HMA', hma_id: 'Mix B', rice: 2.51 }, { category: 'HMA', hma_id: 'Mix C', rice: 2.6 }] };
        sel[0].materialIndices = [0, 1, 2];
        const pkgText = JSON.stringify(pkg);   // as it travels
        const first = await ftImportSelected(JSON.parse(pkgText), sel);
        // Importing the same thing again changes nothing
        const again = await ftImportSelected(JSON.parse(pkgText), sel);
        return { first, again, text: ftImportSummaryText(first), mats: (await ftGetMaterials('mp')).materials };
    }""" % SETUP)
    f = out['first'][0]
    assert (f['added'], f['updated'], f['kept']) == (2, 2, 0), out   # cp3 + Mix C; cp1 + Mix B
    assert f['skipped'] == f['same']
    assert _cp(pg, 'cp1')['z'] == 99
    assert _cp(pg, 'cp3')['name'] == 'CP 3'
    assert [m['rice'] for m in out['mats']] == [2.45, 2.51, 2.6]
    a = out['again'][0]
    assert (a['added'], a['updated'], a['kept']) == (0, 0, 0), out
    assert out['text'].startswith('2 added, 2 updated, ')
    assert 'kept' not in out['text']


def test_this_devices_newer_copy_is_kept(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    out = pg.evaluate("""async () => {
        const { pkg, sel } = await (%s)();
        // After the export, this device edits cp2 and Mix A
        await new Promise(r => setTimeout(r, 5));
        const p = await ftGetControlPoint('cp2'); p.name = 'CP 2 fixed'; await ftSaveControlPoint(p);
        const m = await ftGetMaterials('mp'); m.materials[0].rice = 2.47; await ftSaveMaterials(m);
        const s = await ftImportSelected(JSON.parse(JSON.stringify(pkg)), sel);
        return { s, text: ftImportSummaryText(s), mats: (await ftGetMaterials('mp')).materials };
    }""" % SETUP)
    s = out['s'][0]
    assert s['updated'] == 0 and s['kept'] == 2 and s['added'] == 0, out
    assert _cp(pg, 'cp2')['name'] == 'CP 2 fixed'
    assert out['mats'][0]['rice'] == 2.47
    assert '2 kept (the copy here was newer)' in out['text']


def test_records_from_before_stamping(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    out = pg.evaluate("""async () => {
        // Saved by an older version: no updatedAt here
        await _ftPutRaw('projects', { id: 'old', name: 'Old' });
        await _ftPutRaw('controlPoints', { id: 'o1', projectId: 'old', name: 'O1', z: 1 });
        await _ftPutRaw('controlPoints', { id: 'o2', projectId: 'old', name: 'O2', z: 1 });
        const pkg = { format: 'surveytoolsbackup-v1', projects: [{ project: { id: 'old', name: 'Old' },
            controlPoints: [
                { id: 'o1', projectId: 'old', name: 'O1', z: 2 },                          // old file, also unstamped: keep ours
                { id: 'o2', projectId: 'old', name: 'O2', z: 3, updatedAt: Date.now() } // edited since stamping: take it
            ] }] };
        const s = await ftImportSelected(pkg, null);
        return { s, o1: await ftGetControlPoint('o1'), o2: await ftGetControlPoint('o2') };
    }""")
    s = out['s'][0]
    assert out['o1']['z'] == 1 and out['o2']['z'] == 3
    assert (s['updated'], s['kept'], s['same']) == (1, 1, 1), out   # the project record is the same


def test_restore_toast_shows_the_counts(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SETUP)
    pg.evaluate("showToast(ftImportSummaryText([{ added: 1, updated: 2, same: 3, kept: 4 }]))")
    t = pg.locator('#toast')
    assert t.inner_text() == '1 added, 2 updated, 3 already up to date, 4 kept (the copy here was newer)'
    box = t.bounding_box()
    assert box['x'] >= 0 and box['x'] + box['width'] <= 430   # wraps on a phone instead of running off


ALIGN_SETUP = """async () => {
    await ftSaveProject({ id: 'mp', name: 'Merge Test', created: '2026-12-01' });
    const els = [{ t: 'L', s: { x: 0, y: 0 }, e: { x: 0, y: 1000 } }];
    await FTAlign.apPut('alignments', { id: 'al1', projId: 'mp', name: 'CL A', units: 'usft', staStart: 0, els, eqs: [], visible: true });
    const sel = [{ projectId: 'mp', levelLoops: [], controlPoints: [], stakeSessions: [], materialIndices: [],
        compactionTests: [], soilTests: [], bidContracts: [], alignments: ['al1'] }];
    return { pkg: JSON.parse(JSON.stringify(await ftExportSelected(sel))), sel };
}"""


def test_alignment_stamped_only_when_it_changes(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    out = pg.evaluate("""async () => {
        await (%s)();
        const a0 = await ftGetAlignment('al1');
        await new Promise(r => setTimeout(r, 5));
        // Hiding it on the map (what Station / Offset does) is not a change
        await FTAlign.apPut('alignments', { ...a0, visible: false });
        const a1 = await ftGetAlignment('al1');
        await new Promise(r => setTimeout(r, 5));
        await FTAlign.apPut('alignments', { ...a1, staStart: 500 });
        const a2 = await ftGetAlignment('al1');
        return { t0: a0.updatedAt, t1: a1.updatedAt, v1: a1.visible, t2: a2.updatedAt };
    }""" % ALIGN_SETUP)
    assert out['t0'] > 1.7e12
    assert out['t1'] == out['t0'] and out['v1'] is False
    assert out['t2'] > out['t0']


def test_alignment_newer_wins_and_keeps_show_hide(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    out = pg.evaluate("""async () => {
        const { pkg, sel } = await (%s)();
        const res = {};
        // Same copy back: up to date
        res.same = (await ftImportSelected(pkg, sel))[0];
        // This phone hides it; the other phone (later) fixes the start station
        const here = await ftGetAlignment('al1');
        await FTAlign.apPut('alignments', { ...here, visible: false });
        const a = pkg.projects[0].alignments[0];
        a.staStart = 1200; a.updatedAt = Date.now() + 60000; a.visible = true;
        res.newer = (await ftImportSelected(pkg, sel))[0];
        res.afterNewer = await ftGetAlignment('al1');
        // An older copy doesn't undo it
        a.staStart = 0; a.updatedAt = 1;
        res.older = (await ftImportSelected(pkg, sel))[0];
        res.afterOlder = await ftGetAlignment('al1');
        return res;
    }""" % ALIGN_SETUP)
    assert out['same']['same'] >= 2 and out['same']['updated'] == 0, out          # project + alignment
    assert out['newer']['updated'] == 1, out
    assert out['afterNewer']['staStart'] == 1200
    assert out['afterNewer']['visible'] is False                                   # this phone's choice stays
    assert out['older']['kept'] == 1 and out['afterOlder']['staStart'] == 1200, out
