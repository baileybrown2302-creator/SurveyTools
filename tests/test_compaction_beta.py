"""Beta Testing tools: a new test starts from the last one, standard counts per gauge and day, next location."""
from test_compaction import _thin_readings

TODAY_JS = "new Date().toISOString().slice(0,10)"


def _soil_first_test(pg):
    pg.goto(pg.base + 'beta/soilcompaction.html'); pg.wait_for_timeout(900)
    pg.evaluate('newRecord()'); pg.wait_for_timeout(300)
    assert not pg.is_visible('#carryNote')               # nothing to start from yet
    assert "standard counts" in pg.inner_text('#stdCountNote')
    pg.fill('#f_nuclearSetNo', 'G-100')
    pg.fill('#f_testedBy', 'Test Tech')
    pg.fill('#f_dailyDensityCount', '2500')
    pg.fill('#f_dailyMoistureCount', '650')
    pg.fill('#f_maxDryDensity', '128.4')
    pg.fill('#f_moistureOffset', '-0.5')
    pg.evaluate("setTab('readings')")
    pg.fill('#f_station', '15+00')
    pg.fill('#f_materialType', 'Type 2 Base')
    pg.fill('#f_equipment', 'Smooth drum')
    pg.fill('#d_count_0', '1500')
    pg.evaluate('saveNow()'); pg.wait_for_timeout(400)
    pg.click('#navBack'); pg.wait_for_timeout(400)


def test_soil_new_test_starts_from_last(new_page):
    pg = new_page()
    _soil_first_test(pg)
    pg.click('#newTestBtn'); pg.wait_for_timeout(400)
    assert pg.is_visible('#carryNote') and 'Type 2 Base' in pg.inner_text('#carryNoteText')
    assert pg.input_value('#f_nuclearSetNo') == 'G-100'
    assert pg.input_value('#f_testedBy') == 'Test Tech'
    assert pg.input_value('#f_maxDryDensity') == '128.4'
    assert pg.input_value('#f_moistureOffset') == '-0.5'
    # same gauge, same day: standard counts come along
    assert pg.input_value('#f_dailyDensityCount') == '2500'
    assert 'Same counts' in pg.inner_text('#stdCountNote')
    pg.evaluate("setTab('readings')")
    assert pg.input_value('#f_materialType') == 'Type 2 Base'
    assert pg.input_value('#f_equipment') == 'Smooth drum'
    assert pg.input_value('#f_station') == '' and pg.input_value('#d_count_0') == ''
    # suggestions for the gauge and tester
    assert pg.evaluate("[...document.querySelectorAll('#gaugeList option')].map(o => o.value)") == ['G-100']

    pg.evaluate("setTab('info')")
    pg.click('#startBlankBtn'); pg.wait_for_timeout(300)
    assert pg.input_value('#f_nuclearSetNo') == '' and not pg.is_visible('#carryNote')


def test_soil_standard_counts_follow_gauge_and_date(new_page):
    pg = new_page()
    _soil_first_test(pg)
    pg.click('#newTestBtn'); pg.wait_for_timeout(400)
    # Another gauge has no counts today
    pg.fill('#f_dailyDensityCount', ''); pg.fill('#f_dailyMoistureCount', '')
    pg.fill('#f_nuclearSetNo', 'G-200'); pg.dispatch_event('#f_nuclearSetNo', 'change')
    assert pg.input_value('#f_dailyDensityCount') == ''
    assert 'G-200' in pg.inner_text('#stdCountNote')
    # Back to the first gauge: today's counts fill in
    pg.fill('#f_nuclearSetNo', 'G-100'); pg.dispatch_event('#f_nuclearSetNo', 'change')
    assert pg.input_value('#f_dailyDensityCount') == '2500' and pg.input_value('#f_dailyMoistureCount') == '650'


def test_soil_enter_moves_to_next_reading(new_page):
    pg = new_page()
    pg.goto(pg.base + 'beta/soilcompaction.html'); pg.wait_for_timeout(900)
    pg.evaluate('newRecord()'); pg.evaluate("setTab('readings')"); pg.wait_for_timeout(200)
    pg.focus('#d_count_0'); pg.keyboard.type('1500'); pg.keyboard.press('Enter')
    assert pg.evaluate('document.activeElement.id') == 'd_wd_0'


