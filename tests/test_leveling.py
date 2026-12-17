"""Differential Leveling: Rod Man names (add / remove / save / export)."""
from conftest import open_beta_with_sample


def test_rod_men(new_page):
    pg = new_page(downloads=True)
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/leveling_home.html'); pg.wait_for_timeout(1200)
    pg.evaluate("openLoop('beta_test', 'loop_beta_sample')"); pg.wait_for_timeout(2500)
    if not pg.is_visible('#rodMenList'):
        pg.click('#projectInfoToggle'); pg.wait_for_timeout(300)
    pg.fill('#rodMan0', 'Mike T')
    pg.click('#addRodManBtn'); pg.keyboard.type('Sam R')
    pg.click('#addRodManBtn'); pg.keyboard.type('Temp')
    pg.click('.rodman-del[data-i="2"]'); pg.wait_for_timeout(300)
    assert pg.evaluate('projectDetails.rodMen') == ['Mike T', 'Sam R']
    pg.reload(); pg.wait_for_timeout(2500)
    assert pg.evaluate('getRodMen()') == ['Mike T', 'Sam R']
    assert 'Rod Men' in pg.evaluate("pdLabel('rodMen', ['a', 'b'])")


def test_ip_reading_negative_sign_button(new_page):
    """The phone decimal keypad has no minus key: the IP reading has a +/- button (DiNi line leveling deltas go negative)."""
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/leveling_home.html'); pg.wait_for_timeout(1200)
    pg.evaluate("openLoop('beta_test', 'loop_beta_sample')"); pg.wait_for_timeout(2500)
    pg.evaluate("""() => { levelRows = [{id:'bm-1', pointName:'BM1', elevation:100, type:'BM', remarks:'', isVoid:false, isDiNiLineLeveling:false}];
        lastCalculatedElevation = 100; lastPointNameForBS = 'BM1'; activeSetupData = null; renderTable(); }""")
    pg.evaluate("""() => { currentHI = 105; levelRows.push({id:'bs-1', pointName:'TP1', bs:5, hi:105, bsDist:50, remarks:'BS on BM1', type:'SETUP_BS', isVoid:false, isDiNiLineLeveling:false});
        activeSetupData = {hi:105, bsReading:5, bsDist:50, prevPointName:'BM1', prevPointElevation:100, setupTPName:'BM1', ips:[], setupRowId:'bs-1'}; }""")
    pg.evaluate("handleAddIP()"); pg.wait_for_timeout(300)
    assert pg.get_attribute('#ifsReading', 'inputmode') == 'decimal'
    pg.fill('#ipName', 'MH-1')
    pg.check('#isDiNiLL')
    pg.fill('#ifsReading', '1.234')
    pg.click('#ifsReading ~ .sign-toggle')
    assert pg.input_value('#ifsReading') == '-1.234'
    pg.click('#ifsReading ~ .sign-toggle')
    assert pg.input_value('#ifsReading') == '1.234'
    pg.fill('#ifsReading', '')
    pg.click('#ifsReading ~ .sign-toggle'); pg.keyboard.type('0.5')
    assert pg.input_value('#ifsReading') == '-0.5'
    pg.fill('#ifsDist', '20')
    pg.evaluate("document.getElementById('modalForm').requestSubmit()"); pg.wait_for_timeout(300)
    ip = pg.evaluate("levelRows.find(r => r.pointName === 'MH-1')")
    assert ip['ifs'] == -0.5 and ip['isDiNiLineLeveling']
    assert abs(ip['elevation'] - 99.5) < 1e-9
    assert abs(ip['diNiRodReading'] - 5.5) < 1e-9
    assert not pg.errors


def _submit(pg, values):
    for k, v in values.items():
        pg.fill('#' + k, v)
    pg.evaluate("document.getElementById('modalForm').requestSubmit()"); pg.wait_for_timeout(300)


