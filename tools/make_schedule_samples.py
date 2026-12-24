#!/usr/bin/env python3
"""Make the MADE-UP sample schedule PDFs in tests/data/ for tests/test_schedules.py.

They copy the layout of NDOT lighting / signal / ITS schedule sheets (11x17 landscape, a title row inside
each table frame, grouped header rows, item numbers split into a group cell and a sequence cell, alignment
label + station in two cells, multi-line rows with partial rules, EX. column, existing rows in green) but
every value is invented: contract 3999 "US-50 DEMO OVERLAY", alignment label "S1".

  sample_schedules_text.pdf     text layer, page 1 stored portrait with /Rotate 90 (like many plan sets)
  sample_schedules_existing.pdf existing work drawn in green cell by cell, one EX. column per group of columns
  sample_schedules_scanned.pdf  pictures only (no text), read with OCR

Needs reportlab and pypdf, and pdftoppm (poppler) for the scanned copy.
  python3 tools/make_schedule_samples.py
"""
import io, os, subprocess, tempfile
from reportlab.lib.colors import black, Color
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'data')
W, H = 1224, 792          # 17 x 11 in, landscape
GREEN = Color(0.0, 0.55, 0.15)
BRIGHT = Color(0, 1, 0)         # the pure green some plan sets use
FONT, FS = 'Helvetica', 7.5


def text_c(c, x0, x1, y, s, size=FS, bold=False):
    c.setFont('Helvetica-Bold' if bold else FONT, size)
    c.drawCentredString((x0 + x1) / 2, y, s)


def table(c, x, ytop, title, cols, rows, sub_h=13, fs=FS):
    """cols: [(path, width, multi)]  path = 'GROUP|NAME' (two columns with the same path share one header cell);
       multi = True for a column with one value per sub-row.
       rows: [{'cells': {col index: value or [values]}, 'n': sub-rows, 'green': bool, 'gc': column indexes drawn in bright green}]
       Returns the y of the table bottom."""
    xs = [x]
    for _, w, _ in cols:
        xs.append(xs[-1] + w)
    x1 = xs[-1]
    paths = [p.split('|') for p, _, _ in cols]
    levels = max(len(p) for p in paths)
    hh = 12                                       # header level height
    c.setLineWidth(0.8)
    c.setStrokeColor(black); c.setFillColor(black)
    # frame top + title row
    c.line(x, ytop, x1, ytop)
    text_c(c, x, x1, ytop - 12, title, size=fs + 1.5, bold=True)
    y = ytop - 17
    c.line(x, y, x1, y)
    # header: one band per level; a cell spans the columns that share the same path prefix
    hy = y
    for lv in range(levels):
        top, bot = hy - lv * hh, hy - (lv + 1) * hh
        i = 0
        while i < len(cols):
            p = paths[i]
            if len(p) <= lv:            # this column's label ended at an upper level (spans down)
                i += 1; continue
            j = i
            while j + 1 < len(cols) and paths[j + 1][:lv + 1] == p[:lv + 1] and len(paths[j + 1]) > lv:
                j += 1
            last = len(p) == lv + 1
            ybot = hy - levels * hh if last else bot
            text_c(c, xs[i], xs[j + 1], (top + ybot) / 2 - 2.5, p[lv], size=fs - 0.5, bold=True)
            if not last:
                c.line(xs[i], bot, xs[j + 1], bot)
            i = j + 1
    # header verticals: between columns, from the level where their paths part
    hb = hy - levels * hh
    for i in range(1, len(cols)):
        a, b = paths[i - 1], paths[i]
        if a == b:
            continue
        k = 0
        while k < min(len(a), len(b)) and a[k] == b[k]:
            k += 1
        c.line(xs[i], hy - k * hh, xs[i], hb)
    c.line(x, hb, x1, hb)
    # data rows
    y = hb
    for r in rows:
        n = r.get('n', 1)
        h = n * sub_h
        col = GREEN if r.get('green') else black
        for ci, (_, w, multi) in enumerate(cols):
            v = r['cells'].get(ci, '')
            c.setFillColor(BRIGHT if ci in r.get('gc', ()) else col)
            if isinstance(v, list):
                for k, s in enumerate(v):
                    c.setFillColor(BRIGHT if ci in r.get('gc', ()) or (ci, k) in r.get('gc', ()) else col)
                    text_c(c, xs[ci], xs[ci + 1], y - (k + 0.5) * sub_h - 2.5, s, size=fs)
            elif v:
                text_c(c, xs[ci], xs[ci + 1], y - h / 2 - 2.5, v, size=fs)
            c.setFillColor(black)
            if multi and n > 1:                    # partial rules between sub-rows
                for k in range(1, n):
                    c.line(xs[ci], y - k * sub_h, xs[ci + 1], y - k * sub_h)
        y -= h
        c.line(x, y, x1, y)
    for xv in xs:
        c.line(xv, hb, xv, y)
    c.line(x, ytop, x, y); c.line(x1, ytop, x1, y)
    return y


