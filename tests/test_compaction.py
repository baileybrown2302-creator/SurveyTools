"""Soil Compaction (T103G) and Thinlift Compaction (T335): the numbers the crew copies into the official program.

These lock in the calculations: % compaction from wet density and moisture, the 6% count check, the T335
random-block locations, and the T335 pass/fail criteria. Change them only on purpose.
"""
import pytest

RANDOM_BLOCK_1 = [0.576, 0.892, 0.669, 0.609, 0.971, 0.730, 0.948, 0.726, 0.482, 0.824]


@pytest.fixture(params=['', 'beta/'], ids=['main', 'beta'])
def prefix(request):
    return request.param


def _open(pg, page):
    pg.goto(pg.base + page)
    pg.wait_for_timeout(900)


# ─── Soil Compaction (T103G) ─────────────────────────────────────────────────

def _soil_new(pg, prefix=''):
    _open(pg, prefix + 'soilcompaction.html')
    pg.evaluate('newRecord()')
    pg.wait_for_timeout(300)


def test_soil_percent_compaction(new_page, prefix):
    pg = new_page()
    _soil_new(pg, prefix)
    pg.fill('#f_maxDryDensity', '132.5')
    pg.evaluate("setTab('readings')")
    for sel, v in [('#d_count_0', '1486'), ('#d_count_1', '1512'), ('#d_wd_0', '141.9'), ('#d_wd_1', '141.8'),
                   ('#m_count_0', '69'), ('#m_count_1', '68'), ('#m_pct_0', '13.6'), ('#m_pct_1', '13.8')]:
        pg.fill(sel, v)
    c = pg.evaluate('recalc()')
    dd = (141.9 / 1.136 + 141.8 / 1.138) / 2
    assert c['avgDD'] == pytest.approx(dd)
    assert c['pctComp'] == pytest.approx(dd / 132.5 * 100)       # 94.16 %
    assert c['passed'] is True and c['dCount'] == 2 and c['mCount'] == 2
    assert c['dCheck']['pct'] == pytest.approx(26 / 1499 * 100)
    assert 'Within 6%' in pg.inner_text('#density6Check')

    # Corrected MDD wins over MDD; a higher minimum fails the same test
    pg.evaluate("setTab('info')")
    pg.fill('#f_corrMaxDryDensity', '130.0')
    pg.fill('#f_minPctCompaction', '97')
    pg.evaluate('readFields()')
    c = pg.evaluate('recalc()')
    assert c['pctComp'] == pytest.approx(dd / 130.0 * 100)        # 95.97 %
    assert c['passed'] is False


def test_soil_six_percent_rule_uses_four_readings(new_page, prefix):
    pg = new_page()
    _soil_new(pg, prefix)
    pg.fill('#f_maxDryDensity', '130')
    pg.evaluate("setTab('readings')")
    for sel, v in [('#d_count_0', '1400'), ('#d_count_1', '1520')]:
        pg.fill(sel, v)
    assert 'exceeds 6%' in pg.inner_text('#density6Check')
    assert pg.is_visible('#d_wd_2')
    for sel, v in [('#d_wd_0', '140'), ('#d_wd_1', '142'), ('#d_wd_2', '141'), ('#d_wd_3', '143'),
                   ('#m_count_0', '70'), ('#m_count_1', '70'), ('#m_pct_0', '10'), ('#m_pct_1', '10')]:
        pg.fill(sel, v)
    c = pg.evaluate('recalc()')
    assert c['dCount'] == 4 and c['avgWD'] == pytest.approx(141.5)
    # dry density pairs only as far as both sets of readings go (moisture has 2)
    assert c['avgDD'] == pytest.approx((140 / 1.1 + 142 / 1.1) / 2)


