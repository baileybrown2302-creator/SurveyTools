#!/usr/bin/env python3
"""Make the MADE-UP sign and striping sheets tests/data/sample_signs.pdf for tests/test_signsheets.py.

  page 1  ST1: a striping sheet with the STRIPING QUANTITIES table (two counties and PROJECT TOTAL). An addendum's text boxes
          sit over two of its numbers: 1.50 is now 1.25 and 3.50 is now 3.25
  page 2  TS1: sign totals of each county (LYON's 627 0190 is 1 SQFT more than the signs, to get a warning)
  page 3  TS2: SIGN SUMMARY: county and alignment headings, new and removed panels, a removal with no area, a three-sided size
  page 4  TS3: the summary goes on, still in MINERAL COUNTY with no heading of its own
The TS sheet numbers are only in the bookmarks, as in real plan sets. Every value is invented.
Needs reportlab.   python3 tools/make_signs_sample.py
"""
import io, os
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import FreeText

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tests', 'data', 'sample_signs.pdf')
W, H = 1224, 792
# column centres of the sign summary
X = dict(remark=120, brace=205, inner=234, outer=262, posts=284, type=349, mount=413, slope=436, curb=461, w=481, x=496, h=513, area=544, bid=581,
         no=623, rw=653, rx=667, rh=683, rarea=714, rbid=751, msg=782, sta=1086, loc=1121, new=1150, rem=1180)
NEW, REM = '627 0190', '627 0240'


def txt(c, x, y, s, size=8, bold=False, left=False):
    c.setFont('Helvetica-Bold' if bold else 'Helvetica', size)
    (c.drawString if left else c.drawCentredString)(x, y, s)


def up(c, x, y, s):
    c.saveState(); c.translate(x + 3, y); c.rotate(90); c.setFont('Helvetica-Bold', 8); c.drawString(0, 0, s); c.restoreState()


def summary(c, rows):
    txt(c, 325, H - 72, 'SIGN SUMMARY', 26); txt(c, 545, H - 82, 'NEW LOCATIONS', 16, True); txt(c, 705, H - 82, 'REMOVALS', 16, True)
    y = H - 128
    for k, s in (('remark', 'Remarks'), ('brace', 'Brace'), ('inner', 'Inner'), ('outer', 'Outer'), ('type', 'Type and Size (in)'), ('slope', 'Slope'), ('no', 'Sign No.'), ('msg', 'Sign Message'), ('sta', 'Sign Station')):
        txt(c, X[k] + (145 if k == 'msg' else 0), y, s, bold=True)
    for k, a in (('x', 'New'), ('rx', 'Removal')):
        txt(c, X[k], y - 4, 'Panel Size', bold=True)
        b = X['bid' if k == 'x' else 'rbid']
        for i, s in enumerate((a, 'Bid Item', 'Number')):
            txt(c, b, y + 10 - i * 11, s, bold=True)
    for k, s in (('posts', '# of Posts'), ('mount', 'Mounting Ht. (ft)'), ('curb', 'Curb & Gutter'), ('area', 'Panel Area'), ('rarea', 'Panel Area'), ('loc', 'Location'), ('new', 'New'), ('rem', 'Removal')):
        up(c, X[k], y - 24, s)
    y = H - 162
    for r in rows:
        txt(c, X['slope'], y, ':')
        if isinstance(r, str):
            txt(c, X['msg'] + 145, y, r, bold=True)
        elif r:
            for k, v in r.items():
                if k in ('n', 'r'):
                    size, area = v
                    p = '' if k == 'n' else 'r'
                    if size:
                        a = size.split(' x ', 1); txt(c, X[p + 'w'], y, a[0]); txt(c, X[p + 'x'] + (8 if ' x ' in a[1] else 0), y, 'x ' + a[1] if ' x ' in a[1] else 'x')
                        if ' x ' not in a[1]: txt(c, X[p + 'h'], y, a[1])
                    if area: txt(c, X[p + 'area'], y, area)
                    txt(c, X[p + 'bid'], y, r.get('bid', NEW) if k == 'n' else REM)
                elif k == 'post':
                    n, kind, inner, ht, sl, cg = v
                    txt(c, X['posts'], y, n); txt(c, X['type'], y, kind); txt(c, X['inner'], y, inner); txt(c, X['mount'], y, ht)
                    txt(c, X['slope'] - 9, y, sl); txt(c, X['slope'] + 8, y, '1'); txt(c, X['curb'], y, cg)
                elif k != 'bid':
                    txt(c, X[k], y, v, left=k == 'msg')
        y -= 13
    c.showPage()


