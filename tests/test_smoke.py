"""Every page loads without JavaScript errors on a phone and on a desktop, in main, Beta, the demo and the Office shell.
Desktop width (1440px) must switch on the desktop layout (html.ftd) on pages that use lib/desktop.js."""
import os, pytest
from conftest import ROOT

MAIN = sorted(f for f in os.listdir(ROOT) if f.endswith('.html'))
BETA = sorted('beta/' + f for f in os.listdir(os.path.join(ROOT, 'beta')) if f.endswith('.html'))


@pytest.mark.parametrize('width', [430, 1440])
@pytest.mark.parametrize('page', MAIN + BETA + ['demo/index.html', 'desktop/index.html'])
def test_page_loads(new_page, page, width):
    pg = new_page(width)
    pg.goto(pg.base + page)
    pg.wait_for_timeout(1200)
    uses_desktop = pg.evaluate("!!document.querySelector('link[href$=\"lib/desktop.css\"]')")
    if uses_desktop:
        assert pg.evaluate("document.documentElement.classList.contains('ftd')") == (width >= 1024)


def test_beta_uses_its_own_database(new_page):
    pg = new_page()
    pg.goto(pg.base + 'project_manager.html')
    assert pg.evaluate('FT_DB_NAME') == 'FieldToolsDB'
    pg.goto(pg.base + 'beta/project_manager.html')
    assert pg.evaluate('FT_DB_NAME') == 'FieldToolsBetaDB'