def test_soil_results_and_list(new_page, prefix):
    pg = new_page()
    _soil_new(pg, prefix)
    pg.fill('#f_maxDryDensity', '132.5')
    pg.evaluate("setTab('readings')")
    for sel, v in [('#f_station', '12+50'), ('#f_materialType', 'Granular Backfill'),
                   ('#d_count_0', '1486'), ('#d_count_1', '1512'), ('#d_wd_0', '141.9'), ('#d_wd_1', '141.8'),
                   ('#m_count_0', '69'), ('#m_count_1', '68'), ('#m_pct_0', '13.6'), ('#m_pct_1', '13.8')]:
        pg.fill(sel, v)
    pg.evaluate("setTab('results')")
    assert '94.2' in pg.inner_text('#resultsContent')
    pg.evaluate('saveNow()'); pg.wait_for_timeout(400)
    pg.click('#navBack'); pg.wait_for_timeout(400)
    card = pg.inner_text('#recordList')
    assert '94.2%' in card
    assert 'Granular Backfill' in card and 'Sta 12+50' in card     # read from the test run, not "Soil Test"


def test_soil_export_saves_a_file(new_page, prefix):
    pg = new_page(width=1280, downloads=True)
    _soil_new(pg, prefix)
    pg.evaluate("setTab('results')")
    with pg.expect_download() as dl:
        pg.click('#exportBtn')
    assert dl.value.suggested_filename.startswith('soiltest_') and dl.value.suggested_filename.endswith('.json')


# ─── Thinlift Compaction (T335) ──────────────────────────────────────────────

def _thin_section(pg, prefix='', begin='10+00', end='20+00', width='12', rice='150'):
    _open(pg, prefix + 'thinlift.html')
    pg.evaluate('newRecord()')
    pg.wait_for_timeout(300)
    pg.fill('#f_beginStation', begin)
    pg.fill('#f_endStation', end)
    pg.fill('#f_width', width)
    pg.fill('#f_ricePcf', rice)
    pg.select_option('#blockSelect', '1')
    pg.evaluate('generateLocations()')
    pg.wait_for_timeout(200)


def _thin_readings(pg, per_test):
    """per_test: list of 4-reading lists, one per location."""
    for i, rdgs in enumerate(per_test):
        for j, v in enumerate(rdgs):
            pg.evaluate(f"(() => {{ const el = document.getElementById('rdg_{i}_{j}'); el.value = '{v}'; updateReading({i},{j}); }})()")


def test_thinlift_random_block_locations(new_page, prefix):
    pg = new_page()
    _thin_section(pg, prefix)
    tests = pg.evaluate('currentRecord.tests')
    assert len(tests) == 5
    seg = 1000 / 5
    for i, t in enumerate(tests):
        exact = 1000 + i * seg + RANDOM_BLOCK_1[i] * seg
        assert t['exactStation'] == pytest.approx(round(exact, 1))
        assert t['station'] == round(exact / 25) * 25
        assert t['distFromEdge'] == pytest.approx(round(RANDOM_BLOCK_1[i + 5] * 12, 1))
    assert pg.evaluate('currentRecord.randomBlockNumber') == 1


def test_thinlift_pass_and_fail(new_page, prefix):
    pg = new_page()
    _thin_section(pg, prefix)
    # 140 / 150 = 93.3 %, 141 / 150 = 94.0 %: every location in 90-97, average in 92-96
    _thin_readings(pg, [[140, 140, 140, 140]] * 3 + [[141, 141, 141, 141]] * 2)
    assert pg.evaluate('currentRecord.tests[0].pctCompaction') == pytest.approx(140 / 150 * 100)
    pg.evaluate('refreshResults()')
    txt = pg.inner_text('#resultsContent')
    mean = (3 * 140 + 2 * 141) / 5 / 150 * 100
    assert f'{mean:.1f}%' in txt and 'FAIL' not in txt and 'PASS' in txt

    # One location at 147 / 150 = 98 % is over the 97 % single-location maximum
    _thin_readings(pg, [[147, 147, 147, 147]])
    pg.evaluate('refreshResults()')
    assert 'FAIL' in pg.inner_text('#resultsContent')


def test_thinlift_correction_factor_and_joint(new_page, prefix):
    pg = new_page()
    _thin_section(pg, prefix)
    pg.evaluate("setTab('setup')")
    pg.fill('#f_correctionFactor', '1.02')
    pg.evaluate('onRefChange()')
    _thin_readings(pg, [[137, 138, 139, 138]] * 5)
    t = pg.evaluate('currentRecord.tests[0]')
    assert t['correctedDensity'] == pytest.approx(138 * 1.02)
    assert t['pctCompaction'] == pytest.approx(138 * 1.02 / 150 * 100)
    # Joint uses the lowest reading x correction factor
    pg.evaluate("(() => { ['130','134'].forEach((v, j) => { const el = document.getElementById('jrdg_0_' + j); el.value = v; updateJointReading(0, j); }); })()")
    assert pg.evaluate('currentRecord.tests[0].jointMinPct') == pytest.approx(130 * 1.02 / 150 * 100)


