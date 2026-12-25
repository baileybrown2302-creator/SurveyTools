"""Backup / Restore carries everything on a device (beta: db.js ftBackupOther / ftRestoreOther, lib/fullbackup.js, Project Manager).
A device with known data, also outside any project, is backed up and restored on an empty one through the real buttons, and the two
databases are compared record by record. "Back up now" leaves out pictures only; the full backup (.zip) leaves out nothing."""
import io, json, re, zipfile

import pytest
from conftest import open_beta_with_sample

SEED = """async () => {
  const pic = (n, type) => { const u = new Uint8Array(5000 + n); for (let i = 0; i < u.length; i++) u[i] = (i * 7 + n) & 255; return new Blob([u], { type }); };
  await ftSaveProject({ id: 'pA', name: 'No alignment', contractNumber: '3999' });
  await ftSaveProject({ id: 'pB', name: 'Archived', archived: true });
  await ftSaveControlPoint({ id: 'cpA', projectId: 'pA', name: 'CP 1', elevation: 4650.123 });
  // not in any project
  await ftSaveLevelProject({ id: 'gone', name: 'Old leveling' });
  await ftSaveLevelLoop({ id: 'loose', projectId: 'gone', name: 'Loose loop', rows: [{ bs: 5.123 }] });
  await ftSaveCompactionTest({ id: 'ct', projectId: null, depth: 2 });
  await ftSaveSoilTest({ id: 'st', projectId: null, nuclearSetNo: 7 });
  await ftSaveBidContract({ id: 'bid', contractNo: '4001', items: [{ no: '2020935', qty: 12.5 }] });
  await ftSaveAlignment({ id: 'al0', name: 'Loose', els: [], updatedAt: 5 });
  await ftSaveGradeHistory([{ id: 'g1', ts: 1, r: 2.5 }]); await ftSaveAreaTotals([{ id: 'a1', v: 10 }]);
  await ftSetSetting('ftInitials', 'BB');
  await ftSetSetting('ftSliExport', { projId: 'pA', maps: { pA: { pole: '6230100' } }, global: { box: '6230200' } });
  await ftSetSetting('ftSyncCfg', { token: 'this device only' });
  const s = await ftGetSetting('ftStationing');
  s.g.decl = 11.9;
  s.p.pA = { zone: 'NV_E', units: 'usft', cf: 1.0002, stakeListId: 'l1', stakeLists: [{ id: 'l1', name: 'Curb' }], stakeList: [{ id: 's1', name: 'PT 1', sta: 100, off: 5 }] };
  await ftSetSetting('ftStationing', s);
  // pictures
  await ftSaveStructureLists({ projectId: 'pA', lists: [] });
  await ftSaveSchedulePhoto({ id: 'sp1', itemId: ftStructPhotoItem('pA', 'R-1:1'), projectId: 'pA', at: 'x', blob: pic(1, 'image/jpeg') });
  await ftSaveScheduleItem({ id: 'it1', projectId: 'pA', itemNo: '01', schedule: 'Lighting' });
  await ftSaveSchedulePhoto({ id: 'sp2', itemId: 'it1', projectId: 'pA', at: 'x', blob: pic(2, 'image/jpeg') });
  await ftSetSetting('ftSheetImg:sh1', pic(3, 'image/png'));
  await ftSetSetting('ftSheetLayers:pA', { projectId: 'pA', updatedAt: 9, file: 'p.pdf', look: 'auto', types: {}, sheets: [{ id: 'sh1', at: 1, file: 'p.pdf', page: 1, part: 0, on: true, imgW: 4500, imgH: 2900 }] });
  for (const [id, projId, stored] of [['f1', 'pA', true], ['f2', 'pA', true], ['f3', '', false]]) {
    await FTAlign.apPut('photos', { id, projId, stored, fileName: 'STA 1+00 \\u00b1 5 LT.jpg', desc: 'caf\\u00e9', takenAt: 1, thumb: 'data:,' });   // two photos with one name
    if (stored) { await FTAlign.apPut('blobs', pic(id === 'f1' ? 10 : 11, 'image/jpeg'), id + ':orig'); await FTAlign.apPut('blobs', pic(id === 'f1' ? 20 : 21, 'image/jpeg'), id + ':stamp'); }
  }
}"""

# Every record of both databases, pictures as size + checksum
DUMP = """async () => {
  const fix = async v => { if (!(v instanceof Blob)) return v; const h = new Uint8Array(await crypto.subtle.digest('SHA-1', await v.arrayBuffer())); return v.type + ' ' + v.size + ' ' + Array.from(h).join(); };
  const out = {};
  for (const db of [await ftOpenDB(), await FTAlign.apDB()]) for (const st of db.objectStoreNames) {
    const get = m => new Promise(ok => { const r = db.transaction(st).objectStore(st)[m](); r.onsuccess = () => ok(r.result); });
    const keys = await get('getAllKeys'), vals = await get('getAll');
    for (let i = 0; i < keys.length; i++) {
      let v = vals[i]; v = v && v.blob ? { ...v, blob: await fix(v.blob) } : await fix(v);
      out[st + '/' + keys[i]] = JSON.parse(JSON.stringify(v));
    }
  }
  return out;
}"""
CLEAR = """async () => {
  for (const db of [await ftOpenDB(), await FTAlign.apDB()]) for (const st of db.objectStoreNames)
    await new Promise(ok => { const tx = db.transaction(st, 'readwrite'); tx.objectStore(st).clear(); tx.oncomplete = ok; });
  for (const k of ['betaSeed', 'betaSeedSched', 'betaSeedStruct']) await ftSetSetting(k, 1);
}"""
DEVICE_ONLY = re.compile(r'^settings/(betaSeed|ftSyncCfg|ftLastBackup)')
PICTURES = re.compile(r'^(photos|blobs|schedulePhotos)/|^settings/ftSheet')


