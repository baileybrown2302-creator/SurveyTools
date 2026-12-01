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
