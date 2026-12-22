#!/usr/bin/env python3
"""Make the MADE-UP quantity summary sheets tests/data/sample_sumsheets.pdf for tests/test_sumsheets.py.

Laid out like the sheets between the typical sections and the first roadway sheet of an NDOT plan set (the 3-sheets):
  page 1-2  SUMMARY OF BASE AND SURFACE QUANTITIES (rows under headings, a heading that goes on over the page break,
            county totals, an ITS row outside its county's total)
  page 3    SUMMARY OF EARTH WORK with the APPROACH EXCAVATION list beside it
  page 4    guide post and object marker counts
The sheet numbers are only in the bookmarks.
Needs: pip install reportlab"""
import os
from reportlab.pdfgen import canvas

OUT = os.path.join(os.path.dirname(__file__), '..', 'tests', 'data', 'sample_sumsheets.pdf')
W, H = 1224, 792


class Sheet:
    def __init__(self, c, name, title):
        self.c = c
        c.setFont('Helvetica-Bold', 11); c.drawCentredString(400, H - 30, title)
        c.setFont('Helvetica', 8); c.drawString(900, H - 30, 'MADE-UP DATA FOR TESTS')
        key = 'p' + str(c.getPageNumber()); c.bookmarkPage(key); c.addOutlineEntry(name, key)

    def text(self, x, y, s, size=8):
        self.c.setFont('Helvetica', size); self.c.drawString(x, H - y, s)

    def mid(self, x, y, s, size=8):
        self.c.setFont('Helvetica', size); self.c.drawCentredString(x, H - y, s)


UNITS = [(290, 'STATIONS'), (440, 'FEET'), (490, 'INCH'), (560, 'CUYD'), (650, 'FEET'), (700, 'INCH'), (755, 'PER STA'), (820, 'TONS'), (900, 'FEET'), (950, 'INCH'), (1005, 'PER STA'), (1070, 'TONS'), (1160, 'SQYD')]


def paving(c, name, rows):
    s = Sheet(c, name, 'SUMMARY OF BASE AND SURFACE QUANTITIES')
    s.text(445, 60, 'BASE AGGREGATE (TYPE 1 CLASS B)'); s.text(670, 60, 'PLANTMIX DENSE GRADE SURFACE'); s.text(920, 60, 'PLANTMIX OPEN GRADE'); s.text(1145, 60, 'COLD'); s.text(275, 74, 'LENGTH'); s.text(1140, 74, 'MILLING')
    for x, u in UNITS: s.mid(x, 100, u)
    y = 120
    for r in rows:
        if isinstance(r, str): s.text(60, y, r)
        else:
            label, base, dense, opn, mill = r
            s.text(60, y, label)
            if '+' in label:
                pads = ' to ' not in label                          # an area (hundreds of SQYD) instead of a length and width
                s.mid(290, y, '2.76' if pads else '10.00')
                for x, v, on in ((440, '24.00', base), (490, '6', base), (650, '24.00', dense), (700, '3', dense), (755, '12.04', dense), (900, '24.00', opn), (950, '0.75', opn), (1005, '3.01', opn)):
                    if pads and x in (440, 650, 900): continue
                    if on and x == 900: s.mid(880, y, '24.00'); s.mid(900, y, 'to'); s.mid(920, y, '18.00')     # a taper
                    elif on: s.mid(x, y, v)
            for x, v in ((560, base), (820, dense), (1070, opn), (1160, mill)):
                if v: s.mid(x, y, v)
        y += 14
    c.showPage()


