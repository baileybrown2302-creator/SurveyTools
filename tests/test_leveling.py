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
