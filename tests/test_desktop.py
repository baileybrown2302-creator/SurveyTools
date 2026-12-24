"""Office desktop version (/desktop/): the shell, its project dashboard, and that its files work with the main app
both ways (Send to crew -> phone Restore, phone Backup -> office Import)."""
import json, os, pytest
from conftest import ROOT

APP = sorted(f for f in os.listdir(os.path.join(ROOT, 'desktop', 'app')) if f.endswith('.html') and f != 'index.html')

SEED = """async () => {
  await ftSaveProject({id:'proj_t1', name:'US-50 Overlay', contractNumber:'3891', route:'US-50', county:'Carson City', created:'2026-11-01'});
  await ftSaveControlPoint({id:'cp_t1', projectId:'proj_t1', name:'CP 101', status:'uncategorized', northing:1000, easting:2000});
  await ftSaveControlPoint({id:'cp_t2', projectId:'proj_t1', name:'CP 102', status:'uncategorized'});
  await ftSaveAlignment({id:'al_t1', projId:'proj_t1', name:'CL US-50', staStart:0, els:[{t:'L', s:{x:2000, y:1000}, e:{x:2000, y:3000}}], eqs:[]});
  await ftSetSetting('ftStationing', {g:{}, p:{proj_t1:{zone:'NV_W', units:'usft', cf:0.99978}}});
}"""


IN_SHELL = "(() => { const d = document.getElementById('frame').contentDocument; return !!(d && d.documentElement && d.documentElement.classList.contains('ft-in-shell')); })()"


def wait_rows(pg, n):
    pg.wait_for_function(f"document.querySelectorAll('#list tbody tr').length === {n}", timeout=10000)


def test_shell_uses_main_database_and_shows_setup(new_page):
    pg = new_page(1440)
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SEED)
    pg.goto(pg.base + 'desktop/index.html')
    wait_rows(pg, 1)
    row = pg.locator('#list tbody tr').first
    assert '3891' in row.inner_text() and 'US-50 Overlay' in row.inner_text()
    assert 'NV West' in row.inner_text() and '0.99978' in row.inner_text()
    assert '2 points' in row.inner_text() and '1 alignment' in row.inner_text()
    assert pg.evaluate('FT_DB_NAME') == 'FieldToolsDB' and pg.evaluate('FT_AP_DB_NAME') == 'FieldToolsStationPhotos'


def test_send_to_crew_matches_main_backup_and_restores_on_phone(new_page, tmp_path):
    pg = new_page(1440, downloads=True)
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SEED)
    main_pkg = pg.evaluate('ftBackupEverything()')   # what the phone's "Back up now" writes for the same data
    pg.goto(pg.base + 'desktop/index.html')
    wait_rows(pg, 1)
    with pg.expect_download() as dl:
        pg.locator('#list tbody tr').first.get_by_text('Send to crew').click()
    path = tmp_path / dl.value.suggested_filename
    dl.value.save_as(path)
    assert dl.value.suggested_filename.startswith('surveytoolsbackup_3891_')
    pkg = json.loads(path.read_text())
    for p in (pkg, main_pkg):
        p.pop('exportedAt')
    assert pkg == main_pkg

    # The crew's phone (separate storage): Project Manager > Restore
    phone = new_page(430)
    phone.goto(phone.base + 'project_manager.html')
    phone.evaluate('openBackupRestore()')
    phone.set_input_files('#restoreFileInput', str(path))
    phone.wait_for_function("!document.getElementById('backupRestoreConfirmBtn').disabled")
    phone.click('#backupRestoreConfirmBtn')
    phone.wait_for_timeout(800)
    got = phone.evaluate("""async () => ({
      proj: (await ftGetAllProjects()).map(p => p.name),
      cps: (await ftGetControlPointsByProject('proj_t1')).map(c => c.name).sort(),
      al: (await ftGetAlignmentsForProject('proj_t1')).map(a => a.name),
      cf: (await ftGetStationingSettings('proj_t1') || {}).cf })""")
    assert got == {'proj': ['US-50 Overlay'], 'cps': ['CP 101', 'CP 102'], 'al': ['CL US-50'], 'cf': 0.99978}


def test_import_from_crew_uses_restore(new_page, tmp_path):
    phone = new_page(430)
    phone.goto(phone.base + 'project_manager.html')
    phone.evaluate(SEED)
    path = tmp_path / 'from_phone.json'
    path.write_text(json.dumps(phone.evaluate('ftBackupEverything()')))

    pg = new_page(1440)
    pg.goto(pg.base + 'desktop/index.html')
    pg.wait_for_selector('#list .empty')
    pg.set_input_files('#importFile', str(path))
    fr = pg.frame_locator('#frame')
    fr.locator('#backupRestoreConfirmBtn:not([disabled])').wait_for(timeout=10000)
    assert '1 project' in fr.locator('#restoreFileStatus').inner_text()
    fr.locator('#backupRestoreConfirmBtn').click()
    pg.wait_for_timeout(800)
    pg.click('#nav a[data-page=""]')
    wait_rows(pg, 1)
    assert '2 points' in pg.locator('#list tbody tr').first.inner_text()


