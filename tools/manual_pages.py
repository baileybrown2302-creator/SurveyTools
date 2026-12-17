#!/usr/bin/env python3
"""Replace pages of the How-To Manual (manual/Field_Tools_Manual.pdf) with pages rendered from HTML.

The manual has no full source: most pages exist only in the PDF. To change a section, write its pages as HTML
in manual/pages/ (copy ch9_testing.html: one <div class="page"> per Letter page, manual.css for the look, footer
numbers by hand), then:

    python3 tools/manual_pages.py manual/pages/ch9_testing.html 28          # replace PDF pages 28.. with the HTML's pages
    python3 tools/manual_pages.py manual/pages/new.html 28 --insert         # insert before PDF page 28 instead
    python3 tools/manual_pages.py manual/pages/quick_start.html --out manual/Field_Tools_Quick_Start.pdf
                                                                             # a separate PDF of just the HTML's pages

PDF page numbers count the cover as 1, so they are one more than the footer number printed on a page.
If the HTML has more pages than it replaces, later footers are NOT renumbered: keep a section to the same page
count, or rebuild the following pages too (and the contents page if chapters move). It prints how far down each
page the content reaches; anything past ~1000 px runs into the footer.

Needs: pip install playwright pypdf pillow (Chromium is the one Playwright already uses).
"""
import argparse, io, os, sys
from pypdf import PdfReader, PdfWriter
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = os.path.join(ROOT, 'manual', 'Field_Tools_Manual.pdf')


def render(html):
    with sync_playwright() as p:
        b = p.chromium.launch(**({'executable_path': os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {}))
        pg = b.new_page()
        pg.goto('file://' + os.path.abspath(html))
        pg.wait_for_load_state('networkidle')
        bottoms = pg.evaluate("""() => [...document.querySelectorAll('.page')].map(page => Math.round(Math.max(0,
            ...[...page.children].filter(c => !c.classList.contains('foot')).map(c => c.getBoundingClientRect().bottom - page.getBoundingClientRect().top))))""")
        data = pg.pdf(format='Letter', print_background=True)
        b.close()
    for i, y in enumerate(bottoms, 1):
        print(f'  page {i}: content ends at {y}px' + ('  <-- runs into the footer' if y > 1005 else ''))
    return PdfReader(io.BytesIO(data))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('html')
    ap.add_argument('page', type=int, nargs='?', help='first PDF page (cover = 1) to replace, or to insert before')
    ap.add_argument('--insert', action='store_true')
    ap.add_argument('--out', help='write the HTML\'s pages to this PDF on their own instead of changing the manual')
    a = ap.parse_args()
    if (a.page is None) == (a.out is None):
        ap.error('give either a PDF page of the manual or --out')
    new = render(a.html)
    if a.out:
        w = PdfWriter()
        for np_ in new.pages:
            w.add_page(np_)
        save(w, 0, len(new.pages), a.out, 'Field Tools — Getting Started')
        return
    old = PdfReader(PDF)
    n, start = len(new.pages), a.page - 1
    if not 0 <= start <= len(old.pages) or (not a.insert and start + n > len(old.pages)):
        sys.exit(f'manual_pages: page {a.page} with {n} new page(s) does not fit a {len(old.pages)}-page manual')
    w = PdfWriter()
    for i, pg in enumerate(old.pages):
        if i == start:
            for np_ in new.pages:
                w.add_page(np_)
        if a.insert or not start <= i < start + n:
            w.add_page(pg)
    if start == len(old.pages):
        for np_ in new.pages:
            w.add_page(np_)
    save(w, start, n, PDF, 'Field Tools — How-To Manual')
    print(f'{"Inserted" if a.insert else "Replaced"} {n} page(s) at PDF page {a.page}')


def save(w, start, n, path, title):
    # keep the file small: screenshots at most 1400 px, JPEG quality 72 (only the new pages; old ones are done already)
    for k in range(start, start + n):
        for img in w.pages[k].images:
            im = img.image.convert('RGB')
            if max(im.size) > 1400:
                s = 1400 / max(im.size)
                im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
            img.replace(im, quality=72)
    w.add_metadata({'/Title': title, '/Author': 'Field Tools'})
    w.compress_identical_objects()
    for pg in w.pages:
        pg.compress_content_streams()
    w.write(path)
    print(f'Wrote {path} ({len(w.pages)} pages, {os.path.getsize(path) / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
