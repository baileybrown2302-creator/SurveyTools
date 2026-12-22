#!/usr/bin/env python3
"""Make the MADE-UP bridge plan sheets tests/data/sample_bridgeplans.pdf for tests/test_bridgeplans.py.

Laid out like NDOT structure plans, which have no structure list: quantities are in tables on the sheets.
  page 1  sheet B10, layout of a pair of bridges G-9001 N&S (no quantities; the title block has the bridge's name)
  page 2  sheet B11, QUANTITIES with a column per structure (G9001S QTY, G9001N QTY, TOTAL), zeros, a total off by
          one from rounding, and a sheet index beside the table
  page 3  sheet B20, I-9002: QUANTITY column, a two-line description, a "---" quantity; an I-80 title (a route,
          not a structure)
  page 4  sheet ST1, I-9002 striping layout (title block only)
  page 5  sheet ST2, STRIPING SUMMARY: "<structure> SUMMARY TOTALS" tables side by side (I-9002 is written H-9002
          here) and a VARIOUS BRIDGE TOTAL SUMMARY
  page 6  sheet 7, a roadway sheet with a bid item table that names no structure (must not be read)

Every value is invented. Needs reportlab.   python3 tools/make_bridgeplan_sample.py
"""
import os
from reportlab.pdfgen import canvas

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'data', 'sample_bridgeplans.pdf')
W, H = 1224, 792


def sheet(c, no, title, struct=''):
    """Border, the sheet number box (top right) and the title block (bottom right)."""
    c.rect(56, 27, 1149, 738)
    c.setFont('Helvetica', 6)
    for x, a, b in ((909, 'STATE', 'NEVADA'), (1000, 'PROJECT NO.', 'SAMPLE-0000(000)'), (1105, 'COUNTY', 'LYON')):
        c.drawString(x, 755, a); c.drawString(x, 741, b)
    c.drawString(1176, 759, 'SHEET'); c.drawString(1180, 752, 'NO.'); c.drawString(1178, 741, no)
    c.rect(986, 27, 219, 108)
    c.setFont('Helvetica', 8)
    c.drawCentredString(1095, 124, 'STATE OF NEVADA'); c.drawCentredString(1095, 114, 'DEPARTMENT OF TRANSPORTATION')
    c.setFont('Helvetica', 13)
    for i, t in enumerate(title):
        c.drawCentredString(1095, 88 - i * 16, t)
    if struct:
        c.drawRightString(1200, 34, struct)


def table(c, x, y, heads, rows, w=(38, 200, 45, 50), size=6, step=9):
    """heads: header texts (item, description, unit, quantity columns ...), rows: [item, desc lines, unit, qty ...]."""
    xs = [x]
    for i in range(1, len(heads)):
        xs.append(xs[-1] + (w[i - 1] if i < 4 else w[3]))
    c.setFont('Helvetica', size)
    for i, t in enumerate(heads):
        c.drawString(xs[i], y, t) if i < 3 else c.drawRightString(xs[i] + w[3] - 6, y, t)
    y -= step * 1.6
    for r in rows:
        c.drawString(xs[0], y, r[0]); c.drawString(xs[2], y, r[2])
        for i, q in enumerate(r[3:]):
            c.drawRightString(xs[3 + i] + w[3] - 6, y, q)
        for j, t in enumerate(r[1]):
            c.drawString(xs[1], y - j * (size + 1), t)
        y -= step + (len(r[1]) - 1) * (size + 1)