def title_block(c, sheet, name, contract='3999'):
    # top-right sheet number box
    c.setLineWidth(1)
    c.rect(W - 120, H - 52, 100, 40)
    text_c(c, W - 120, W - 20, H - 24, 'SHEET NO.', size=6, bold=True)
    text_c(c, W - 120, W - 20, H - 44, sheet, size=12, bold=True)
    # bottom-right title block
    c.rect(W - 250, 18, 230, 120)
    text_c(c, W - 250, W - 20, 120, 'STATE OF NEVADA (SAMPLE)', size=7, bold=True)
    text_c(c, W - 250, W - 20, 100, 'US-50 DEMO OVERLAY', size=8, bold=True)
    text_c(c, W - 250, W - 20, 80, 'CONTRACT ' + contract, size=7)
    text_c(c, W - 250, W - 20, 50, name, size=10, bold=True)
    text_c(c, W - 250, W - 20, 28, 'MADE-UP DATA FOR TESTS', size=6)
    c.rect(14, 14, W - 28, H - 28)


def sta(v):
    return '%d+%02d' % (v // 100, v % 100)


# ── Sheet LT01: conduit, pull box, luminaire and service pedestal schedules ──
def sheet_lt01(c):
    title_block(c, 'LT01', 'LIGHTING SCHEDULES')
    cond_cols = [('CON. RUN', 22, False), ('CON. RUN', 22, False), ('FROM', 90, False), ('TO', 90, False), ('LENGTH (LF)', 56, False),
                 ('DIR. DRILL', 48, False), ('EX.', 22, False), ('CONDUIT|SIZE', 34, True), ('CONDUIT|QTY', 30, True),
                 ('CONDUCTORS|SIZE', 40, True), ('CONDUCTORS|QTY', 38, True), ('COMMENTS', 120, False)]
    runs = [('01', '01', 'SP-01a', 'PULL BOX (01a)', '60', '', '', [('2"', '1', '#8', '3'), ('1"', '1', '#10', '2')], False, ''),
            ('01', '02', 'PULL BOX (01a)', 'POLE (0101)', '25', '', '', [('2"', '1', '#10', '2')], False, ''),
            ('01', '03', 'PULL BOX (01a)', 'PULL BOX (01b)', '250', 'X', '', [('2"', '1', '#8', '3'), ('2"', '1', '', ''), ('1"', '1', '#10', '2')], False, 'ONE SPARE'),
            ('01', '04', 'PULL BOX (01b)', 'POLE (0102)', '22', '', '', [('2"', '1', '#10', '2')], False, ''),
            ('01', '05', 'PULL BOX (01b)', 'PULL BOX (01c)', '255', '', 'X', [('2"', '1', '', '')], True, 'PROTECT IN PLACE'),
            ('01', '06', 'PULL BOX (01c)', 'POLE (0103)', '30', '', '', [('2"', '1', '#10', '2'), ('1"', '1', '#10', '2')], False, '')]
    rows = []
    for g, s, fr, to, ln, dd, ex, sub, green, cm in runs:
        rows.append({'n': len(sub), 'green': green, 'cells': {0: g, 1: s, 2: fr, 3: to, 4: ln, 5: dd, 6: ex, 7: [x[0] for x in sub], 8: [x[1] for x in sub],
                     9: [x[2] for x in sub], 10: [x[3] for x in sub], 11: cm}})
    table(c, 40, H - 40, 'CONDUIT RUN SCHEDULE', cond_cols, rows)

    pb_cols = [('NO.', 22, False), ('NO.', 20, False), ('PULL BOX|STATION', 22, False), ('PULL BOX|STATION', 46, False), ('PULL BOX|OFFSET', 40, False),
               ('PULL BOX|LT/RT', 32, False), ('EX.', 22, False), ('REMOVE EXISTING', 76, False), ('TYPE', 56, False), ('COMMENTS', 120, False)]
    pbs = [('01', 'a', 1145, 34, 'RT', '', '', 'NO. 3 1/2', '', False), ('01', 'b', 1395, 34, 'RT', 'X', '', 'NO. 3 1/2', 'PROTECT IN PLACE', True),
           ('01', 'c', 1655, 36, 'LT', '', '', 'NO. 5', '', False), ('01', 'd', 1902, 36, 'LT', '', 'X', 'NO. 5', 'REPLACE EXISTING PULL BOX', False),
           ('01', 'e', 2150, 41, 'RT', '', '', 'NO. 7', '', False)]
    rows = [{'green': gr, 'cells': {0: g, 1: s, 2: '"S1"', 3: sta(st), 4: f"{o}'", 5: sd, 6: ex, 7: rm, 8: ty, 9: cm}} for g, s, st, o, sd, ex, rm, ty, cm, gr in pbs]
    table(c, 40, H - 300, 'PULL BOX SCHEDULE', pb_cols, rows)

    lum_cols = [('NO.', 22, False), ('NO.', 22, False), ('POLE|STATION', 22, False), ('POLE|STATION', 46, False), ('POLE|OFFSET', 40, False),
                ('POLE|LT/RT', 32, False), ('POLE|TYPE', 50, False), ('EX.', 22, False), ('LUMINAIRE|WATTS', 40, False), ('LUMINAIRE|TYPE', 50, False), ('COMMENTS', 110, False)]
    lums = [('01', '01', 1150, 38, 'RT', '30-A', '', '150', 'LED-2', ''), ('01', '02', 1400, 38, 'RT', '30-A', '', '150', 'LED-2', ''),
            ('01', '03', 1650, 40, 'LT', '30-A', '', '150', 'LED-2', ''), ('01', '04', 1905, 40, 'LT', '30-A', '', '150', 'LED-2', 'BREAKAWAY BASE')]
    rows = [{'cells': {0: g, 1: s, 2: '"S1"', 3: sta(st), 4: f"{o}'", 5: sd, 6: ty, 7: ex, 8: w, 9: lt, 10: cm}} for g, s, st, o, sd, ty, ex, w, lt, cm in lums]
    table(c, 500, H - 300, 'STREET LIGHTING LUMINAIRE SCHEDULE', lum_cols, rows)

    sp_cols = [('LABEL', 50, False), ('STATION', 22, False), ('STATION', 46, False), ('OFFSET', 40, False), ('LT/RT', 32, False), ('EX.', 22, False),
               ('TYPE', 56, False), ('COMMENTS', 120, False)]
    rows = [{'cells': {0: 'SP-01a', 1: '"S1"', 2: sta(1100), 3: "52'", 4: 'RT', 5: '', 6: '120/240V', 7: 'NEW SERVICE'}}]
    table(c, 500, H - 470, 'SERVICE PEDESTAL LOCATION SCHEDULE', sp_cols, rows)


# ── Sheet ITS01: ITS conduit runs (multi-line) and ITS pole schedule ──
def sheet_its01(c):
    title_block(c, 'ITS01', 'ITS SCHEDULES')
    cond_cols = [('CON. RUN', 22, False), ('CON. RUN', 22, False), ('FROM', 96, False), ('TO', 96, False), ('LENGTH (LF)', 56, False),
                 ('DIR. DRILL', 48, False), ('EX.', 22, False), ('CONDUIT|SIZE', 34, True), ('CONDUIT|QTY', 30, True), ('CABLE|TYPE', 60, True), ('COMMENTS', 110, False)]
    runs = [('02', '01', 'CAB 02A', 'ITS VAULT (02a)', '18', '', [('3"', '2', 'FIBER 48SM'), ('2"', '1', 'POWER')], ''),
            ('02', '02', 'ITS VAULT (02a)', 'POLE (02A)', '35', '', [('2"', '1', 'CAT6'), ('2"', '1', 'POWER'), ('1"', '1', 'GROUND')], ''),
            ('02', '03', 'ITS VAULT (02a)', 'ITS VAULT (02b)', '410', 'X', [('3"', '2', 'FIBER 48SM'), ('3"', '1', 'EMPTY'), ('2"', '1', 'POWER'), ('1"', '1', 'GROUND')], 'EMPTY FOR FUTURE USE'),
            ('02', '04', 'ITS VAULT (02b)', 'POLE (02B)', '28', '', [('2"', '1', 'CAT6')], '')]
    rows = [{'n': len(sub), 'cells': {0: g, 1: s, 2: fr, 3: to, 4: ln, 5: dd, 7: [x[0] for x in sub], 8: [x[1] for x in sub], 9: [x[2] for x in sub], 10: cm}}
            for g, s, fr, to, ln, dd, sub, cm in runs]
    table(c, 40, H - 40, 'CONDUIT RUN SCHEDULE', cond_cols, rows)
    pole_cols = [('NO.', 22, False), ('NO.', 20, False), ('POLE|STATION', 22, False), ('POLE|STATION', 46, False), ('POLE|OFFSET', 40, False),
                 ('POLE|LT/RT', 32, False), ('POLE|TYPE', 50, False), ('EX.', 22, False), ('CCTV', 40, False), ('COMMENTS', 110, False)]
    rows = [{'cells': {0: '02', 1: 'A', 2: '"S1"', 3: sta(2210), 4: "60'", 5: 'RT', 6: '50 FT', 8: 'PTZ', 9: ''}},
            {'cells': {0: '02', 1: 'B', 2: '"S1"', 3: sta(2390), 4: "58'", 5: 'LT', 6: '50 FT', 8: 'FIXED', 9: 'LOWERING DEVICE'}}]
    table(c, 40, H - 330, 'POLE SCHEDULE', pole_cols, rows)


def sheet_notes(c):
    title_block(c, 'LT02', 'LIGHTING NOTES')
    c.setFont('Helvetica-Bold', 10); c.drawString(60, H - 80, 'GENERAL NOTES')
    c.setFont(FONT, 8)
    for i, s in enumerate(['1. ALL VALUES ON THESE SAMPLE SHEETS ARE MADE UP.', '2. CONDUIT DEPTH 30 INCHES MINIMUM (SAMPLE).',
                           '3. SEE LIGHTING SCHEDULES FOR LOCATIONS.']):
        c.drawString(60, H - 100 - i * 14, s)


# ── Signal sheets for the scanned copy ──
def sheet_t01(c):
    title_block(c, 'T01', 'SIGNAL POLE AND PULL BOX SCHEDULE')
    cols = [('NO.', 22, False), ('NO.', 20, False), ('POLE|STATION', 22, False), ('POLE|STATION', 48, False), ('POLE|OFFSET', 40, False),
            ('POLE|LT/RT', 32, False), ('POLE|TYPE', 40, False), ('EX.', 22, False), ('SIGNALS (VEH)|QUAD', 38, True),
            ('SIGNALS (VEH)|MOUNT', 42, True), ('SIGNALS (VEH)|TYPE', 38, True), ('COMMENTS', 120, False)]
    poles = [('01', 'A', 2050, 42, 'RT', '35A', [('1', 'MA', 'F'), ('1', 'MA', 'F'), ('1', 'SP', 'G')], False, ''),
             ('01', 'B', 2055, 44, 'LT', '35A', [('3', 'MA', 'F'), ('3', 'SP', 'G')], False, ''),
             ('01', 'C', 2120, 46, 'LT', '1B', [('2', 'SP', 'F'), ('2', 'SP', 'F')], False, ''),
             ('01', 'D', 2125, 45, 'RT', '35', [('4', 'MA', 'F'), ('4', 'MA', 'F'), ('4', 'SP', 'H')], True, 'EXISTING POLE TO REMAIN')]
    rows = [{'n': len(h), 'green': gr, 'cells': {0: g, 1: s, 2: '"S1"', 3: sta(st), 4: f"{o}'", 5: sd, 6: ty, 7: 'X' if gr else '',
                                                  8: [x[0] for x in h], 9: [x[1] for x in h], 10: [x[2] for x in h], 11: cm}} for g, s, st, o, sd, ty, h, gr, cm in poles]
    table(c, 40, H - 40, 'SIGNAL POLE SCHEDULE', cols, rows, sub_h=16, fs=8.5)
    pb_cols = [('NO.', 24, False), ('NO.', 22, False), ('PULL BOX|STATION', 24, False), ('PULL BOX|STATION', 50, False), ('PULL BOX|OFFSET', 42, False),
               ('PULL BOX|LT/RT', 34, False), ('EX.', 24, False), ('TYPE', 60, False), ('COMMENTS', 140, False)]
    pbs = [('01', 'a', 2040, 50, 'RT', 'NO. 5'), ('01', 'b', 2048, 52, 'LT', 'NO. 5'), ('01', 'c', 2080, 55, 'RT', 'NO. 7'),
           ('01', 'd', 2118, 54, 'LT', 'NO. 5'), ('01', 'e', 2130, 53, 'RT', 'NO. 5'), ('01', 'f', 2160, 48, 'RT', 'NO. 3 1/2')]
    rows = [{'cells': {0: g, 1: s, 2: '"S1"', 3: sta(st), 4: f"{o}'", 5: sd, 6: '', 7: ty, 8: ''}} for g, s, st, o, sd, ty in pbs]
    table(c, 40, H - 330, 'PULL BOX SCHEDULE', pb_cols, rows, sub_h=17, fs=8.5)


def signal_conduit(c, sheet, runs):
    title_block(c, sheet, 'CONDUIT SCHEDULE')
    cols = [('CON. RUN', 24, False), ('CON. RUN', 24, False), ('FROM', 100, False), ('TO', 100, False), ('LENGTH (LF)', 60, False),
            ('DIR. DRILL', 50, False), ('EX.', 24, False), ('CONDUIT|SIZE', 38, True), ('CONDUIT|QTY', 34, True), ('COMMENTS', 130, False)]
    rows = [{'n': len(sub), 'cells': {0: g, 1: s, 2: fr, 3: to, 4: ln, 7: [x[0] for x in sub], 8: [x[1] for x in sub], 9: ''}} for g, s, fr, to, ln, sub in runs]
    table(c, 40, H - 40, 'CONDUIT RUN SCHEDULE', cols, rows, sub_h=17, fs=8.5)


SIG_RUNS_1 = [('01', '01', 'CAB 01A', 'PULL BOX (01c)', '20', [('3"', '2'), ('2"', '1')]), ('01', '02', 'PULL BOX (01c)', 'POLE (01A)', '35', [('3"', '1')]),
              ('01', '03', 'PULL BOX (01a)', 'PULL BOX (01b)', '95', [('3"', '2')]), ('01', '04', 'PULL BOX (01b)', 'POLE (01B)', '12', [('3"', '1'), ('1"', '1')])]
SIG_RUNS_2 = [('01', '05', 'PULL BOX (01d)', 'POLE (01C)', '15', [('3"', '1')]), ('01', '06', 'PULL BOX (01e)', 'POLE (01D)', '18', [('3"', '1')]),
              ('01', '07', 'PULL BOX (01d)', 'PULL BOX (01e)', '90', [('3"', '2'), ('2"', '1')])]


def make_text(path):
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(W, H))
    c.setTitle('Sample schedules (made up)')
    sheet_lt01(c); c.showPage()
    sheet_its01(c); c.showPage()
    sheet_notes(c); c.showPage()
    c.save()
    r = PdfReader(io.BytesIO(buf.getvalue())); w = PdfWriter()
    for i, p in enumerate(r.pages):
        if i == 0:          # store page 1 portrait with /Rotate 90, the way many plan sets are saved
            p.rotate(-90); p.transfer_rotation_to_content(); p.rotate(90)
        w.add_page(p)
    w.add_metadata({'/Title': 'Sample schedules (made up)'})
    with open(path, 'wb') as f:
        w.write(f)