def _thin_first_test(pg):
    pg.goto(pg.base + 'beta/thinlift.html'); pg.wait_for_timeout(900)
    pg.evaluate('newRecord()'); pg.wait_for_timeout(300)
    assert not pg.is_visible('#carryNote')
    for sel, v in [('#f_materialType', 'PG 64-28NV Type 2C'), ('#f_liftLane', '1st lift NB'), ('#f_gaugeSetNumber', 'G-300'),
                   ('#f_testedBy', 'Test Tech'), ('#f_lotSublot', '1-1'), ('#f_beginStation', '10+00'), ('#f_endStation', '20+00'),
                   ('#f_width', '12'), ('#f_ricePcf', '150'), ('#f_correctionFactor', '1.015')]:
        pg.fill(sel, v)
    pg.evaluate('onRefChange()')
    pg.evaluate('generateLocations()'); pg.wait_for_timeout(200)
    _thin_readings(pg, [[140, 140, 140, 140]])
    pg.evaluate('saveRecord()'); pg.wait_for_timeout(300)
    pg.evaluate('closeRecord()'); pg.wait_for_timeout(500)


def test_thinlift_new_test_starts_from_last(new_page):
    pg = new_page()
    _thin_first_test(pg)
    pg.evaluate('newRecord()'); pg.wait_for_timeout(400)
    assert pg.is_visible('#carryNote')
    for sel, v in [('#f_materialType', 'PG 64-28NV Type 2C'), ('#f_liftLane', '1st lift NB'), ('#f_gaugeSetNumber', 'G-300'),
                   ('#f_testedBy', 'Test Tech'), ('#f_width', '12'), ('#f_correctionFactor', '1.015'),
                   ('#f_ricePcf', '150')]:                       # same day, so RICE comes along
        assert pg.input_value(sel) == v, sel
    assert pg.input_value('#f_beginStation') == '' and pg.input_value('#f_lotSublot') == ''

    # On a later day RICE is left for that day's RICE test
    pg.evaluate("(() => { allRecords[0].date = '2020-01-01'; })()")
    pg.evaluate('newRecord()'); pg.wait_for_timeout(400)
    assert pg.input_value('#f_ricePcf') == '' and pg.input_value('#f_gaugeSetNumber') == 'G-300'
    assert 'RICE' in pg.inner_text('#carryNoteText')

    pg.evaluate('startBlank()'); pg.wait_for_timeout(300)
    assert pg.input_value('#f_gaugeSetNumber') == '' and not pg.is_visible('#carryNote')


def test_thinlift_next_location(new_page):
    pg = new_page()
    pg.goto(pg.base + 'beta/thinlift.html'); pg.wait_for_timeout(900)
    pg.evaluate('newRecord()'); pg.wait_for_timeout(300)
    for sel, v in [('#f_beginStation', '10+00'), ('#f_endStation', '20+00'), ('#f_width', '12'), ('#f_ricePcf', '150')]:
        pg.fill(sel, v)
    pg.evaluate('generateLocations()'); pg.wait_for_timeout(200)
    pg.click('#test-card-0 .test-card-header')
    pg.focus('#rdg_0_0')
    for v in ['140', '141', '139', '140']:
        pg.keyboard.type(v); pg.keyboard.press('Enter')
    # after the 4th reading Enter opens the next location, ready for its first reading
    pg.wait_for_timeout(200)
    assert pg.evaluate('document.activeElement.id') == 'rdg_1_0'
    assert 'open' in pg.get_attribute('#test-card-1', 'class') and 'open' not in pg.get_attribute('#test-card-0', 'class')
    assert pg.evaluate('currentRecord.tests[0].readings') == [140, 141, 139, 140]
    pg.click('#test-card-1 >> text=Next: Test 3')
    assert 'open' in pg.get_attribute('#test-card-2', 'class')
