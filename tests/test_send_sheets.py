"""Plan sheets on the map in Send to crew, Backup / Restore and Transfer (db.js planSheets, lib/sheetlayers.js stamps).
Sheets are made up in the page: a line drawing (sent as a small gray PNG) and a colored one (stays a JPEG)."""
import json

SEED = """async () => {
  await ftSaveProject({id:'ps1', name:'Sheets Job', contractNumber:'3999', created:'2026-12-01'});
  await ftSaveControlPoint({id:'ps_cp', projectId:'ps1', name:'CP 1'});
  await ftSaveAlignment({id:'ps_al', projId:'ps1', name:'CL', staStart:0, els:[{t:'L', s:{x:2000, y:1000}, e:{x:2000, y:3000}}], eqs:[]});
  const draw = (colored) => new Promise(ok => {
    const c = document.createElement('canvas'); c.width = 4500; c.height = 2900; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 4500, 2900);
    if (colored) { x.fillStyle = '#d02020'; x.fillRect(0, 0, 2000, 2900); }
    x.strokeStyle = '#000'; x.fillStyle = '#000'; x.lineWidth = 6; x.font = '40px sans-serif';
    for (let i = 0; i < 40; i++) { x.beginPath(); x.moveTo(100, 100 + i * 60); x.lineTo(4300, 300 + i * 50); x.stroke(); x.fillText('NOTE ' + i, 2500, 90 + i * 60); }
    x.fillRect(4000, 2400, 300, 300);
    c.toBlob(ok, 'image/jpeg', 0.82);
  });
  const sheet = (id, page, at) => ({ id, at, file: 'plans.pdf', page, part: 0, sheetNo: 'R-' + page, title: '', type: 'roadway', on: true, W: 1224, H: 792, imgW: 4500, imgH: 2900,
    fit: { T: { a: 0.5, b: 0, tx: 1700, ty: 2200 }, alignId: 'ps_al', alignName: 'CL', n: 5 }, clip: [[30, 20], [1194, 20], [1194, 772], [30, 772]], others: [], adj: { dE: 0, dN: 0, rot: 0 } });
  await ftSetSetting('ftSheetImg:shA', await draw(false));
  await ftSetSetting('ftSheetImg:shB', await draw(true));
  await ftSetSetting('ftSheetLayers:ps1', { projectId: 'ps1', updatedAt: 1000, file: 'plans.pdf', look: 'auto', types: {}, sheets: [sheet('shA', 1, 1000), sheet('shB', 2, 1000)] });
  return (await ftGetSetting('ftSheetImg:shA')).size;
}"""
STATE = """async () => { const r = await ftGetSheetLayers('ps1'); if (!r) return null; const pics = [];
  for (const s of r.sheets) { const b = await ftGetSetting('ftSheetImg:' + s.id); pics.push(b && b.type); }
  return { ids: r.sheets.map(s => s.id), on: r.sheets.map(s => s.on), dE: r.sheets.map(s => s.adj.dE), pics }; }"""


def office(new_page):
    pg = new_page(1440, downloads=True)
    pg.goto(pg.base + 'project_manager.html')
    jpeg = pg.evaluate(SEED)
    pg.goto(pg.base + 'desktop/index.html')
    pg.wait_for_selector('#list tbody tr')
    return pg, jpeg


def send(pg, path):
    pg.locator('#list tbody tr').first.get_by_text('Send to crew').click()
    pg.wait_for_selector('#sendDlg[open]')
    note, ticked = pg.inner_text('#sendNote'), pg.is_checked('#sendSheets')
    with pg.expect_download(timeout=60000) as dl:
        pg.click('#sendGo')
    dl.value.save_as(path)
    pg.wait_for_selector('#sendDlg', state='hidden')
    return note, ticked, json.loads(path.read_text())


def restore(pg, path):
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate('openBackupRestore()')
    pg.set_input_files('#restoreFileInput', str(path))
    pg.wait_for_function("!document.getElementById('backupRestoreConfirmBtn').disabled && document.querySelector('#selTreeWrapRestore .tree-project')")
    has = pg.locator('#selTreeWrapRestore .tree-cat-cb[data-cat="planSheets"]').count()
    pg.click('#backupRestoreConfirmBtn')
    pg.wait_for_selector('#backupRestoreModal', state='hidden')
    return has


def test_send_to_crew_carries_the_sheets(new_page, tmp_path):
    pg, jpeg = office(new_page)
    note, ticked, pkg = send(pg, tmp_path / 'a.json')
    assert 'Not sent' in note and ticked
    a, b = pkg['projects'][0]['planSheets']['sheets']
    assert a['pic']['type'] == 'image/png' and b['pic']['type'] == 'image/jpeg'      # line drawing small, colored kept in color
    assert (a['imgW'], a['imgH']) == (3000, 1933) and len(a['pic']['data']) * 0.75 < jpeg / 2
    # nothing changed since: the next file leaves them out unless ticked
    note, ticked, pkg = send(pg, tmp_path / 'small.json')
    assert 'No changes' in note and not ticked and 'planSheets' not in pkg['projects'][0]

    phone = new_page(430)
    assert restore(phone, tmp_path / 'a.json') == 1
    assert phone.evaluate(STATE) == {'ids': ['shA', 'shB'], 'on': [True, True], 'dE': [0, 0], 'pics': ['image/png', 'image/jpeg']}
    # the PNG opens in the browser with the drawing on it
    px = phone.evaluate("""async () => { const b = await createImageBitmap(await ftGetSetting('ftSheetImg:shA')), c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
      const x = c.getContext('2d'); x.drawImage(b, 0, 0); return [b.width, b.height, x.getImageData(2767, 1700, 1, 1).data[0], x.getImageData(20, 1900, 1, 1).data[0]]; }""")
    assert px == [3000, 1933, 0, 255]
    # and the map draws them
    phone.goto(phone.base + 'stationing.html?project=ps1&tab=nav')
    phone.wait_for_function("typeof FTSheets !== 'undefined' && FTSheets.state() && FTSheets.state().sheets.length === 2", timeout=15000)

    # a file without sheets leaves the phone's own alone
    restore(phone, tmp_path / 'small.json')
    assert phone.evaluate(STATE)['ids'] == ['shA', 'shB']