def test_open_setup_survives_reopening_the_loop(new_page):
    """A loop closed mid-setup (BS shot, no FS yet) reopens with IP / FS active, not BM / Setup."""
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/leveling_home.html'); pg.wait_for_timeout(1200)
    pg.evaluate("openLoop('beta_test', 'loop_beta_sample')"); pg.wait_for_timeout(2500)
    pg.evaluate("levelRows=[];tpCounter=0;lastCalculatedElevation=null;lastPointNameForBS=null;activeSetupData=null;currentHI=null;renderTable()")
    pg.evaluate("handleAddBM()"); pg.wait_for_timeout(200); _submit(pg, {'bmName': 'BM1', 'bmElevation': '100'})
    pg.evaluate("handleStartSetup()"); pg.wait_for_timeout(200); _submit(pg, {'bsReading': '5', 'bsDist': '50'})
    pg.evaluate("handleAddIP()"); pg.wait_for_timeout(200)
    pg.check('#isDiNiLL'); _submit(pg, {'ipName': 'MH-1', 'ifsReading': '-0.5', 'ifsDist': '20'})
    pg.click('#modalCancelButton')  # quick-repeat opened the next IP
    pg.wait_for_timeout(500)
    pg.reload(); pg.wait_for_timeout(2500)
    st = pg.evaluate("""() => ({bm: addBMButtonMobile.disabled, su: startSetupButtonMobile.disabled,
        ip: addIPButtonMobile.disabled, fs: addFSButtonMobile.disabled, delIP: deleteLastIPButton.disabled,
        a: activeSetupData, hi: currentHI, dini: lastDiNiLL})""")
    assert st['bm'] and st['su'] and not st['ip'] and not st['fs'] and not st['delIP']
    a = st['a']
    assert a['hi'] == 105 and a['bsReading'] == 5 and a['prevPointName'] == 'BM1' and a['prevPointElevation'] == 100
    assert a['setupTPName'] == 'TP1' and [ip['pointName'] for ip in a['ips']] == ['MH-1'] and st['dini']
    # Finish the setup after reopening: FS on TP1
    pg.evaluate("handleAddFS()"); pg.wait_for_timeout(200); _submit(pg, {'fsReading': '4', 'fsDist': '50'})
    fs = pg.evaluate("levelRows.find(r => r.type === 'TP_FS')")
    assert fs['pointName'] == 'TP1' and abs(fs['elevation'] - 101) < 1e-9 and fs['prevPointNameForM5'] == 'BM1'
    assert pg.evaluate("activeSetupData") is None and not pg.evaluate("startSetupButtonMobile.disabled")
    pg.reload(); pg.wait_for_timeout(2500)
    assert pg.evaluate("activeSetupData") is None and pg.evaluate("addIPButtonMobile.disabled")
    assert not pg.errors


def test_loop_map_opens_and_closes(new_page):
    """Beta: the map button in a loop's header shows the project's control points, highlights the loop's, and closes with x."""
    import os
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/leveling_home.html'); pg.wait_for_timeout(1200)
    pg.evaluate("openLoop('beta_test', 'loop_beta_sample')"); pg.wait_for_timeout(2500)
    assert pg.is_visible('#lvMapBtn')
    shot = os.environ.get('LVMAP_SHOT')
    if shot:
        pg.screenshot(path=shot + '_header.png', clip={'x': 0, 'y': 0, 'width': 430, 'height': 140})
    pg.click('#lvMapBtn')
    pg.wait_for_selector('.lvmap.open .lvmap-cp', timeout=10000); pg.wait_for_timeout(500)
    n_cp = pg.locator('.lvmap .lvmap-cp').count()
    n_loop = pg.locator('.lvmap .lvmap-lbl.inloop').count()
    loop_names = pg.evaluate("[...new Set(levelRows.filter(r => !r.isVoid && r.pointName).map(r => r.pointName.trim().toLowerCase()))]")
    cp_names = pg.evaluate("ftGetControlPointsByProject('beta_test').then(a => a.map(p => (p.name || '').trim().toLowerCase()))")
    assert n_cp == len(cp_names)
    assert n_loop == len(set(loop_names) & set(cp_names)) and n_loop >= 1
    if shot:
        pg.screenshot(path=shot + '_map.png')
        pg.locator('.lvmap .lvmap-cp').first.click(); pg.wait_for_timeout(400)
        pg.screenshot(path=shot + '_popup.png')
    pg.click('.lvmap-close'); pg.wait_for_timeout(200)
    assert not pg.is_visible('.lvmap')
    assert pg.evaluate("document.documentElement.style.overflow") == ''
    pg.click('#lvMapBtn'); pg.wait_for_selector('.lvmap.open .lvmap-cp')   # opens again
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    assert not pg.is_visible('.lvmap')
    assert not pg.errors


def _fresh_loop(pg):
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/leveling_home.html'); pg.wait_for_timeout(1200)
    pg.evaluate("openLoop('beta_test', 'loop_beta_sample')"); pg.wait_for_timeout(2500)
    pg.evaluate("window.alert=()=>{};showConfirmModal=(t,m,ok)=>{if(typeof ok==='function')ok();};")
    pg.evaluate("levelRows=[];tpCounter=0;lastCalculatedElevation=null;lastPointNameForBS=null;activeSetupData=null;currentHI=null;renderTable()")
    pg.evaluate("handleAddBM()"); pg.wait_for_timeout(200); _submit(pg, {'bmName': 'BM1', 'bmElevation': '100'})
    pg.evaluate("handleStartSetup()"); pg.wait_for_timeout(200); _submit(pg, {'bsReading': '5', 'bsDist': '50'})
    pg.evaluate("handleAddFS()"); pg.wait_for_timeout(200); _submit(pg, {'fsReading': '4', 'fsDist': '50'})   # TP1 = 101
    pg.evaluate("handleStartSetup()"); pg.wait_for_timeout(200); _submit(pg, {'bsReading': '3', 'bsDist': '40'})  # HI 104
    pg.evaluate("handleAddFS()"); pg.wait_for_timeout(200)
    pg.check('#isClosing'); pg.wait_for_timeout(100)
    _submit(pg, {'fsReading': '3.990', 'fsDist': '40'})   # closes on BM1 at 100.010
    assert pg.evaluate("levelRows.at(-1).type") == 'CLOSING_FS'


