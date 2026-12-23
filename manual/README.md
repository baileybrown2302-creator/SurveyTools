# How-To Manual and Quick Start: how to edit them

`Field_Tools_Manual.pdf` has 41 Letter pages: 14 chapters, one per tool area, with phone screenshots of a made-up
demo project (contract 3999, "US-50 Demo Overlay", alignment "CL DEMO"). Most pages exist **only in the PDF**.

## Where things are (PDF page numbers, cover = 1)

| Ch | Topic | PDF pages | HTML source in `pages/` |
|---|---|---|---|
| — | Cover, Contents | 1, 2 | `contents.html` (page 2) |
| 1 | Getting started | 3–4 | `ch1_start.html` (3) |
| 2 | Projects (Project Manager) | 5–7 | `ch2_office.html` (7) |
| 3 | Station / Offset | 8–12 | `ch3_map.html` (10: map, filter, overlapping icons) |
| 4 | Station Photos | 13–15 | |
| 5 | Differential Leveling | 16–20 | `ch5_leveling_start.html`, `ch5_leveling_screen.html` (18), `ch5_leveling_tools.html` (20) |
| 6 | Control Points & CSV Converter | 21–23 | `ch6_controlpoints.html` (21) |
| 7 | Inspection Tools | 24–26 | `ch7_biditems.html` (26) |
| 8 | Material Reference | 27 | |
| 9 | Testing Tools | 28–29 | `ch9_testing.html` (28) |
| 10 | Backup & moving data | 30 | `ch10_backup.html` (30) |
| 11 | Troubleshooting | 31–32 | |
| 12 | Schedules | 33–34 | `ch12_schedules.html` (33) |
| 13 | Plan Set Import, Structure Lists, plan sheets on the map | 35–39 | `ch13_planset.html` (35), `ch13_structures.html` (37), `ch13_marking.html` (38: statuses in the field), `ch13_sheets.html` (39) |
| 14 | Quantities, Export, AEB breakouts, NDOT Manuals | 40–41 | `ch14_quantities.html` |

Each HTML file's first comment has the exact command that rebuilds it. Update this table when pages move.

## Reading it cheaply

- One page's text: `pdftotext -layout -f N -l N manual/Field_Tools_Manual.pdf -`
- One page as a picture: `pdftoppm -r 80 -f N -l N -png manual/Field_Tools_Manual.pdf /tmp/p`
- Don't extract or look at the whole PDF; use the table above to find the page.

## Changing a section

1. Write its pages as HTML in `pages/`. Copy `ch9_testing.html` as the template: one `<div class="page">` per page,
   `manual.css` for the look, footer numbers typed by hand.
2. `python3 tools/manual_pages.py manual/pages/<file>.html <first PDF page>`, or add `--insert` to add pages. PDF page
   numbers are **footer number + 1**. The script prints where each page's content ends; anything past about 1000 px
   runs into the footer.
3. Keep a section to the same number of pages, or rebuild the pages after it too, because footers aren't renumbered.
   If chapters move, also rebuild the contents page (PDF page 2).
4. Check the text against the code (labels, defaults, limits), not the changelog. Keep the PDF under about 4 MB: the
   script recompresses new screenshots. New screenshots come from the demo build at phone width.

**Merge conflict on the PDF:** never try to merge it. Take main's copy (`git checkout --theirs manual/Field_Tools_Manual.pdf`
during a merge from main), then rerun `manual_pages.py` for your own section only.

## Quick Start

`Field_Tools_Quick_Start.pdf` (13 pages, for new crew) is built entirely from `pages/quick_start.html`:
`python3 tools/manual_pages.py manual/pages/quick_start.html --out manual/Field_Tools_Quick_Start.pdf`.
Update it when a tool it walks through changes. On a merge conflict, rebuild it from the merged HTML.