def test_changed_and_removed_sheets(new_page, tmp_path):
    pg, _ = office(new_page)
    send(pg, tmp_path / 'a.json')
    phone = new_page(430)
    restore(phone, tmp_path / 'a.json')
    # the phone hides sheet A; the office moves A and takes B off
    phone.evaluate("async () => { const r = await ftGetSheetLayers('ps1'); r.sheets[0].on = false; await ftSetSetting('ftSheetLayers:ps1', r); }")
    pg.evaluate("""async () => { const r = await ftGetSheetLayers('ps1'), t = Date.now() + 5; r.sheets[0].adj.dE = 3; r.sheets[0].at = t; r.sheets.pop(); r.gone = { shB: t }; await ftSetSetting('ftSheetLayers:ps1', r); }""")
    pg.wait_for_timeout(20)
    note, ticked, _ = send(pg, tmp_path / 'b.json')
    assert 'Changed since' in note and ticked
    restore(phone, tmp_path / 'b.json')
    assert phone.evaluate(STATE) == {'ids': ['shA'], 'on': [False], 'dE': [3], 'pics': ['image/png']}
    assert phone.evaluate("ftGetSetting('ftSheetImg:shB', null)") is None
    # an older file doesn't undo the newer place
    phone.evaluate("p => ftImportSelected(p, null)", json.loads((tmp_path / 'a.json').read_text()))
    assert phone.evaluate(STATE)['dE'][0] == 3


def test_same_page_read_on_both_devices_is_not_doubled(new_page, tmp_path):
    pg, _ = office(new_page)
    _, _, pkg = send(pg, tmp_path / 'a.json')
    phone = new_page(430)
    phone.goto(phone.base + 'project_manager.html')
    phone.evaluate(SEED)
    # the phone read page 1 itself earlier, page 2 later than the office
    phone.evaluate("""async () => { const r = await ftGetSheetLayers('ps1'); for (const [i, id, at] of [[0, 'own1', 500], [1, 'own2', 9000]]) {
      await ftSetSetting('ftSheetImg:' + id, await ftGetSetting('ftSheetImg:' + r.sheets[i].id)); await ftDelete('settings', 'ftSheetImg:' + r.sheets[i].id); r.sheets[i].id = id; r.sheets[i].at = at; }
      await ftSetSetting('ftSheetLayers:ps1', r); }""")
    phone.evaluate("p => ftImportSelected(p, null)", pkg)
    assert phone.evaluate(STATE)['ids'] == ['shA', 'own2']
    assert phone.evaluate("ftGetSetting('ftSheetImg:own1', null)") is None


def test_backup_and_transfer_tick_boxes(new_page, tmp_path):
    pg = new_page(430, downloads=True)
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SEED)
    assert 'planSheets' not in pg.evaluate('ftBackupEverything()')['projects'][0]
    pg.evaluate('openBackupExport()')
    pg.wait_for_selector('#planSheetsRow:not(.hidden)')
    assert '2 sheets' in pg.inner_text('#planSheetsRow')
    pg.check('#planSheetsCb')
    with pg.expect_download(timeout=60000) as dl:
        pg.click('#backupExportConfirmBtn')
    dl.value.save_as(tmp_path / 'b.json')
    pkg = json.loads((tmp_path / 'b.json').read_text())
    assert len(pkg['projects'][0]['planSheets']['sheets']) == 2 and 'gone' not in pkg['projects'][0]['planSheets']

    pg.goto(pg.base + 'transfer.html')
    pg.wait_for_selector('#planSheetsRow:not(.hidden)')
    pg.check('#planSheetsCb')
    pg.click('#startSendBtn')
    pg.wait_for_selector('#sendStep2.show', timeout=60000)
    assert pg.evaluate('sendExportPkg.projects[0].planSheets.sheets.length') == 2
    assert pg.is_disabled('#showQRBtn') == pg.evaluate('sendPacked.length > QR_MAX_BYTES')
    pg.evaluate('gotPackage(sendExportPkg)')
    assert pg.locator('#recvTreeWrap .tree-item-cb[data-cat="planSheets"]').count() == 2
    # unticked sheets are left out
    pg.evaluate("async () => { await ftDelete('settings', 'ftSheetLayers:ps1'); const c = document.querySelector('#recvTreeWrap .tree-item-cb[data-id=\"shB\"]'); c.checked = false; await confirmRecvImport(); }")
    assert pg.evaluate(STATE)['ids'] == ['shA']