# ── Sheet LT05: existing work shown in green cell by cell, and an EX. column for each group ──
def sheet_existing(c):
    title_block(c, 'LT05', 'LIGHTING SCHEDULES')
    cols = [('CON. RUN', 22, False), ('CON. RUN', 22, False), ('FROM', 90, False), ('TO', 90, False), ('LENGTH (LF)', 56, False),
            ('CONDUIT|EX.', 24, False), ('CONDUIT|2"', 30, False), ('CONDUIT|3"', 30, False),
            ('POWER|EX.', 24, False), ('POWER|GRD #8', 50, False), ('POWER|PWR #8', 50, False), ('FIBER|EX.', 24, False), ('FIBER|BC', 30, False), ('COMMENTS', 120, False)]
    run = lambda no, ln, cells, gc=(), cm='': {'cells': {0: '05', 1: no, 2: 'PULL BOX (05a)', 3: 'PULL BOX (05b)', 4: ln, **cells, 13: cm}, 'gc': gc}
    rows = [run('01', '100', {5: 'X', 6: '1', 9: '1', 10: '2'}, (6,), 'NEW WIRES IN EXISTING CONDUIT'),
            run('02', '50', {6: '1', 9: '1', 10: '2'}, (2,)),                              # only the FROM cell is green
            run('03', '80', {5: 'X', 7: '1', 8: 'X', 9: '1', 10: '2', 12: '1'}),           # no green: the EX. marks decide
            run('04', '40', {5: 'X', 6: '1', 10: '2'}, range(14)),                         # all of it existing
            run('05', '30', {5: 'X', 6: '1', 7: '1'}, (5, 6)),                             # one of two conduits existing
            run('06', '20', {5: 'X', 6: '1'}, (6,))]                                       # nothing new on the line
    table(c, 40, H - 40, 'CONDUIT RUN SCHEDULE', cols, rows)
    multi = [('CON. RUN', 22, False), ('CON. RUN', 22, False), ('FROM', 90, False), ('TO', 90, False), ('LENGTH (LF)', 56, False), ('EX.', 22, False),
             ('CONDUIT|SIZE', 34, True), ('CONDUIT|QTY', 30, True), ('CONDUCTORS|SIZE', 40, True), ('CONDUCTORS|QTY', 38, True), ('COMMENTS', 120, False)]
    rows = [{'n': 2, 'gc': ((6, 0), (7, 0)), 'cells': {0: '06', 1: '01', 2: 'PULL BOX (05a)', 3: 'PULL BOX (05c)', 4: '200', 5: 'X',
                                                       6: ['2"', '3"'], 7: ['1', '1'], 8: ['#8', '#10'], 9: ['3', '2']}},
            {'n': 1, 'cells': {0: '06', 1: '02', 2: 'PULL BOX (05c)', 3: 'POLE (0501)', 4: '10', 6: ['2"'], 7: ['1'], 8: ['#8'], 9: ['3']}}]
    table(c, 40, H - 260, 'CONDUIT RUN SCHEDULE', multi, rows)
    lum = [('NO.', 22, False), ('NO.', 22, False), ('POLE|STATION', 22, False), ('POLE|STATION', 46, False), ('POLE|OFFSET', 40, False), ('POLE|LT/RT', 32, False),
           ('POLE|TYPE', 50, False), ('POLE|EX.', 22, False), ('LUMINAIRE|EX.', 60, False), ('LUMINAIRE|TYPE', 60, False), ('COMMENTS', 110, False)]
    pole = lambda no, ex, lt, gc: {'cells': {0: '05', 1: no, 2: '"S1"', 3: sta(3000 + int(no) * 100), 4: "38'", 5: 'RT', 6: '30-A', 7: ex, 9: lt}, 'gc': gc}
    table(c, 40, H - 420, 'STREET LIGHTING LUMINAIRE SCHEDULE', lum, [pole('01', '', 'LED-2', ()), pole('02', 'X', 'LED-2', range(8)), pole('03', 'X', 'LED-2', range(11))])

    ped = [('LABEL', 50, False), ('STATION', 22, False), ('STATION', 46, False), ('OFFSET', 40, False), ('LT/RT', 32, False), ('TYPE', 70, False),
           ('MODIFY EXISTING', 80, False), ('EX.', 22, False), ('COMMENTS', 120, False)]
    table(c, 640, H - 420, 'SERVICE PEDESTAL LOCATION SCHEDULE', ped, [{'cells': {0: 'SP-05a', 1: '"S1"', 2: sta(3050), 3: "52'", 4: 'RT', 5: '120/240V', 6: 'X', 7: 'X'}, 'gc': (0, 1, 2, 3, 4, 5, 7)}])

    # a run in existing conduit whose old wires come out and new ones go in; ground and power sizes without a label over them
    wires = [('CON. RUN', 22, False), ('CON. RUN', 22, False), ('FROM', 90, False), ('TO', 90, False), ('LENGTH (LF)', 56, False), ('CONDUIT|EX.', 24, False), ('CONDUIT|2"', 30, False),
             ('CONDUCTOR|EX.', 24, False), ('CONDUCTOR|#8', 34, False), ('CONDUCTOR|#8 ', 34, False), ('COMMENTS', 190, False)]
    run = lambda no, ex, n, gc, cm: {'cells': {0: '07', 1: no, 2: 'PULL BOX (05c)', 3: 'POLE (0501)', 4: '10', 5: ex, 6: '1', 8: '1', 9: n, 10: cm}, 'gc': gc}
    table(c, 40, H - 580, 'CONDUIT RUN SCHEDULE', wires, [run('01', '', '2', (), ''), run('02', 'X', '4', (0, 1, 3, 4, 5, 6), 'REMOVE EXISTING LIGHTING CONDUCTORS')])

    box = [('NO.', 22, False), ('NO.', 22, False), ('STATION', 22, False), ('STATION', 46, False), ('OFFSET', 40, False), ('LT/RT', 32, False), ('EX.', 22, False), ('TYPE', 100, False), ('COMMENTS', 150, False)]
    pb = lambda no, ex, gc, cm: {'cells': {0: '05', 1: no, 2: '"S1"', 3: sta(3000 + ord(no) * 3), 4: "40'", 5: 'LT', 6: ex, 7: 'NO. 7 PULL BOX, MOD', 8: cm}, 'gc': gc}
    table(c, 700, H - 260, 'PULL BOX SCHEDULE', box, [pb('a', '', (), ''), pb('b', 'X', (0, 1, 6), 'REPLACE EXISTING PULL BOX'), pb('c', 'X', range(9), '')])


