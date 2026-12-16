#!/usr/bin/env python3
"""Make the MADE-UP combined plan set tests/data/sample_planset.pdf for tests/test_planset.py.

One PDF with every kind of sheet the app reads, so Plan Set Import can be tested in one pass:
  page 1  title sheet (ignored)
  page 2  Location Control sheet: control point table on alignment "S1"
  page 3  Project Alignment sheet: "S1" listing (POT - PC - curve - PT - POT)
  page 4  a drawing sheet with ordinary text (ignored)
  pages 5-7  the lighting / signal / ITS schedule sheets of tests/data/sample_schedules_text.pdf

Every value is invented: contract 3999 "US-50 DEMO OVERLAY", alignment "S1".
Needs reportlab and pypdf.   python3 tools/make_planset_sample.py
"""
import io, math, os
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'tests', 'data')
W, H = 1224, 792

# ── made-up alignment "S1": POT 10+00 → tangent → curve (R 1500, right) → tangent → POT ──
N0, E0, AZ1, T1, R, DELTA, T2 = 14740000.000, 2289000.000, 80.0, 600.0, 1500.0, 20.0, 700.0
STA0 = 1000.0


def pt(n, e, az, d):
    a = math.radians(az)
    return n + d * math.cos(a), e + d * math.sin(a)


PC = pt(N0, E0, AZ1, T1)
L = R * math.radians(DELTA)
CC = pt(*PC, AZ1 + 90, R)
AZ2 = AZ1 + DELTA
PT = pt(*CC, AZ2 - 90, R)
POT2 = pt(*PT, AZ2, T2)
STA_PC, STA_PT = STA0 + T1, STA0 + T1 + L
STA_END = STA_PT + T2
TAN = R * math.tan(math.radians(DELTA / 2))
PI = pt(*PC, AZ1, TAN)


def at(sta, off):
    """Point at a station and offset (+ right) on S1."""
    if sta <= STA_PC:
        n, e = pt(N0, E0, AZ1, sta - STA0); az = AZ1
    elif sta <= STA_PT:
        ang = AZ1 + math.degrees((sta - STA_PC) / R)
        n, e = pt(*CC, ang - 90, R); az = ang
    else:
        n, e = pt(*PT, AZ2, sta - STA_PT); az = AZ2
    return pt(n, e, az + 90, off)


def fsta(s):
    return f'{int(s // 100)}+{s % 100:05.2f}'


def brg(az):
    az %= 360
    if az < 90: q, a = ('N', 'E'), az
    elif az < 180: q, a = ('S', 'E'), 180 - az
    elif az < 270: q, a = ('S', 'W'), az - 180
    else: q, a = ('N', 'W'), 360 - az
    d = int(a); m = int((a - d) * 60); s = round(((a - d) * 60 - m) * 60)
    if s == 60: s = 0; m += 1
    if m == 60: m = 0; d += 1
    return f'{q[0]} {d}°{m:02d}\'{s:02d}" {q[1]}'


def dms(a):
    d = int(a); m = int((a - d) * 60); s = round(((a - d) * 60 - m) * 60)
    return f'{d}°{m:02d}\'{s:02d}"'


POINTS = [  # name, station, offset (+ right), elevation, note
    ('CP-101', 1150.00, -45.00, 4720.15, 'NHD BRASS CAP'),
    ('CP-102', 1480.00, 52.50, 4722.88, 'REBAR & CAP'),
    ('CP-103', 1900.00, -60.00, 4725.31, 'NHD BRASS CAP'),
    ('CP-104', 2350.00, 48.25, 4728.04, 'REBAR & CAP'),
]


def title_block(c, sheet, title):
    c.rect(20, 20, W - 40, H - 40)
    c.rect(W - 300, 20, 280, 110)
    c.setFont('Helvetica-Bold', 9); c.drawString(W - 290, 112, 'STATE OF NEVADA (SAMPLE)')
    c.setFont('Helvetica', 8); c.drawString(W - 290, 98, 'US-50 DEMO OVERLAY  CONTRACT 3999')
    c.drawString(W - 290, 84, 'MADE-UP DATA FOR TESTS')
    c.setFont('Helvetica-Bold', 12); c.drawString(W - 290, 60, title)
    c.setFont('Helvetica', 8); c.drawString(W - 290, 40, 'SHEET NO.'); c.setFont('Helvetica-Bold', 11); c.drawString(W - 230, 40, sheet)


