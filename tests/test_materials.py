"""Material Reference: concrete admixtures / aggregate sources / supplier, HMA plant, binder, bins."""


def _add_material(pg, cat):
    pg.evaluate('openAddMaterial()'); pg.wait_for_timeout(250)
    sel = pg.evaluate("[...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'Concrete')).id")
    pg.select_option('#' + sel, cat)
    pg.evaluate(f"document.getElementById('{sel}').dispatchEvent(new Event('change'))")


def test_concrete_and_hma(new_page):
    pg = new_page()
    pg.goto(pg.base + 'materials.html'); pg.wait_for_timeout(1200)
    pg.evaluate('openAddContract()'); pg.fill('#cm_number', '3999'); pg.evaluate('saveContract()'); pg.wait_for_timeout(400)
    pg.evaluate('showContractView(data.contracts[0].id)'); pg.wait_for_timeout(300)
    assert pg.locator('text=Clear materials').count() == 0       # removed on purpose

    _add_material(pg, 'HMA')
    pg.fill('#hma_id', 'Type 2C'); pg.fill('#hma_jmf', 'JMF-1'); pg.fill('#hma_plant', 'Test Plant'); pg.fill('#hma_filler', '1.5')
    pg.fill('#hma_binderSupplier', 'Test Supplier'); pg.fill('#hma_binderGrade', 'PG 64-28NV')
    for size, pct in [('3/4"', '40'), ('Fines', '45'), ('RAP', '15')]:
        pg.click('text=+ Add bin')
        pg.fill('#hma_binList .rep-card:last-child [data-f=size]', size)
        pg.fill('#hma_binList .rep-card:last-child [data-f=pct]', pct)
    assert '100%' in pg.inner_text('#hma_binTotal')
    pg.evaluate('saveMaterial()'); pg.wait_for_timeout(400)

    _add_material(pg, 'Concrete')
    pg.fill('#conc_id', 'A4-4000'); pg.fill('#conc_supplier', 'Test Ready Mix')
    pg.click('text=+ Add admixture'); pg.fill('#conc_admixList .rep-card:nth-child(1) [data-f=product]', 'AE-1')
    pg.click('text=+ Add aggregate source')
    pg.fill('#conc_aggList .rep-card:nth-child(1) [data-f=source]', 'Test Pit')
    pg.select_option('#conc_aggList .rep-card:nth-child(1) select', 'Other')
    pg.fill('#conc_aggList .rep-card:nth-child(1) [data-f=typeOther]', '3/8" chip')
    pg.evaluate('saveMaterial()'); pg.wait_for_timeout(400)

    hma, conc = pg.evaluate('data.contracts[0].materials')
    assert hma['hma_plant'] == 'Test Plant' and hma['hma_filler'] == 1.5 and len(hma['hma_bins']) == 3
    assert conc['conc_supplier'] == 'Test Ready Mix'
    assert conc['conc_agg'][0]['type'] == 'Other' and conc['conc_agg'][0]['typeOther'] == '3/8" chip'
    assert conc['conc_admix'][0]['product'] == 'AE-1'
