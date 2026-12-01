"""Beta seeds "TEST – Beta Sample" on first run, keeps it out of the main app, and can reset it."""
from conftest import open_beta_with_sample


def test_sample_project_contents(new_page):
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/stationing.html'); pg.wait_for_timeout(1500)
    assert 'TEST – Beta Sample' in pg.evaluate('ftGetAllProjects().then(a => a.map(p => p.name))')
    assert pg.evaluate("FTAlign.getForProject('beta_test').then(a => a.length)") == 1
    lists = pg.evaluate("ftGetSetting('ftStationing').then(s => s.p.beta_test.stakeLists.map(l => l.name))")
    assert lists == ['Structures', 'Utilities']
    assert pg.evaluate("ftGetControlPointsByProject('beta_test').then(a => a.length)") == 5
    assert pg.evaluate("ftGetLoopsForProject('beta_test').then(a => a.length)") == 1
    assert pg.evaluate("ftGetAllBidContracts().then(a => a.length)") == 1


def test_sample_not_in_main(new_page):
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'project_manager.html'); pg.wait_for_timeout(800)
    assert pg.evaluate('ftGetAllProjects().then(a => a.length)') == 0


def test_reset_restores_sample(new_page):
    pg = new_page()
    open_beta_with_sample(pg)
    pg.evaluate("ftDeleteControlPoint('betacp-CP101')")
    pg.on('dialog', lambda d: d.accept())
    pg.evaluate('resetBetaSample()')
    pg.wait_for_timeout(2500)
    assert pg.evaluate("ftGetControlPointsByProject('beta_test').then(a => a.length)") == 5