def _buttons(pg):
    return pg.evaluate("""() => ({su: startSetupButtonMobile.disabled, ip: addIPButtonMobile.disabled, fs: addFSButtonMobile.disabled})""")


def test_void_closing_then_its_bs_offers_new_setup(new_page):
    """Voiding the closing FS reopens its setup; voiding that BS too must cancel it and offer New Setup, not IP / FS."""
    pg = new_page()
    _fresh_loop(pg)
    pg.evaluate("triggerVoidToggle(levelRows.at(-1))"); pg.wait_for_timeout(200)
    b = _buttons(pg)
    assert b['su'] and not b['ip'] and not b['fs']
    assert pg.evaluate("activeSetupData.bsRowId") == pg.evaluate("levelRows.at(-2).id")
    pg.evaluate("triggerVoidToggle(levelRows.at(-2))"); pg.wait_for_timeout(200)
    b = _buttons(pg)
    assert not b['su'] and b['ip'] and b['fs']
    assert pg.evaluate("activeSetupData") is None and pg.evaluate("lastPointNameForBS") == 'TP1'
    # Re-shoot the setup and the closing: misclosure is from the new readings
    pg.evaluate("handleStartSetup()"); pg.wait_for_timeout(200); _submit(pg, {'bsReading': '2', 'bsDist': '45'})  # HI 103
    pg.evaluate("handleAddFS()"); pg.wait_for_timeout(200)
    pg.check('#isClosing'); pg.wait_for_timeout(100)
    _submit(pg, {'fsReading': '3.004', 'fsDist': '45'})
    assert abs(pg.evaluate("levelRows.at(-1).elevation") - 99.996) < 1e-9
    assert pg.text_content('#misclosureValue').startswith('-0.004')
    assert not pg.errors


def test_reshot_closing_after_bs_edit_uses_current_hi(new_page):
    """Edit the closing setup's BS, void the closing FS, re-shoot it: the misclosure uses the edited HI right away."""
    pg = new_page()
    _fresh_loop(pg)
    # Edit the BS of the closing setup to 3.010 (HI 104.010) and recalc, as the edit form does
    pg.evaluate("() => { const b = levelRows.at(-2); b.bs = 3.010; recalculateFullLoop(); renderTable(); }")
    assert abs(pg.evaluate("levelRows.at(-1).hiFromBSForM5") - 104.010) < 1e-9
    pg.evaluate("triggerVoidToggle(levelRows.at(-1))"); pg.wait_for_timeout(200)
    assert abs(pg.evaluate("activeSetupData.hi") - 104.010) < 1e-9
    pg.evaluate("handleAddFS()"); pg.wait_for_timeout(200)
    pg.check('#isClosing'); pg.wait_for_timeout(100)
    _submit(pg, {'fsReading': '4.000', 'fsDist': '40'})
    assert abs(pg.evaluate("levelRows.at(-1).elevation") - 100.010) < 1e-9
    assert pg.text_content('#misclosureValue').startswith('0.010')
    assert not pg.errors


def test_point_name_cp_picker(new_page):
    """Beta: the list button next to a point name lets you browse / search the project's control points and fills the name."""
    import os
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/leveling_home.html'); pg.wait_for_timeout(1200)
    pg.evaluate("openLoop('beta_test', 'loop_beta_sample')"); pg.wait_for_timeout(2500)
    pg.evaluate("levelRows=[];tpCounter=0;lastCalculatedElevation=null;lastPointNameForBS=null;activeSetupData=null;currentHI=null;renderTable()")
    pg.evaluate("handleAddBM()"); pg.wait_for_timeout(300)
    btn = pg.locator('#group-bmName .cp-pick-btn')
    assert btn.count() == 1
    btn.click(); pg.wait_for_timeout(200)
    assert pg.is_visible('#cpPickModal')
    names = pg.evaluate("ftGetControlPointsByProject('beta_test').then(a => a.filter(p => p.name && p.elevation != null).map(p => p.name.trim()))")
    assert pg.locator('#cpPickList .cp-pick-item').count() >= len(names) >= 1
    target = names[0]
    shot = os.environ.get('CPPICK_SHOT')
    if shot:
        pg.screenshot(path=shot + '_list.png')
    pg.fill('#cpPickSearch', target)
    items = pg.locator('#cpPickList .cp-pick-item')
    assert items.count() >= 1 and target in items.first.inner_text()
    if shot:
        pg.screenshot(path=shot + '_search.png')
    pg.fill('#cpPickSearch', 'zzz-no-such-point')
    assert pg.locator('#cpPickList .cp-pick-item').count() == 0
    pg.fill('#cpPickSearch', target)
    items.first.click(); pg.wait_for_timeout(200)
    assert not pg.is_visible('#cpPickModal')
    assert pg.input_value('#bmName') == target
    assert pg.input_value('#bmElevation') != ''   # known elevation filled in by the name's input handler
    assert not pg.errors
