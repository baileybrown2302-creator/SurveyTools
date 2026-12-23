#!/usr/bin/env python3
"""Make the MADE-UP structure list sheets tests/data/sample_structlists.pdf for tests/test_structlists.py.

Laid out like an NDOT structure list: one quantity column per bid item on the left (description written
sideways, item number, unit), then NOTE NO., DESCRIPTION and STATION TO STATION. Rows are grouped under
"SHEET n" lines; TOTAL rows at the bottom.
  page 1  roadway STRUCTURE LIST (item numbers written across, no NOTE header, a two-line station range,
          a quantity-only line that belongs to the row above)
  page 2  DRAINAGE STRUCTURE LIST (item numbers sideways, NOTE NO. header, county headers, "SHEET 6 CONT.",
          two-line descriptions, county and grand totals)
  page 3  LIGHTING AND ITS STRUCTURE LIST (notes are sheet names, no SHEET lines, no descriptions,
          LIGHTING / ITS group headings)
  The drainage and lighting titles take two lines, as on real sheets.
  page 4  a general notes sheet that only mentions the structure list (must not be read as one)
  page 5  plan sheet 4: a note legend (circled number, station, description with the offset) that numbers
          the notes differently from the list, a two-line station, callout circles and a dimension in the drawing
  page 6  plan sheet 6: drainage notes with "STA, OFF" pairs (a drop inlet, riprap from one offset to another)

Every value is invented: contract 3999 "US-50 DEMO OVERLAY", alignment "S1".
Needs reportlab.   python3 tools/make_structlist_sample.py
"""
import os
from reportlab.pdfgen import canvas

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'data', 'sample_structlists.pdf')
W, H = 1224, 792
COL0, PITCH = 70, 46          # first quantity column centre, column spacing
HEAD_TOP, UNITS_Y = H - 90, H - 300
ROW_H = 16


def title_block(c, sheet, title):
    c.rect(20, 20, W - 40, H - 40)
    c.rect(W - 300, 20, 280, 110)
    c.setFont('Helvetica-Bold', 9); c.drawString(W - 290, 112, 'STATE OF NEVADA (SAMPLE)')
    c.setFont('Helvetica', 8); c.drawString(W - 290, 98, 'US-50 DEMO OVERLAY  CONTRACT 3999')
    c.drawString(W - 290, 84, 'MADE-UP DATA FOR TESTS')
    c.setFont('Helvetica-Bold', 12); c.drawString(W - 290, 60, title)
    c.setFont('Helvetica', 8); c.drawString(W - 290, 40, 'SHEET NO.'); c.setFont('Helvetica-Bold', 11); c.drawString(W - 230, 40, sheet)


def table(c, title, items, note_head, rows, rotated_numbers):
    """items: [(item_no, [desc lines], unit)]; rows: list of dicts or ('sheet'|'text', str)."""
    c.setFont('Helvetica-Bold', 16)
    for i, t in enumerate(title.split('\n')):           # a title can take two lines: "DRAINAGE" / "STRUCTURE LIST"
        c.drawCentredString(W / 2 - 150, H - 50 - i * 20, t)
    n = len(items)
    x_note = COL0 + PITCH * (n - 1) + PITCH / 2 + 14
    x_desc, x_sta = x_note + 50, x_note + 380
    # header rules
    c.line(COL0 - PITCH / 2, HEAD_TOP, x_sta + 260, HEAD_TOP)
    c.line(COL0 - PITCH / 2, UNITS_Y - 6, x_sta + 260, UNITS_Y - 6)
    for i, (no, desc, unit) in enumerate(items):
        x = COL0 + i * PITCH
        c.line(x - PITCH / 2, HEAD_TOP, x - PITCH / 2, 150)
        # sideways description: first line leftmost, reading bottom to top
        c.saveState(); c.setFont('Helvetica', 8)
        for j, t in enumerate(desc):
            c.saveState(); c.translate(x - 8 + j * 10, UNITS_Y + 60); c.rotate(90); c.drawString(0, 0, t); c.restoreState()
        if rotated_numbers:
            c.saveState(); c.translate(x + 14, UNITS_Y + 60); c.rotate(90); c.setFont('Helvetica-Bold', 8); c.drawString(0, 0, no); c.restoreState()
        c.restoreState()
        c.setFont('Helvetica-Bold', 7)
        if not rotated_numbers:
            c.drawCentredString(x, UNITS_Y + 30, no)
        c.drawCentredString(x, UNITS_Y, unit)
    c.setFont('Helvetica-Bold', 8)
    if note_head:
        c.drawString(x_note, UNITS_Y + 10, 'NOTE'); c.drawString(x_note, UNITS_Y, 'NO.')
    c.drawString(x_desc + 100, UNITS_Y, 'DESCRIPTION')
    c.drawString(x_sta + 60, UNITS_Y, 'STATION TO STATION')
    y = UNITS_Y - 24
    for r in rows:
        if isinstance(r, tuple):
            kind, t = r
            c.setFont('Helvetica-Bold', 8)
            c.drawString(x_desc + 110 if kind == 'group' else x_desc if kind == 'sheet' else x_desc + 60, y, t)
            y -= ROW_H; continue
        c.setFont('Helvetica', 8)
        for i, q in r.get('q', {}).items():
            c.drawCentredString(COL0 + i * PITCH, y, q)
        if r.get('note'):
            c.drawString(x_note + 4, y, r['note'])
        for j, t in enumerate(r.get('desc', [])):
            c.drawString(x_desc, y - j * ROW_H, t)
        for j, t in enumerate(r.get('sta', [])):
            c.drawString(x_sta, y - j * ROW_H, t)
        if r.get('total'):
            c.setFont('Helvetica-Bold', 8); c.drawString(x_desc, y, r['total'])
        y -= ROW_H * max(1, len(r.get('desc', [])), len(r.get('sta', [])))


