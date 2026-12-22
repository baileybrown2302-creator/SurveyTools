#!/usr/bin/env python3
"""Make the MADE-UP Agreement Estimate tests/data/sample_aeb.pdf for tests/test_planset_multi.py.

Contract 3999, two breakouts on letter pages, laid out like an NDOT AEB (labels, item table, totals). In breakout 03
the 502 0710 line doesn't multiply out (150 x 20.00 is printed as 3,100.00), so the import has something to check.
Needs: pip install reportlab"""
import os
from reportlab.pdfgen import canvas

OUT = os.path.join(os.path.dirname(__file__), '..', 'tests', 'data', 'sample_aeb.pdf')
W, H = 792, 612

BREAKOUTS = [
    ('01', 'ROADWAY LYON COUNTY', '10+00.00', '20+00.00', [
        ('2030140', '955.000', 'CUYD', 'ROADWAY EXCAVATION', '10.00', '9,550.00'),
        ('6230226', '2.000', 'EACH', 'NO. 5 PULL BOX', '500.00', '1,000.00')], '10,550.00'),
    ('03', 'STRUCTURES LYON COUNTY', '20+00.00', '30+00.00', [
        ('5020710', '150.000', 'CUYD', 'CLASS A CONCRETE (MODIFIED)', '20.00', '3,100.00'),
        ('6270110', '10.000', 'SQFT', 'PERMANENT SIGNS', '30.00', '300.00')], '3,300.00'),
]


def main():
    c = canvas.Canvas(OUT, pagesize=(W, H), invariant=1)

    def t(x, y, s, right=False):
        c.setFont('Helvetica', 7.4); (c.drawRightString if right else c.drawString)(x, H - y, s)

    for no, desc, a, b, items, total in BREAKOUTS:
        t(300, 40, 'AGREEMENT ESTIMATE  -  MADE-UP DATA FOR TESTS')
        t(30, 70, 'CONTRACT # :'); t(178, 70, '3999'); t(400, 70, 'PROJECT EA :'); t(520, 70, '70001')
        t(30, 85, 'PROJECT NAME :'); t(178, 85, 'SAMPLE HIGHWAY')
        t(30, 100, 'CONTRACTOR :'); t(178, 100, 'EXAMPLE PAVING INC')
        t(30, 131, 'BREAKOUT NO. :'); t(178, 131, no)
        t(30, 156, 'BREAKOUT DESCRIPTION :'); t(178, 156, desc); t(545, 156, 'BEGIN STATIONING :'); t(650, 156, a)
        t(30, 181, 'PHASE :'); t(178, 181, 'C2C'); t(545, 181, 'END STATIONING :'); t(650, 181, b)
        t(30, 215, 'PAY ITEM NO'); t(200, 215, 'QUANTITY', True); t(215, 215, 'UNIT'); t(280, 215, 'DESCRIPTION'); t(620, 215, 'UNIT PRICE', True); t(740, 215, 'AMOUNT', True)
        y = 235
        for i, q, u, d, p, m in items:
            t(30, y, i); t(200, y, q, True); t(215, y, u); t(280, y, d); t(620, y, p, True); t(740, y, m, True); y += 16
        t(400, y + 20, 'BREAKOUT TOTAL'); t(740, y + 20, total, True)
        c.showPage()
    c.save()


if __name__ == '__main__':
    main()