def device(new_page, seed):
    pg = new_page(downloads=True)
    open_beta_with_sample(pg)
    pg.wait_for_function("window.ftGetSetting && ftGetSetting('betaSeedStruct', null)")
    pg.goto(pg.base + 'beta/project_manager.html')
    pg.evaluate(SEED if seed else CLEAR)
    return pg


def dump(pg, skip=()):
    d = {k: v for k, v in pg.evaluate(DUMP).items() if not any(r.search(k) for r in (DEVICE_ONLY, *skip))}
    for p in d['settings/ftStationing']['p'].values():   # what is being staked right now doesn't travel
        for k in ('target', 'lockId', 'stakeActive'):
            p.pop(k, None)
    return d


def full_backup(pg, path):
    pg.click('text=Full backup')
    pg.click('#fullBtn')
    pg.wait_for_function("document.getElementById('fullBtn').textContent === 'Save file' || /failed/.test(document.getElementById('fullStatus').textContent)")
    assert '3 Station Photos, 3 other pictures' in pg.inner_text('#fullStatus')
    with pg.expect_download() as dl:
        pg.click('#fullBtn')
    dl.value.save_as(path)
    pg.click('#fullBackupModal >> text=Close')
    return path


def restore(pg, path):
    pg.evaluate('openBackupRestore()')
    pg.set_input_files('#restoreFileInput', str(path))
    pg.wait_for_function("!/Reading|No file/.test(document.getElementById('restoreFileStatus').textContent)")
    if pg.is_enabled('#backupRestoreConfirmBtn'):
        pg.click('#backupRestoreConfirmBtn')
        pg.wait_for_function("document.getElementById('backupRestoreModal').classList.contains('hidden') || /stopped/.test(document.getElementById('restoreFileStatus').textContent)")
    return pg.inner_text('#toast') if not pg.is_visible('#backupRestoreModal') else pg.inner_text('#restoreFileStatus')


def test_full_backup_moves_everything(new_page, tmp_path):
    a = device(new_page, True)
    path = full_backup(a, tmp_path / 'full.zip')
    z = zipfile.ZipFile(path)
    assert z.testzip() is None and len([n for n in z.namelist() if n.startswith('station-photos/')]) == 4
    assert 'this device only' not in z.read('backup.json').decode()
    b = device(new_page, False)
    assert restore(b, path).startswith('Restored')
    want, got = dump(a), dump(b)
    assert sorted(got) == sorted(want)
    assert [k for k in want if got[k] != want[k]] == []
    # the same file again changes nothing
    assert restore(b, path).startswith('Restored: 0 added, ')
    assert dump(b) == got


def test_back_up_now_leaves_out_only_pictures(new_page, tmp_path):
    a = device(new_page, True)
    path = tmp_path / 'b.json'
    path.write_text(json.dumps(a.evaluate('ftBackupEverything()')))
    b = device(new_page, False)
    restore(b, path)
    want, got = dump(a, [PICTURES]), dump(b)
    assert sorted(got) == sorted(want)
    assert [k for k in want if got[k] != want[k]] == []


def test_restore_keeps_what_the_device_has(new_page, tmp_path):
    a = device(new_page, True)
    path = tmp_path / 'b.json'
    path.write_text(json.dumps(a.evaluate('ftBackupEverything()')))
    b = device(new_page, False)
    b.evaluate("""async () => {
      await ftSaveSoilTest({ id: 'st', projectId: null, nuclearSetNo: 8 });   // changed here later
      await ftSetSetting('ftInitials', 'ZZ'); await ftSaveAreaTotals([{ id: 'mine', v: 3 }]);
      await ftSetSetting('ftSliExport', { projId: 'x', maps: { pA: { pole: 'mine' } } });
      await ftSetSetting('ftStationing', { g: { projId: 'pA' }, p: { pA: { zone: 'NV_C', units: 'usft', cf: 1, stakeList: [], stakeLists: [{ id: 'e', name: 'List 1' }], stakeListId: 'e' } } });
    }""")
    restore(b, path)
    d = dump(b)
    assert d['soilTests/st']['nuclearSetNo'] == 8 and d['settings/ftInitials'] == 'ZZ'
    assert 'areaTotals/a1' not in d and 'areaTotals/mine' in d
    assert d['settings/ftSliExport'] == {'projId': 'x', 'maps': {'pA': {'pole': 'mine'}}, 'global': {'box': '6230200'}}
    s = d['settings/ftStationing']['p']['pA']
    assert s['zone'] == 'NV_C' and [p['name'] for p in s['stakeList']] == ['PT 1']


@pytest.mark.parametrize('damage', ['cut', 'picture'])
def test_damaged_file_is_refused(new_page, tmp_path, damage):
    a = device(new_page, True)
    data = bytearray(full_backup(a, tmp_path / 'full.zip').read_bytes())
    if damage == 'cut':
        data = data[:-3000]
    else:
        i = zipfile.ZipFile(io.BytesIO(bytes(data))).getinfo('station-photos/originals/STA 1+00 _ 5 LT.jpg').header_offset
        data[i + 200] ^= 1
    path = tmp_path / 'bad.zip'
    path.write_bytes(data)
    b = device(new_page, False)
    assert 'incomplete or was changed' in restore(b, path)
    assert not b.evaluate("FTAlign.apGet('photos', 'f1').then(x => !!x)")