def legend(c, x, y, note, sta, desc):
    """One note of a plan sheet's legend: circled number, station (one or two lines), description lines."""
    yc = y - (len(sta) - 1) * 6
    c.circle(x, yc + 2.5, 7)
    c.setFont('Helvetica', 7); c.drawCentredString(x, yc, note)
    c.setFont('Helvetica', 8)
    for j, t in enumerate(sta):
        c.drawString(x + 16, y - j * 12, t)
    for j, t in enumerate(desc):
        c.drawString(x + 110, y - j * 12, t)


def plan_sheet(c, sheet, notes, callouts):
    title_block(c, sheet, 'PLAN AND PROFILE')
    c.setFont('Helvetica', 10); c.drawString(60, H - 50, '- LEGEND -')
    c.setFont('Helvetica', 8); c.drawString(60, H - 66, 'NOTE: DEPICTED UTILITY LOCATIONS ARE APPROXIMATE ONLY.')
    # a made-up road and the note callouts in the drawing
    c.line(80, 420, W - 80, 440); c.line(80, 380, W - 80, 400)
    c.setFont('Helvetica', 7); c.drawString(500, 450, '+33.23'); c.drawString(500, 442, "25.86' RT.")
    for (x, y, n) in callouts:
        c.circle(x, y + 2.5, 7); c.drawCentredString(x, y, n)
    y = 300
    for (note, sta, desc) in notes:
        legend(c, 300, y, note, sta, desc)
        y -= 14 * max(len(sta), len(desc)) + 8


