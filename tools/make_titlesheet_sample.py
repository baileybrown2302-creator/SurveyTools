#!/usr/bin/env python3
"""Make the MADE-UP title sheets tests/data/sample_titlesheet.pdf (text) and sample_titlesheet_scan.pdf (a picture of the same
sheet) for tests/test_manuals.py: the DESIGN CRITERIA list of an NDOT title sheet, with map labels beside it.
Needs: pip install reportlab pypdfium2 pillow"""
import io, os
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader

DATA = os.path.join(os.path.dirname(__file__), '..', 'tests', 'data')
W, H = 1224, 792
LIST = [('2018', ['AASHTO POLICY ON GEOMETRIC', 'DESIGN OF HIGHWAYS AND STREETS']), ('2023', ['MUTCD 11TH EDITION']), ('2020', ['ROADSIDE DESIGN GUIDE']), ('2019', ['NDOT DESIGN GUIDE']),
        ('2024', ['NDOT STANDARD PLANS FOR ROAD', 'AND BRIDGE CONSTRUCTION']), ('2014', ['NDOT STANDARD SPECIFICATIONS FOR', 'ROAD AND BRIDGE CONSTRUCTION'])]


def sheet(c):
    def t(x, y, s, size=7): c.setFont('Helvetica', size); c.drawString(x, H - y, s)
    c.rect(56, 40, 1140, 720)
    t(420, 66, 'STATE OF NEVADA', 14); t(400, 130, 'CONSTRUCTION PLANS', 24); t(430, 170, 'MADE-UP DATA FOR TESTS', 14)
    t(102, 58, 'INDEX OF SHEETS', 9); t(73, 72, '1 - 1A'); t(140, 72, 'TITLE SHEETS'); t(73, 80, '2 - 2C'); t(140, 80, 'TYPICAL SECTIONS')
    t(73, 140, 'DESIGN CRITERIA'); y = 155
    for year, lines in LIST:
        t(73, y, year)
        for s in lines: t(102, y, s); y += 8
    # beside and under the list: not part of it
    t(290, 163, 'SAMPLE COUNTY', 14); t(290, 208, 'SAMPLETOWN'); t(73, 262, '2026'); t(102, 262, 'TRAFFIC COUNT')


c = canvas.Canvas(os.path.join(DATA, 'sample_titlesheet.pdf'), pagesize=(W, H), invariant=1); sheet(c); c.showPage(); c.save()
import pypdfium2
img = pypdfium2.PdfDocument(os.path.join(DATA, 'sample_titlesheet.pdf'))[0].render(scale=200 / 72, grayscale=True).to_pil().convert('1')
b = io.BytesIO(); img.save(b, 'PNG'); b.seek(0)
c = canvas.Canvas(os.path.join(DATA, 'sample_titlesheet_scan.pdf'), pagesize=(W, H), invariant=1); c.drawImage(ImageReader(b), 0, 0, W, H); c.showPage(); c.save()
