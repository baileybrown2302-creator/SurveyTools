"""Backup / Transfer selection lists: categories start closed, open on tap, and the checkboxes still pick what goes."""
from conftest import open_beta_with_sample


def _sample_project(pg, scope):
    sel = f'#{scope} .tree-project[data-pid="beta_test"]'
    pg.wait_for_selector(sel + ' .tree-cat')
    return pg.locator(sel)


def test_transfer_send_tree_collapses(new_page):
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/transfer.html')
    proj = _sample_project(pg, 'sendTreeWrap')
    cp = proj.locator('.tree-cat:has(.tree-cat-cb[data-cat="controlPoints"])')
    # Closed to start: header shows, items hidden
    assert 'collapsed' in cp.get_attribute('class')
    assert not cp.locator('.tree-item-row').first.is_visible()
    # Tapping the name opens it without changing the selection
    cp.locator('.tree-toggle').click()
    assert cp.locator('.tree-item-row').first.is_visible()
    assert cp.locator('.tree-cat-cb').is_checked()
    assert cp.locator('.tree-toggle').get_attribute('aria-expanded') == 'true'
    # Unticking the closed category still drops all its items from the selection
    cp.locator('.tree-toggle').click()
    cp.locator('.tree-cat-cb').uncheck()
    sel = pg.evaluate("getSelectionFromScope('sendTreeWrap').find(s => s.projectId === 'beta_test')")
    assert sel['controlPoints'] == [] and sel['alignments'], sel
    # Expand All / Collapse All
    pg.evaluate("treeExpandAll('sendTreeWrap', true)")
    assert pg.locator('#sendTreeWrap .tree-cat.collapsed').count() == 0
    pg.evaluate("treeExpandAll('sendTreeWrap', false)")
    assert pg.locator('#sendTreeWrap .tree-cat:not(.collapsed)').count() == 0
    # The project itself can be closed too
    proj.locator('.tree-project-hdr .tree-toggle').click()
    assert not proj.locator('.tree-proj-children').is_visible()
    assert proj.locator('.tree-proj-cb').is_visible()


def test_project_manager_export_tree_collapses(new_page):
    pg = new_page()
    open_beta_with_sample(pg)
    pg.goto(pg.base + 'beta/project_manager.html')
    pg.wait_for_function("typeof buildSelectionTree === 'function'")
    pg.evaluate("ftGetAllProjects().then(ps => buildSelectionTree(ps))")
    proj = _sample_project(pg, 'selTreeWrap')
    assert proj.locator('.tree-cat').count() == proj.locator('.tree-cat.collapsed').count() > 3
    bid = proj.locator('.tree-cat:has(.tree-cat-cb[data-cat="bidContracts"])')
    bid.locator('.tree-toggle').click()
    assert bid.locator('.tree-item-cb').first.is_checked()