@pytest.mark.parametrize('page', APP)
def test_tool_opens_in_shell(new_page, page):
    pg = new_page(1280)
    pg.goto(pg.base + 'desktop/index.html')
    pg.wait_for_selector('#dash:not(.hidden)')
    pg.evaluate(f"go('{page}')")
    pg.wait_for_function(IN_SHELL)
    pg.wait_for_timeout(800)
    f = pg.frame_locator('#frame')
    assert pg.evaluate("location.hash").startswith('#' + ('quantity_tracker.html' if page == 'sli_export.html' else page))     # the old export page's address
    # the phone "Menu" link is hidden (the sidebar replaces it) and the desktop layout is on even though the frame is < 1280px
    assert f.locator('a[href="index.html"]:visible').count() == 0
    if pg.evaluate("!!document.getElementById('frame').contentDocument.querySelector('link[href$=\"lib/desktop.css\"]')"):
        assert pg.evaluate("document.getElementById('frame').contentDocument.documentElement.classList.contains('ftd')")


@pytest.mark.parametrize('page', APP)
def test_app_page_loads_on_its_own(new_page, page):
    pg = new_page(1280)
    pg.goto(pg.base + 'desktop/app/' + page)
    pg.wait_for_timeout(1000)
    assert pg.evaluate('FT_DB_NAME') == 'FieldToolsDB'


def test_app_home_returns_to_dashboard_and_address_bar_reopens_page(new_page):
    pg = new_page(1440)
    pg.goto(pg.base + 'desktop/index.html#controlpoints.html')
    pg.wait_for_function(IN_SHELL)
    assert pg.locator('#nav a.on').get_attribute('data-page') == 'controlpoints.html'
    pg.frame_locator('#frame').locator('body').wait_for()
    next(f for f in pg.frames if f.url.endswith('controlpoints.html')).evaluate("location.href = 'index.html'")
    pg.wait_for_selector('#dash:not(.hidden)')
    assert pg.locator('#frame').is_hidden()


def test_dashboard_buttons_open_the_right_screen(new_page):
    pg = new_page(1440)
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SEED)
    pg.goto(pg.base + 'desktop/index.html')
    wait_rows(pg, 1)
    f = pg.frame_locator('#frame')
    row = pg.locator('#list tbody tr').first
    row.get_by_role('button', name='Open', exact=True).click()
    f.locator('#detailView:not(.hidden), .detail-view:visible').first.wait_for(timeout=10000)
    pg.click('#nav a[data-page=""]'); wait_rows(pg, 1)
    row.get_by_text('NV West').click()
    f.locator('#tab-setup:not(.hidden)').wait_for(timeout=10000)
    pg.click('#nav a[data-page=""]'); wait_rows(pg, 1)
    row.get_by_text('2 points').click()
    f.get_by_text('CP 101').first.wait_for(timeout=10000)
    pg.click('#nav a[data-page=""]'); wait_rows(pg, 1)
    pg.get_by_role('button', name='New project').click()
    f.locator('#projectModal:not(.hidden)').wait_for(timeout=10000)


# ── The Office version never asks for the computer's location: maps open on the project instead ──
GEO_SPY = """(() => { window.__geo = 0; const g = { watchPosition() { window.__geo++; return 1; }, getCurrentPosition() { window.__geo++; }, clearWatch() {} };
  Object.defineProperty(navigator, 'geolocation', { configurable: true, get: () => g }); })()"""

SEED2 = """async () => {
  await ftSaveProject({id:'proj_t2', name:'Other job', created:'2026-11-02'});
  for (const [i, n, e] of [[1, 4000000*3.2808333333, 800000*3.2808333333], [2, 4000300*3.2808333333, 800200*3.2808333333]])
    await ftSaveControlPoint({id:'cp_o'+i, projectId:'proj_t2', name:'CP '+i, status:'uncategorized', northing:n, easting:e});
}"""

IN_VIEW = """([el, pts]) => { const m = FTMap.mapOf(document.getElementById(el)); if (!m) return false; const b = m.getBounds();
  return m.getZoom() >= 13 && pts.every(([N, E]) => { const r = gridToLL(N, E); return b.contains([r.lat, r.lon]); }); }"""


@pytest.mark.parametrize('page,el', [('stationing.html', 'planCur'), ('alignment_photo.html', 'planCanvas')])
def test_office_map_opens_on_project_without_location(new_page, page, el):
    pg = new_page(1440)
    pg.add_init_script(GEO_SPY)
    pg.goto(pg.base + 'project_manager.html')
    pg.evaluate(SEED); pg.evaluate(SEED2)
    pg.goto(pg.base + f'desktop/app/{page}?project=proj_t1')
    pg.wait_for_function(IN_VIEW, arg=[el, [[1000, 2000], [3000, 2000]]], timeout=10000)
    assert pg.locator('#gpsChip').is_hidden() and pg.locator('#compassChip').is_hidden()
    assert pg.locator('a[title="Follow my position"]').count() == 0
    assert pg.locator('#roAlign').inner_text() == 'CL US-50'
    assert pg.locator('.ftmap-sta').count() > 0          # station labels still show without a position
    # another project (control points only, no alignment): the map moves there
    pg.evaluate("async () => { G.projId = 'proj_t2'; saveSettings(); await switchProject(); }")
    pg.wait_for_function(IN_VIEW, arg=[el, [[4000000*3.2808333333, 800000*3.2808333333], [4000300*3.2808333333, 800200*3.2808333333]]], timeout=10000)
    assert pg.evaluate('window.__geo') == 0


