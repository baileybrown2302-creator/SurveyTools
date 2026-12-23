#!/usr/bin/env python3
"""Make the MADE-UP Bill of Materials sheets tests/data/sample_rebar.pdf for tests/test_rebar.py.

Laid out like NDOT structure plans: a table per part of the bridge, side by side, with the part's steel and concrete under it.
  page 1  sheet B20, G-9001 N (1 of 2): footings "(each)" of abutments 1N & 2N, a wingwall with sets of bars, a pier wall
          that goes on in the next sheet; marked "See Revised Sheets"
  page 2  sheet B21, G-9001 N (2 of 2): the rest of the pier wall "(Continued)", the deck, a barrier rail (epoxy coated and
          doweled bars), and the Totals table of the structure
  page 3  sheet B30, I-9002: one abutment with three mistakes to find: a weight, a mark that doesn't go with the length, and
          a steel total

Every value is invented; the weights follow from the bar sizes and lengths. Needs reportlab.   python3 tools/make_rebar_sample.py
"""
import os
from reportlab.pdfgen import canvas
from make_bridgeplan_sample import ROOT, W, H, sheet

OUT = os.path.join(ROOT, 'tests', 'data', 'sample_rebar.pdf')
LB = {4: .668, 5: 1.043, 6: 1.502, 7: 2.044, 8: 2.67, 9: 3.4, 10: 4.303}
S, E, D, ED = '', ' (Epoxy Coated)', ' (Doweled)', ' (Epoxy Coated)(Doweled)'
KIND = {'': S, 'E': E, 'D': D, 'ED': ED}
grand = {}


def size_len(mark):
    n = 2 if mark.startswith('10') else 1
    return int(mark[:n]), int(mark[n:n + 2]), int(mark[n + 2:])


def bar(pre, mark, suf, n, **wrong):
    s, ft, inch = size_len(mark)
    r = dict(pre=pre, mark=mark, suf=suf, n=n, size=s, ft=ft, inch=inch, wt=round(LB[s] * n * (ft + inch / 12), 2))
    return {**r, **wrong}


def bars(sets, pre, a, z, suf, per):
    (s, f1, i1), (_, f2, i2) = size_len(a), size_len(z)
    return dict(sets=sets, pre=pre, mark=a, to=z, suf=suf, per=per, wt=round(LB[s] * sets * per * (f1 + i1 / 12 + f2 + i2 / 12) / 2, 2))


def part(c, x, y, name, rows, concrete=None, each=1, more=(), off=0):
    """rows of one table; more: rows of the same part on an earlier sheet (they count in the totals). concrete None: no totals yet."""
    c.setFont('Helvetica', 6.5); c.drawString(x, y, name)
    c.setFont('Helvetica', 6); y -= 9
    for dx, t in ((10, 'BAR MARK'), (76, 'SIZE'), (112, 'LENGTH'), (185, 'NO. BARS')):
        c.drawString(x + dx, y, t)
    c.drawRightString(x + 270, y, 'WEIGHT'); c.line(x, y - 2, x + 300, y - 2)
    for r in rows:
        y -= 9
        if 'to' in r:
            c.drawString(x + 1, y, str(r['sets'])); c.drawString(x + 11, y, 'Set')
            for dx, m in ((48, r['mark']), (118, r['to'])):
                c.drawString(x + dx, y, r['pre']); c.drawString(x + dx + 9, y, m); c.drawString(x + dx + 36, y, r['suf'])
            c.drawString(x + 105, y, 'to'); c.drawString(x + 188, y, f"{r['per']} Bars/Set")
        else:
            c.drawString(x, y, r['pre']); c.drawString(x + 11, y, r['mark']); c.drawString(x + 44, y, r['suf'])
            c.drawRightString(x + 84, y, str(r['size'])); c.drawRightString(x + 122, y, f"{r['ft']}'"); c.drawString(x + 125, y, '-')
            c.drawString(x + 129, y, f"{r['inch']}''"); c.drawString(x + 190, y, str(r['n']))
        c.drawRightString(x + 272, y, f"{r['wt']:,.2f}"); c.drawString(x + 279, y, 'lb.')
    if concrete is None:
        return
    y -= 9
    tot = {}
    for r in [*more, *rows]:
        tot[KIND[r['suf']]] = tot.get(KIND[r['suf']], 0) + r['wt']
    for k in (S, E, D, ED):
        if k in tot:
            q = round(tot[k]) + off; name = 'Reinforcing Steel' + k; grand[name] = grand.get(name, 0) + q * each
            y -= 9; c.drawString(x + 82, y, name); c.drawRightString(x + 272, y, f'{q:,}'); c.drawString(x + 279, y, 'lb.')
    y -= 9; name = 'Class DA Concrete, Modified (Major)(Structures)'; grand[name] = grand.get(name, 0) + concrete * each
    c.drawString(x + 82, y, name); c.drawRightString(x + 272, y, f'{concrete:.2f}'); c.drawString(x + 279, y, 'C.Y.')


