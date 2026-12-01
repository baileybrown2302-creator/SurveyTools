"""Project Manager: Bid Items (AEB) section links to the project's contract."""
from conftest import open_beta_with_sample


def test_aeb_link(new_page):
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/project_manager.html'); pg.wait_for_timeout(1200)
    pg.evaluate("openDetailView('beta_test')"); pg.wait_for_timeout(1000)
    assert pg.is_visible('#detailBidCard')
    assert 'Contract 0000' in pg.inner_text('#detailBidContracts')
    pg.click('#detailBidContracts a'); pg.wait_for_timeout(1500)
    assert 'contract=beta_test_bid' in pg.url
    assert pg.evaluate('currentContract && currentContract.contractNo') == '0000'
    assert pg.evaluate("ftGetProjectManifest('beta_test').then(m => m.bidContracts.length)") == 1


def test_no_aeb_hides_section(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html'); pg.wait_for_timeout(1000)
    pg.evaluate("ftSaveProject({ id: 'p_x', name: 'No AEB', projectNumber: '1', archived: false, created: new Date().toISOString() })")
    pg.evaluate("openDetailView('p_x')"); pg.wait_for_timeout(800)
    assert not pg.is_visible('#detailBidCard')