def test_thinlift_list_badge(new_page, prefix):
    pg = new_page()
    _thin_section(pg, prefix)
    _thin_readings(pg, [[140, 140, 140, 140]] * 3)
    pg.evaluate('saveRecord()'); pg.wait_for_timeout(300)
    pg.evaluate('closeRecord()'); pg.wait_for_timeout(500)
    assert '3 OF 5 ENTERED' in pg.inner_text('#recordList').upper()

    pg.click('#recordList .record-card'); pg.wait_for_timeout(400)
    _thin_readings(pg, [[140, 140, 140, 140]] * 3 + [[141, 141, 141, 141]] * 2)
    pg.evaluate('saveRecord()'); pg.wait_for_timeout(300)
    pg.evaluate('closeRecord()'); pg.wait_for_timeout(500)
    assert 'PASS 93.6%' in pg.inner_text('#recordList').upper()

    pg.click('#recordList .record-card'); pg.wait_for_timeout(400)
    _thin_readings(pg, [[147, 147, 147, 147]])
    pg.evaluate('saveRecord()'); pg.wait_for_timeout(300)
    pg.evaluate('closeRecord()'); pg.wait_for_timeout(500)
    txt = pg.inner_text('#recordList').upper()
    assert 'FAIL' in txt and '1 LOC' in txt


def test_thinlift_export_saves_a_file(new_page, prefix):
    pg = new_page(width=1280, downloads=True)
    _thin_section(pg, prefix)
    pg.evaluate("setTab('results')")
    with pg.expect_download() as dl:
        pg.evaluate('exportRecord()')
    assert dl.value.suggested_filename.startswith('thinlift_T335_')


def test_thinlift_opening_a_test_keeps_its_own_values(new_page, prefix):
    """Opening test B after test A must show B's section, RICE and factors, not A's left in the form."""
    pg = new_page()
    _thin_section(pg, prefix, begin='10+00', end='20+00', width='12', rice='150')
    pg.evaluate('saveRecord()'); pg.wait_for_timeout(300)
    a_id = pg.evaluate('currentRecord.id')
    pg.evaluate('closeRecord()'); pg.wait_for_timeout(400)
    pg.evaluate('startBlank && startBlank()' if prefix else 'newRecord()'); pg.wait_for_timeout(300)
    pg.fill('#f_beginStation', '30+00'); pg.fill('#f_endStation', '40+00'); pg.fill('#f_width', '24'); pg.fill('#f_ricePcf', '145')
    pg.fill('#f_correctionFactor', '0.98'); pg.evaluate('onRefChange()')
    pg.evaluate('setCorrelation(true)')
    pg.select_option('#blockSelect', '2'); pg.evaluate('generateLocations()')
    pg.evaluate('saveRecord()'); pg.wait_for_timeout(300)
    b_id = pg.evaluate('currentRecord.id')
    pg.evaluate('closeRecord()'); pg.wait_for_timeout(400)

    for rid, want in [(a_id, (1000, 2000, 12, 150, 1.0, False)), (b_id, (3000, 4000, 24, 145, 0.98, True)), (a_id, (1000, 2000, 12, 150, 1.0, False))]:
        pg.evaluate(f"openRecord('{rid}')"); pg.wait_for_timeout(400)
        got = pg.evaluate('[currentRecord.beginStation, currentRecord.endStation, currentRecord.width, currentRecord.ricePcf, currentRecord.correctionFactor, currentRecord.isCorrelation]')
        assert tuple(got) == want
        pg.evaluate('closeRecord()'); pg.wait_for_timeout(400)
    # and nothing wrong was written back
    saved = pg.evaluate(f"ftGetCompactionTest('{a_id}').then(r => [r.beginStation, r.ricePcf])")
    assert saved == [1000, 150]