def earth(c, name):
    s = Sheet(c, name, 'SUMMARY OF EARTH WORK')
    cols = [(330, ['ROADWAY', 'EXCAVATION']), (430, ['REMOVAL OF', 'COMPOSITE SURFACE']), (530, ['DRAINAGE', 'EXCAVATION']), (630, ['ROADWAY', 'EXCAVATION', '(HYDRAULICS)']), (730, ['EMBANKMENT']), (830, ['BORROW'])]
    for x, ws in cols:
        for i, w in enumerate(ws): s.mid(x, 58 + 10 * i, w)
        s.mid(x, 92, 'CUYD')
    # BORROW leaves the composite surface out and is blank on one row: the reader works it out from the other columns
    rows = ['CHURCHILL COUNTY', 'RIVER EAST', ('"E" 30+00.00 to "E" 40+00.00', '250', '50', '', '60', '380', '130'), 'DITCH REALIGNMENT', ('"E" 12+00.00 to "E" 14+00.00', '', '75.5', '40', '', '10', ''),
            'PADS', ('RT', '', '', '', '', '70.5', '70.5'), ('CHURCHILL COUNTY TOTAL', '250', '125.5', '40', '60', '460.5', '200.5'),
            'PERSHING COUNTY', 'DEPOT', ('"E" 60+00.00 to "E" 70+00.00', '900', '', '', '', '15', '-885'), 'DEPOT FILL', ('"E" 70+00.00 to "E" 72+00.00', '', '', '', '', '1185', '1185'),
            ('PERSHING COUNTY TOTAL', '900', '', '', '', '1200', '300'), ('PROJECT TOTAL', '1150', '125.5', '40', '60', '1660.5', '500.5'), 'SUMMARY OF COLD MILLINGS- CHURCHILL COUNTY', ('MILLINGS GENERATED TONS', '1200', '', '', '', '', '')]
    y = 115
    for r in rows:
        if isinstance(r, str): s.text(60, y, r)
        else:
            s.text(60, y, r[0])
            for (x, _), v in zip(cols, r[1:]):
                if v: s.mid(x, y, v)
        y += 14
    s.text(920, 70, 'APPROACH EXCAVATION'); s.mid(1130, 92, 'CUYD')
    for i, (a, v) in enumerate([('"E" 15+50.00', '20.25'), ('"E" 18+25.00', '14.25'), ('CHURCHILL COUNTY TOTAL', '34.50')]): s.text(920, 110 + 14 * i, a); s.mid(1130, 110 + 14 * i, v)
    c.showPage()


def posts(c, name):
    s = Sheet(c, name, 'MISCELLANEOUS QUANTITIES')
    for i, (a, b, v) in enumerate([('TYPE 1 REFLECTORS (WHITE)', 'PERSHING', '30'), ('TYPE 1 REFLECTORS (WHITE)', 'CHURCHILL', '20'), ('TYPE 2 REFLECTORS (WHITE)', 'CHURCHILL', '4')]):
        s.text(425, 70 + 13 * i, a); s.text(577, 70 + 13 * i, b); s.text(662, 70 + 13 * i, v)
    s.text(811, 96, 'TYPE 3 OBJECT MARKERS'); s.text(1120, 96, '6'); s.text(577, 112, 'TOTAL:'); s.text(662, 112, '54'); s.mid(550, 55, 'GUIDEPOSTS')
    c.showPage()


def main():
    c = canvas.Canvas(OUT, pagesize=(W, H), invariant=1)
    paving(c, 'Sheet 3 [Revised]', ['US50 NB MILL & OVERLAY', ('"E" 10+00.00 to "E" 20+00.00', '', '200.10', '30.05', '5000.00')])
    paving(c, 'Sheet 3A [Revised]', [('"E" 20+00.00 to "E" 30+00.00', '', '210.20', '31.00', '5100.00'), 'US 50 NB WIDENING', 'RIVER EAST', ('"E" 30+00.00 to "E" 40+00.00', '150.50', '120.40', '12.00', ''),
                             'GRAVEL ACCESS PADS', ('"E" 41+00.00', '46.00', '', '', ''), ('CHURCHILL COUNTY TOTAL', '196.50', '530.70', '73.05', '10100.00'),
                             'PERSHING COUNTY', 'US 50 SB WIDENING', 'DEPOT', ('"E" 60+00.00 to "E" 70+00.00', '300.00', '250.25', '25.25', ''), ('MISCELLANEOUS COLD MILLING 4%', '', '', '', '404.00'), ('ITS QUANTITIES', '20.00', '', '', ''),
                             ('PERSHING COUNTY TOTAL', '300.00', '250.25', '25.25', ''), ('ROADWAY TOTAL', '496.50', '780.95', '98.30', '10504.00')])
    earth(c, 'Sheet 3B [Revised]')
    posts(c, 'Sheet 3C')
    c.save()


if __name__ == '__main__':
    main()