def test_main_still_uses_location(new_page):
    pg = new_page(430)
    pg.add_init_script(GEO_SPY)
    pg.goto(pg.base + 'stationing.html')
    pg.wait_for_function('window.__geo > 0')
    assert pg.locator('#gpsChip').is_visible()


@pytest.mark.parametrize('page,field', [('soilcompaction.html', 'f_station'), ('thinlift.html', 'f_beginStation')])
def test_office_has_no_fill_from_gps_button(new_page, page, field):
    pg = new_page(1280)
    for path, n in (('', 1), ('desktop/app/', 0)):
        pg.goto(pg.base + path + page)
        pg.wait_for_function("window.FTSta")
        pg.wait_for_timeout(300)
        assert pg.evaluate("f => +!!document.getElementById(f).dataset.ftstaGps", field) == n


@pytest.mark.parametrize('path,n', [('', 1), ('desktop/app/', 0)])
def test_level_loop_map_position_button(new_page, path, n):
    pg = new_page(1280)
    pg.goto(pg.base + path + 'leveling.html')
    pg.wait_for_function('window.FTLevelMap')
    pg.evaluate("FTLevelMap.open({rows: []})")
    pg.wait_for_selector('a[title="Zoom to the loop"]')
    assert pg.locator('a[title="Show my position"]').count() == n


def test_import_keeps_reading_behind_other_tools(new_page):
    pg = new_page(1440); pg.goto(pg.base + 'project_manager.html'); pg.evaluate(SEED)
    pg.goto(pg.base + 'desktop/index.html#planset.html?project=proj_t1')
    f = pg.frame_locator('#frame'); f.locator('#pdfInput').wait_for(state='attached')
    fr = next(x for x in pg.frames if 'app/planset.html' in x.url); fr.wait_for_function("document.getElementById('projSel') && document.getElementById('projSel').value === 'proj_t1'")
    fr.evaluate("() => { setBusy(true); document.getElementById('scanStatus').textContent = 'Searching page 3 of 9'; document.getElementById('step2').classList.remove('hidden'); }")
    pg.click('#nav a[data-page="controlpoints.html"]')
    pg.wait_for_selector('#readBox:not(.hidden)'); assert '3 of 9' in pg.inner_text('#readText')
    assert not fr.is_detached() and pg.locator('#readFrame').count() == 1
    # hidden, but still drawing: PDF pages are drawn in animation frames
    assert fr.evaluate("new Promise(r => { requestAnimationFrame(() => r(true)); setTimeout(() => r(false), 3000); })")
    pg.click('#nav a[data-page=""]'); pg.wait_for_selector('#dash:not(.hidden)'); assert not fr.is_detached()
    # the sidebar entry goes back to the import that is reading, not to a new one
    pg.click('#nav a[data-page="planset.html"]')
    assert pg.is_hidden('#readBox') and pg.locator('iframe').count() == 1 and pg.evaluate("document.getElementById('frame').contentWindow.eval('busy')")
    f.locator('#bgBtn').click(); pg.wait_for_selector('#readBox:not(.hidden)'); assert pg.is_visible('#dash')
    # a link in another tool goes back to it too
    pg.click('#nav a[data-page="quantities.html"]'); pg.wait_for_function(IN_SHELL)
    next(x for x in pg.frames if 'app/quantities.html' in x.url).evaluate("() => { setTimeout(() => { location.href = 'planset.html'; }); }")
    pg.wait_for_function("document.getElementById('readBox').classList.contains('hidden')")
    # finished while another tool was open
    pg.click('#nav a[data-page="area.html"]'); fr.evaluate('setBusy(false)')
    pg.wait_for_selector('#readBox.done'); assert 'Finished' in pg.inner_text('#readText')
    pg.click('#readBox button'); assert pg.evaluate('location.hash').startswith('#planset.html')
    pg.click('#nav a[data-page="area.html"]'); pg.wait_for_function(IN_SHELL); assert pg.is_hidden('#readBox') and pg.locator('iframe').count() == 1


def test_sidebar_marks_the_quantities_areas(new_page):
    pg = new_page(1440); pg.goto(pg.base + 'project_manager.html'); pg.evaluate(SEED)
    pg.goto(pg.base + 'desktop/index.html'); wait_rows(pg, 1)
    for page, on in (('structures.html?area=sli', 'schedules.html'), ('structures.html?area=structures', 'structures.html?area=structures'), ('breakouts.html', 'bidestimate.html'), ('manuals.html', 'manuals.html')):
        pg.evaluate('p => go(p)', page); pg.wait_for_function(IN_SHELL)
        assert pg.locator('#nav a.on').get_attribute('data-page') == on, page