def main():
    c = canvas.Canvas(OUT, pagesize=(W, H))

    sheet(c, 'B10', ['US 50 - LY 12.34', 'SAMPLE CREEK BRIDGE'], 'G-9001 N&S')
    c.setFont('Helvetica', 6); c.drawString(800, 600, 'Remove existing overlay (Bid Item 202 0120). See Removal Details sheets.')
    c.showPage()

    sheet(c, 'B11', ['GENERAL NOTES', 'AND QUANTITIES'], 'G-9001 N&S')
    c.setFont('Helvetica', 9); c.drawString(180, 420, 'QUANTITIES'); c.drawString(520, 420, 'SHEET INDEX')
    table(c, 66, 400, ['ITEM NO.', 'ITEM DESCRIPTION', 'UNIT', 'G9001S QTY', 'G9001N QTY', 'TOTAL'], [
        ['202 0120', ['REMOVAL OF PORTION OF BRIDGE DECK'], 'SQ.YD.', '1,455', '1,061', '2,516'],
        ['202 0125', ['REMOVAL OF PORTION OF BRIDGE'], 'L.S.', '1', '1', '1'],
        ['206 0110', ['STRUCTURE EXCAVATION'], 'CU.YD.', '1,485', '976', '2,460'],
        ['503 0420', ['55 FOOT PRECAST CONCRETE MEMBERS'], 'EACH', '0', '12', '12'],
        ['506 0810', ['PEDESTRIAN RAIL, TYPE V (MODIFIED)'], 'LIN.FT.', '406', '370', '800']])
    c.setFont('Helvetica', 6)
    for i, (a, b) in enumerate([('B10', 'US50 - LY 12.34 Sample Creek Bridge'), ('B11', 'General Notes and Quantities')]):
        c.drawString(520, 385 - i * 9, a); c.drawString(560, 385 - i * 9, b)
    c.showPage()

    sheet(c, 'B20', ['I-80 - LY 1.23', 'SAMPLE ROAD', 'GRADE SEPARATION'], 'I-9002')
    c.setFont('Helvetica', 9); c.drawString(180, 220, 'QUANTITIES')
    table(c, 66, 200, ['ITEM NO.', 'ITEM DESCRIPTION', 'UNIT', 'QUANTITY'], [
        ['202 0160', ['REMOVAL OF EXPANSION JOINTS'], 'LINFT', '445'],
        ['496 0130', ['BRIDGE DECK PREPARATION AND', 'CONCRETE PLACEMENT'], 'SQYD', '30'],
        ['502 0360', ['CONCRETE BRIDGE DECK REPAIR'], 'FA', '---'],
        ['502 1990', ['PREFORMED JOINT FILLER, (1 1/2-INCH)'], 'LINFT', '226']])
    c.showPage()

    sheet(c, 'ST1', ['I-9002 STRIPING DETAILS'], 'I-9002')
    c.showPage()

    sheet(c, 'ST2', ['STRIPING SUMMARY'])
    hd = ['BID ITEM', 'DESCRIPTION', 'UNIT', 'TOTAL']
    white, yellow = ['EPOXY PAVEMENT STRIPING (8-INCH SOLID WHITE)'], ['EPOXY PAVEMENT STRIPING (8-INCH SOLID YELLOW)']
    c.setFont('Helvetica', 7); c.drawString(260, 560, 'H-9002 SUMMARY TOTALS'); c.drawString(760, 560, 'G-9001N SUMMARY TOTALS')
    c.drawString(500, 400, 'VARIOUS BRIDGE TOTAL SUMMARY')
    table(c, 160, 546, hd, [['6320930', white, 'LINFT', '358.00'], ['6321020', yellow, 'LINFT', '356.00']], w=(60, 220, 45, 50))
    table(c, 660, 546, hd, [['6320930', white, 'LINFT', '1,336.50']], w=(60, 220, 45, 50))
    table(c, 400, 386, hd, [['6320930', white, 'LINFT', '1,694.50'], ['6321020', yellow, 'LINFT', '356.00']], w=(60, 220, 45, 50))
    c.showPage()

    sheet(c, '7', ['I-80 ROADWAY', 'SUMMARY'])
    c.setFont('Helvetica', 9); c.drawString(180, 420, 'QUANTITIES')
    table(c, 66, 400, ['BID ITEM', 'DESCRIPTION', 'UNIT', 'QUANTITY'], [['406 0010', ['PRIME COAT'], 'TON', '12']], w=(60, 220, 45, 50))
    c.showPage()
    c.save()
    print('wrote', OUT)


if __name__ == '__main__':
    main()