# ── A scanned sheet: several circuits in one conduit, so the conduit's count belongs to the whole run ──
def sheet_circuits(c):
    title_block(c, 'LT06', 'CONDUIT SCHEDULE')
    cols = [('CON. RUN', 22, False), ('CON. RUN', 22, False), ('FROM', 90, False), ('TO', 90, False), ('LEN. LINFT', 40, False), ('CONDUIT|EX.', 24, False), ('CONDUIT|PLASTIC|2"', 34, False), ('CONDUIT|PLASTIC|3"', 34, False),
            ('CONDUCTOR|CIRCUIT|CIRCUIT #', 44, True), ('CONDUCTOR|GRD|#8', 34, True), ('CONDUCTOR|GRD|#6', 34, True), ('CONDUCTOR|PWR|#8', 34, True), ('CONDUCTOR|PWR|#6', 34, True), ('COMMENTS', 120, False)]
    run = lambda no, ln, n, cells, gc=(): {'n': n, 'gc': gc, 'cells': {0: '08', 1: no, 2: 'PULL BOX (08a)', 3: 'PULL BOX (08b)', 4: ln, **cells}}
    rows = [run('01', "16'", 2, {7: '1', 8: ['5', '9'], 9: ['', ''], 10: ['1', ''], 11: ['', ''], 12: ['2', '2']}),
            run('02', "144'", 1, {6: '1', 8: ['5'], 9: ['1'], 10: [''], 11: ['6'], 12: ['']}),
            run('03', "57'", 3, {7: '2', 8: ['5', '7', '9'], 9: ['1', '', ''], 10: ['', '', '1'], 11: ['2', '4', ''], 12: ['', '', '3']})]
    table(c, 60, H - 60, 'CONDUIT RUN SCHEDULE', cols, rows)