def main():
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=(W, H))
    # 1 -- striping
    txt(c, 1170, H - 40, 'SHEET', 6); txt(c, 1170, H - 48, 'NO.', 6); txt(c, 1170, H - 62, 'ST1', 9)
    txt(c, 1100, 90, 'DEPARTMENT OF TRANSPORTATION'); txt(c, 1100, 60, 'PERMANENT STRIPING DETAIL', 12)
    txt(c, 380, 300, 'STRIPING QUANTITIES')
    for x, s in ((120, 'ITEM NO.'), (270, 'DESCRIPTION'), (420, 'UNIT'), (470, 'TOTAL'), (520, 'TOTAL'), (580, 'PROJECT TOTAL')):
        txt(c, x, 284, s, 7)
    txt(c, 470, 274, 'MINERAL', 7); txt(c, 520, 274, 'LYON', 7)
    for i, r in enumerate((('6320920', 'EPOXY PAVEMENT STRIPING (6-INCH SOLID WHITE)', 'MILE', '2.00', '1.50', '3.50'),
                           ('6320980', 'EPOXY PAVEMENT STRIPING (BROKEN YELLOW)', 'MILE', '0.75', '', '0.75'),
                           ('6341030', 'THERMOPLASTIC PAVEMENT MARKING (24-INCH SOLID WHITE)', 'LINFT', '1,096.00', '42.00', '1,138.00'))):
        y = 262 - i * 9
        txt(c, 120, y, r[0], 7); txt(c, 170, y, r[1], 7, left=True); txt(c, 420, y, r[2], 7)
        for x, s in zip((470, 520, 580), r[3:]):
            if s: txt(c, x, y, s, 7)
    c.showPage()
    # 2 -- sign totals
    txt(c, 900, 660, 'SIGN GENERAL NOTES', 10, True)
    for y0, cy, vals in ((640, 'LYON COUNTY', ('27.19', '19.50')), (460, 'MINERAL COUNTY', ('19.90', '16.00'))):
        for x, s in ((120, 'ITEM NO.'), (320, 'DESCRIPTION'), (510, 'TOTAL'), (560, 'UNIT')):
            txt(c, x, y0, s, bold=True)
        txt(c, 320, y0 - 24, cy, bold=True)
        for i, (no, d, v) in enumerate(((NEW, 'PERMANENT SIGNS (GROUND MOUNTED) (METAL SUPPORTS)', vals[0]), (REM, 'PERMANENT SIGNS, REMOVE', vals[1]))):
            y = y0 - 48 - i * 18
            txt(c, 120, y, no); txt(c, 155, y, d, left=True); txt(c, 510, y, v); txt(c, 560, y, 'SQFT')
        txt(c, 470, y0 - 100, 'TOTALS'); txt(c, 510, y0 - 100, '%.2f' % sum(map(float, vals))); txt(c, 560, y0 - 100, 'SQFT')
    c.showPage()
    # 3, 4 -- sign summary
    P1, P2 = ('1', '2.5" SQ 12 GA POST', '10\' 10"', '6', '10', 'Y'), ('2', '3" RND SNGL POST', '12\' 5"', '7', '6', 'N')
    summary(c, [None, 'LYON COUNTY', dict(remark='SEE TS1 FOR DETAILS', n=('8 x 24', '2.67'), msg='STANDARD MILEPOSTS', sta='VARIES'), None,
                '"S1" LINE', None,
                dict(n=('24 x 24', '4.00'), no='I-5', msg='AIRPORT (SYMBOL)', sta='"S1" 12 + 42', loc='RT', new='4-1'),
                dict(post=P1, n=('21 x 15', '2.19'), no='M6-1', msg='HORIZONTAL ARROW'), None,
                dict(no='SPCL', r=('36 x 48', '12.00'), msg='NO PARKING NEXT 400 FEET', sta='"S1" 13 + 05', loc='LT', rem='1-1R'),
                dict(post=P2, n=('24 x 36', '6.00'), no='R7-1', msg='NO PARKING', new='4-2'), None,
                dict(remark='MOUNT BACK TO BACK', n=('42 x 12', '3.87'), no='D3-1', r=('', ''), msg='SAMPLE WY', sta='"S1" 14 + 90', loc='RT', new='4-3', rem='1-2R'),
                dict(post=P1, n=('36 x 36', '7.46'), no='R1-1', r=('30 x 36', '7.50'), msg='STOP'), None,
                'MINERAL COUNTY', '"S1" LINE', None,
                dict(post=P1, n=('36 x 36 x 36', '3.90'), no='R1-2', msg='YIELD', sta='"S1" 20 + 10', loc='LT', new='5-1')])
    summary(c, [None, dict(post=P2, n=('48 x 48', '16.00'), no='W3-1', r=('48 x 48', '16.00'), msg='STOP AHEAD (SYMBOL)', sta='"S1" 22 + 60', loc='RT', new='5-2', rem='2-1R')])
    c.save()
    w = PdfWriter(clone_from=PdfReader(buf))
    for i, s in enumerate(('ST1 [Addendum 1]', 'TS1', 'TS2', 'TS3')):
        w.add_outline_item('Sheet ' + s, i)
    for x, s in ((520, '1.25'), (580, '3.25')):
        w.add_annotation(0, FreeText(text=s, rect=(x - 12, 257, x + 12, 271), font_size='7pt', border_color=None, background_color='ffffff'))
    w.write(OUT)


if __name__ == '__main__':
    main()