def main():
    c = canvas.Canvas(OUT, pagesize=(W, H))
    A, B, C = 95, 465, 833

    sheet(c, 'B20', ['BILL OF MATERIALS', '(1 OF 2)'], 'G-9001 N')
    part(c, A, 720, 'ABUTMENT 1N & 2N FOOTING (each)', [bar('', '4203', '', 11), bar('', '8094', '', 13), bars(2, '', '4080', '4030', '', 5),
        bar('F', '4033', '', 21), bar('', '6040', 'D', 9), bar('F', '50710', '', 15)], 12.25, each=2)
    part(c, A, 560, 'ABUTMENT 1N WINGWALL 3', [bar('', '7180', '', 6), bar('W', '5163', '', 7), bars(1, 'W', '7204', '71010', '', 14)], 9.5)
    wall = [bar('C', '4070', '', 33), bar('C', '4036', '', 310), bar('', '10120', '', 19)]
    part(c, B, 720, 'PIER 1N WALL', wall)
    c.setFillColorRGB(.8, 0, 0); c.setFont('Helvetica', 12); c.drawString(860, 250, '* See Revised Sheets 01/02/2030'); c.setFillColorRGB(0, 0, 0)
    c.showPage()

    sheet(c, 'B21', ['BILL OF MATERIALS', '(2 OF 2)'], 'G-9001 N')
    part(c, A, 720, 'PIER 1N WALL (Continued)', [bar('', '9050', 'D', 3), bar('C', '40511', '', 17)], 40.5, more=wall)
    part(c, B, 720, 'DECK', [bar('', '5450', 'E', 18), bar('', '10400', 'E', 27), bars(1, 'D', '5060', '5113', 'E', 8)], 55.75)
    part(c, C, 720, 'BARRIER RAIL WEST', [bar('', '4320', 'E', 7), bar('P', '5010', 'ED', 140)], 20.1)
    c.setFont('Helvetica', 6); y = 420
    for dx, t in ((0, 'Totals'), (150, 'Quantity'), (220, 'Unit')):
        c.drawString(890 + dx, y, t)
    for k, v in grand.items():
        y -= 9; c.drawString(890, y, k); c.drawString(1040, y, f'{v:,.2f}'); c.drawString(1110, y, 'C.Y.' if 'Concrete' in k else 'lb.')
    c.showPage()

    sheet(c, 'B30', ['BILL OF MATERIALS'], 'I-9002')
    part(c, A, 720, 'ABUTMENT 1 FOOTING', [bar('', '5046', '', 10), bar('', '5060', '', 10, wt=99.99), bar('', '5100', '', 4, ft=12, wt=50.06),
        bar('', '4030', '', 8), bar('', '4040', '', 8), bar('', '4050', '', 8), bar('', '4060', '', 8)], 5.0, off=40)
    c.showPage()
    c.save()
    print('wrote', OUT)


if __name__ == '__main__':
    main()