def make_pages():
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=(W, H))
    # 1 title sheet
    title_block(c, 'T1', 'TITLE SHEET')
    c.setFont('Helvetica-Bold', 28); c.drawCentredString(W / 2, H - 200, 'US-50 DEMO OVERLAY')
    c.setFont('Helvetica', 14)
    for i, t in enumerate(['CONTRACT 3999 (MADE UP FOR TESTS)', 'INDEX OF SHEETS', 'LOCATION CONTROL ..... LC1 - LC2',
                           'LIGHTING / SIGNAL / ITS SCHEDULES ..... LT01, SG01, IT01']):
        c.drawCentredString(W / 2, H - 260 - i * 24, t)
    c.showPage()
    # 2 Location Control: control table
    title_block(c, 'LC1', 'LOCATION CONTROL')
    c.setFont('Helvetica', 9)
    c.drawString(60, H - 60, 'HORIZONTAL DATUM: NAD83/94 NEVADA STATE PLANE WEST ZONE, US SURVEY FEET')
    c.drawString(60, H - 74, 'COORDINATES ARE GRID. g(f) = 0.99970000')
    c.setFont('Helvetica-Bold', 10); c.drawString(60, H - 110, 'CONSTRUCTION CONTROL')
    c.setFont('Helvetica', 9); c.drawString(60, H - 128, 'ALIGNMENT: "S1" US-50 CENTERLINE')
    xs = {'name': 60, 'n': 170, 'e': 290, 'z': 400, 'sta': 480, 'd': 610, 'note': 690}
    y = H - 160
    c.setFont('Helvetica-Bold', 9)
    for k, t in [('name', 'NAME'), ('n', 'NORTHING'), ('e', 'EASTING'), ('z', 'ELEVATION'), ('sta', 'STATION'), ('d', "DISTANCE(')"), ('note', 'NOTE')]:
        c.drawString(xs[k], y, t)
    c.setFont('Helvetica', 9)
    for name, sta, off, z, note in POINTS:
        y -= 20
        n, e = at(sta, off)
        c.drawString(xs['name'], y, name); c.drawString(xs['n'], y, f'{n:.3f}'); c.drawString(xs['e'], y, f'{e:.3f}')
        c.drawString(xs['z'], y, f'{z:.2f}'); c.drawString(xs['sta'], y, f'"S1" {fsta(sta)}')
        c.drawString(xs['d'], y, f'{off:.2f}'); c.drawString(xs['note'], y, note)
    c.showPage()
    # 3 Project Alignment listing
    title_block(c, 'LC2', 'LOCATION CONTROL')
    c.setFont('Helvetica-Bold', 11); c.drawString(60, H - 60, 'PROJECT ALIGNMENT')
    c.setFont('Helvetica', 9)
    rows = ['ALIGNMENT',
            f'"S1" {fsta(STA0)} P.O.T. {N0:.3f} {E0:.3f}',
            f'{brg(AZ1)} {T1:.2f}\'',
            f'"S1" {fsta(STA_PC)} P.C. {PC[0]:.3f} {PC[1]:.3f}',
            f'P.I. {PI[0]:.3f} {PI[1]:.3f}',
            f'C.C. {CC[0]:.3f} {CC[1]:.3f}',
            f'R = {R:.2f}\'',
            f'D = {dms(DELTA)} RT',
            f'L = {L:.2f}\'',
            f'T = {TAN:.2f}\'',
            f'"S1" {fsta(STA_PT)} P.T. {PT[0]:.3f} {PT[1]:.3f}',
            f'{brg(AZ2)} {T2:.2f}\'',
            f'"S1" {fsta(STA_END)} P.O.T. {POT2[0]:.3f} {POT2[1]:.3f}']
    for i, t in enumerate(rows):
        c.drawString(60, H - 90 - i * 18, t)
    c.showPage()
    # 4 ordinary drawing sheet
    title_block(c, 'P1', 'PLAN AND PROFILE')
    c.setFont('Helvetica', 10)
    for i, t in enumerate(['REMOVE EXISTING PAVEMENT', 'CONSTRUCT 3" PLANTSMIX SURFACING', 'SEE TYPICAL SECTIONS FOR DETAILS',
                           'MATCH EXISTING AT BEGIN AND END OF PROJECT']):
        c.drawString(100, H - 120 - i * 20, t)
    c.showPage()
    c.save()
    return PdfReader(io.BytesIO(buf.getvalue()))


def main():
    w = PdfWriter()
    for p in make_pages().pages:
        w.add_page(p)
    for p in PdfReader(os.path.join(DATA, 'sample_schedules_text.pdf')).pages:
        w.add_page(p)
    out = os.path.join(DATA, 'sample_planset.pdf')
    with open(out, 'wb') as f:
        w.write(f)
    print('wrote', out, len(w.pages), 'pages')


if __name__ == '__main__':
    main()