def make_existing(path):
    c = canvas.Canvas(path, pagesize=(W, H))
    c.setTitle('Sample schedules with existing work (made up)')
    sheet_existing(c); c.showPage(); c.save()


def make_scanned(path, sheets=None):
    tmp = tempfile.mkdtemp()
    vec = os.path.join(tmp, 'vec.pdf')
    c = canvas.Canvas(vec, pagesize=(W, H))
    for draw in sheets or (sheet_t01, lambda c: signal_conduit(c, 'T02', SIG_RUNS_1), lambda c: signal_conduit(c, 'T03', SIG_RUNS_2)):
        draw(c); c.showPage()
    c.save()
    subprocess.run(['pdftoppm', '-r', '200', '-png', vec, os.path.join(tmp, 'p')], check=True)
    pngs = sorted(f for f in os.listdir(tmp) if f.endswith('.png'))
    out = canvas.Canvas(path, pagesize=(W, H))
    out.setTitle('Sample scanned schedules (made up)')
    for f in pngs:
        out.drawImage(os.path.join(tmp, f), 0, 0, W, H)
        out.showPage()
    out.save()


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    make_text(os.path.join(OUT, 'sample_schedules_text.pdf'))
    make_existing(os.path.join(OUT, 'sample_schedules_existing.pdf'))
    make_scanned(os.path.join(OUT, 'sample_schedules_scanned.pdf'))
    make_scanned(os.path.join(OUT, 'sample_schedules_circuits.pdf'), [sheet_circuits])
    for f in ('sample_schedules_text.pdf', 'sample_schedules_existing.pdf', 'sample_schedules_circuits.pdf', 'sample_schedules_scanned.pdf'):
        print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')