def main():
    c = canvas.Canvas(OUT, pagesize=(W, H))

    # 1 ── roadway STRUCTURE LIST ──
    title_block(c, 'SL1', 'STRUCTURE LIST')
    items = [('623 1820', ['3-INCH CONDUIT'], 'LINFT'),
             ('623 1300', ['PULL BOX,', 'TYPE 7'], 'EACH'),
             ('406 0010', ['PRIME COAT'], 'TON'),
             ('613 0110', ['CONCRETE CURB', 'AND GUTTER'], 'LINFT'),
             ('201 0100', ['CLEARING AND', 'GRUBBING'], 'LS')]
    rows = [('sheet', 'SHEET 4'),
            {'note': '1', 'q': {0: '120', 1: '2'}, 'desc': ['INSTALL 3-INCH CONDUIT AND PULL BOXES'], 'sta': ["'S1' 10+50 TO 'S1' 12+10"]},
            {'note': '2', 'q': {3: '85'}, 'desc': ['CONSTRUCT CURB AND GUTTER (TYPE 1)'], 'sta': ["'S1' 14+00", "TO 'S1' 14+85"]},
            ('sheet', 'SHEET 5'),
            {'note': '3', 'q': {2: '12.5'}, 'desc': ['PRIME COAT AT APPROACH'], 'sta': ["'S1' 18+20 LT"]},
            {'q': {0: '13'}},
            {'note': '4', 'q': {4: 'LS'}, 'desc': ['CLEARING AND GRUBBING'], 'sta': ["'S1' 10+00 TO 'S1' 26+00"]},
            # a wide second description line that reaches toward the station column
            {'note': '5', 'q': {2: '3'}, 'desc': ['IF SOFT SUBGRADE IS FOUND, PLACE DRAIN ROCK AND', 'GEOTEXTILE SHALL BE PLACED AS DIRECTED BY THE RESIDENT ENGINEER.'],
             'sta': ["'S1' 20+00", "'S1' 21+50"]},
            {'total': 'TOTAL', 'q': {0: '133', 1: '2', 2: '15.5', 3: '85', 4: 'LS'}}]
    table(c, 'STRUCTURE LIST', items, False, rows, rotated_numbers=False)
    c.showPage()

    # 2 ── DRAINAGE STRUCTURE LIST ──
    title_block(c, 'SL2', 'DRAINAGE STRUCTURE LIST')
    items = [('609 0220', ['18-INCH RCP,', 'CLASS III'], 'LINFT'),
             ('609 0710', ['DROP INLET,', 'TYPE 1'], 'EACH'),
             ('206 0110', ['STRUCTURE', 'EXCAVATION'], 'CUYD'),
             ('610 0100', ['RIPRAP'], 'SQYD')]
    rows = [('text', 'LYON COUNTY'),
            ('sheet', 'SHEET 6'),
            {'note': 'D1', 'q': {0: '64', 2: '22'}, 'desc': ['INSTALL 18-INCH RCP', 'WITH FLARED END SECTIONS'], 'sta': ["'S1' 15+40", "64' LT TO 64' RT"]},
            {'note': 'D2', 'q': {1: '1', 2: '4.5'}, 'desc': ['CONSTRUCT DROP INLET'], 'sta': ["'S1' 16+10 RT"]},
            ('sheet', 'SHEET 6 CONT.'),
            {'note': 'D3', 'q': {3: '30'}, 'desc': ['PLACE RIPRAP AT OUTLET'], 'sta': ["'S1' 16+40 RT"]},
            {'total': 'LYON COUNTY TOTAL', 'q': {0: '64', 1: '1', 2: '26.5', 3: '30'}},
            ('text', 'MINERAL COUNTY'),
            ('sheet', 'SHEET D2'),
            {'note': 'D1', 'q': {0: '48', 2: '18'}, 'desc': ['EXTEND 18-INCH RCP'], 'sta': ["'S1' 24+75"]},
            {'total': 'MINERAL COUNTY TOTAL', 'q': {0: '48', 2: '18'}},
            {'total': 'TOTAL', 'q': {0: '112', 1: '1', 2: '44.5', 3: '30'}}]
    table(c, 'DRAINAGE\nSTRUCTURE LIST', items, True, rows, rotated_numbers=True)
    c.showPage()

    # 3 ── LIGHTING AND ITS STRUCTURE LIST ──
    title_block(c, 'SL3', 'LIGHTING AND ITS STRUCTURE LIST')
    items = [('623 0100', ['LIGHTING', 'POLE'], 'EACH'),
             ('623 1820', ['3-INCH CONDUIT'], 'LINFT'),
             ('624 0500', ['ITS CABINET'], 'EACH')]
    # no descriptions: the notes are sheet names, grouped under centred LIGHTING / ITS headings
    rows = [('text', 'LYON COUNTY'),
            ('group', 'LIGHTING'),
            {'note': 'LT03', 'q': {0: '4', 1: '310'}, 'sta': ["'S1' 11+00", "'S1' 14+10"]},
            ('group', 'ITS'),
            {'note': 'ITS05', 'q': {1: '95', 2: '1'}, 'sta': ["'S1' 20+00", "'S1' 20+40"]},
            {'total': 'TOTAL', 'q': {0: '4', 1: '405', 2: '1'}},
            {'total': 'USE TOTAL*', 'q': {0: '4', 1: '446', 2: '1'}},
            ('text', '*USE TOTAL INCLUDES A BOOST ON LINFT QUANTITIES')]
    table(c, 'LIGHTING, AND ITS\nSTRUCTURE LIST', items, True, rows, rotated_numbers=False)
    c.showPage()

    # 4 ── general notes that mention the list ──
    title_block(c, 'GN1', 'GENERAL NOTES')
    c.setFont('Helvetica', 10)
    for i, t in enumerate(['1. SEE STRUCTURE LIST FOR QUANTITIES AND LOCATIONS.', '2. SEE DRAINAGE STRUCTURE LIST FOR PIPE LENGTHS.',
                           '3. QUANTITIES ARE IN LINFT, EACH AND LS AS SHOWN.']):
        c.drawString(80, H - 120 - i * 20, t)
    c.showPage()

    # 5 ── plan sheet 4: its legend numbers the curb and gutter note 3 (the list says 2) ──
    plan_sheet(c, '4', [
        ('1', ["'S1' 10+50", "'S1' 12+10"], ["INSTALL 3-INCH CONDUIT AND PULL BOXES 18.50' RT."]),
        ('3', ["'S1' 14+00"], ["CONSTRUCT CURB AND GUTTER (TYPE 1) 24.00' LT."]),
        ('9', ["'S1' 15+75"], ['PERPETUATE SURVEY MONUMENT']),
    ], [(400, 430, '1'), (640, 395, '3'), (760, 436, '9')])
    c.showPage()

    # 6 ── plan sheet 6: drainage notes with station, offset pairs ──
    plan_sheet(c, '6', [
        ('D1', ["'S1' 15+40", "'S1' 15+40"], ['INSTALL 18-INCH RCP WITH FLARED END SECTIONS.']),
        ('D2', ["'S1' 16+10"], ["CONSTRUCT DROP INLET, 'S1' 16+10, 22.5' RT (GRATE = 4380.10)."]),
        ('D3', ["'S1' 16+40"], ["PLACE RIPRAP AT OUTLET FROM 'S1' 16+40, 30.0' RT", "TO 'S1' 16+40, 45.0' RT."]),
    ], [(500, 425, 'D1'), (560, 400, 'D2')])
    c.showPage()
    c.save()
    print('wrote', OUT)


if __name__ == '__main__':
    main()
