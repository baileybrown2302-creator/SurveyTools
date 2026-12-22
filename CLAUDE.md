# Field Tools (SurveyTools) — notes for Claude Code

Field Tools is an offline-capable PWA used by an NDOT District I survey / inspection crew. It covers leveling,
Station / Offset stakeout, station photos, control points, bid items (AEB), materials, compaction tests, and
converters. The crew uses it on **iPhone 13 work phones** (mostly Safari, installed to the home screen) and
some Android phones, often with no signal. Project setup is done **in the office on a desktop**, checked
against the in-app map, then exported to the crew.

This repo is **public** (GitHub Pages). Never commit real plan sets, AEB/contract PDFs, LOIS exports or other
project data; use made-up samples like `tests/data/`.

## Hosting and builds

GitHub Pages serves `main` directly, with no build step. **A push to `main` is live for the crew.**

| Build | URL path | Notes |
|---|---|---|
| Main | `/SurveyTools/` | What the crew uses |
| Beta | `/SurveyTools/beta/` | New work first; **own databases** (see below); seeded sample project |
| Demo | `/SurveyTools/demo/` | Desktop demo; phone frame + walkable map; simulated GPS/compass/camera |
| Office | `/SurveyTools/desktop/` | Office computers: sidebar shell + project setup dashboard around a generated copy of main; **same databases as main** |

Default workflow: build new features in **beta first** unless the owner asks for main, then promote when he
has tried it on a phone. Small fixes to existing features go to both. Beta pages that are ahead of main are listed
in `BETA_FIRST` in `tools/check_release.py`. When you promote one, copy it over main and take it out of that set.

### Preview a branch before merging (raw.githack)

Work happens on a branch, and the owner tests it on his phone **before** it is merged to `main`. After every push,
end your reply with preview links built from the branch name (slashes in the branch name stay as they are). Link
the pages you changed, and the build he should test in (usually beta):

```
https://raw.githack.com/baileybrown2302-creator/SurveyTools/<branch>/index.html
https://raw.githack.com/baileybrown2302-creator/SurveyTools/<branch>/beta/index.html
https://raw.githack.com/baileybrown2302-creator/SurveyTools/<branch>/desktop/index.html
https://raw.githack.com/baileybrown2302-creator/SurveyTools/<branch>/<page>.html
```

- raw.githack can be a few minutes behind a push. For an exact commit use
  `https://rawcdn.githack.com/baileybrown2302-creator/SurveyTools/<commit-sha>/…`.
- The preview has its **own storage** (a different site from GitHub Pages), so his real projects aren't there.
  He can test in beta, which seeds the sample project, or restore a backup.
- The sandbox usually can't reach githack (Cloudflare 403), so send the links without checking them.

## Layout

- Pages (each one self-contained HTML + inline JS/CSS):
  - `index.html` is the home page, with the changelog.
  - `project_manager.html` and `transfer.html` handle projects, export/import and backup.
  - `leveling_home.html` + `leveling.html` are Differential Leveling.
  - `stationing.html` is Station / Offset and `alignment_photo.html` is Station Photos.
  - `controlpoints.html`, `bidestimate.html` (AEB import) and `materials.html`.
  - `structures.html` + `lib/structlists.js` (FTStruct: roadway / drainage / lighting & ITS structure lists read by Plan Set
    Import, stored per project in settings `ftStructLists:<projectId>`, carried in backups as `structureLists`).
  - `schedules.html` + `lib/schedules.js` (FTSched: lighting / signal / ITS schedule sheets from a plan PDF → checklist;
    scanned sets use the bundled OCR in `ocr/`, downloaded on first use into the `ft-ocr` cache).
  - `soilcompaction.html` (T103G), `thinlift.html` (T335), `hma.html`, `grade.html`, `area.html`, `csvconverter.html` (LOIS).
- **Quantities area (beta-first):** `quantities.html` leads to Roadway and Structures (`structures.html?area=…`), SLI (`schedules.html` +
  `structures.html?area=sli`), Bid Items (`bidestimate.html` + `breakouts.html`, `?view=check`) and `export.html` (every Excel file; in beta
  `sli_export.html` only redirects there). `lib/qtynav.js` (FTQty) draws the tab strips that join them, `lib/structexport.js`
  (FTStructX) builds the list files. The tracker's file formats (`FT-BREAKOUTS 1`, `FT-SLI 2`) are read by macros: don't change them.
- `db.js`: all IndexedDB access (`ftSaveProject`, `ftGetSetting`/`ftSetSetting`, backups, `ftSaveTextFile`, project
  manifests for export, `ftBidMatchesProject`, …). Every page loads it.
- `lib/`:
  - `alignments.js` (FTAlign: LandXML import, polyline, `stationOffset`, `pointAt`)
  - `stationing.js` / `stationmap.js` / `stationing.css` (Station/Offset + map)
  - `plansheets.js` (control-point / alignment reading from plan PDFs, with OCR)
  - `printpdf.js` (PDF / iPhone share sheet)
  - `desktop.css` + `desktop.js` (wide-screen layout)
  - `ft-ui.css` + `ft-ui.js` (shared look on every page: Light/Dark/Auto themes stored in `ft_ui_theme`, tokens that the
    pages' own `--bg-*`/`--accent-*` variables point at, line icons via `FTUI.icon()`; emoji in pages are swapped for icons)
  - bundled `pdfjs/`, `leaflet/`, jsPDF, html2canvas
- `sw.js` / `beta/sw.js`: network-first service workers (3 s timeout, then cache). Their cache versions are bumped
  by GitHub after each push to `main` (`.github/workflows/bump-cache.yml` runs `tools/bump_cache.py`).
- `tools/build_demo.py`: regenerates `demo/app/` from main. `tools/check_release.py`: pre-commit checks.
  `tools/finish.py`: the last step before a merge (rebuild + check, `--test` for the full suite).
  The demo and Office builds copy only the root `*.html|js|png|json` files and `lib/`. Other folders (such as `manual/`)
  are not copied, so pages reach them by a path from the app root (see `MANUAL_URL` in `index.html`).
- `manual/Field_Tools_Manual.pdf`: the crew's How-To Manual, opened and saved from the home-screen card in every
  build. There is one copy. `sw.js` / `beta/sw.js` keep it in its own `ft-manual` cache, which survives updates.
  `manual/Field_Tools_Quick_Start.pdf` (Getting Started for new crew, `QUICK_URL`) shares that cache. How to read and
  edit both, with a chapter → page map: **`manual/README.md`**.
- `demo/index.html` + `demo/demo_sim.js`: demo shell and simulators. **Never edit `demo/app/` by hand.**
- Office version: `desktop/index.html` (shell: sidebar, Projects dashboard with a setup checklist per project, Send to crew,
  Import from crew) + `desktop/desktop_frame.js` (loaded first in every `desktop/app/` page; hides "‹ Menu", sends the app
  home back to the dashboard, reports the open page). `tools/build_desktop.py` regenerates `desktop/app/` from main and
  fails if it differs from main in anything but its listed patches (no service worker, desktop layout always on, two links).
  **Never edit `desktop/app/` by hand.** The shell only calls main's own functions (`ftExportSelected`, Project Manager's
  Restore/Import, …), so every file it writes or reads is the phone app's format. Don't add an Office-only export format.

## Release checklist (every change)

Several branches are often open at once. Shared files (`index.html` changelog, `sw.js`, `beta/sw.js`, `BETA_FIRST`,
`demo/app/`, `desktop/app/`, the manual PDF) conflict whenever two of them touch the same lines, so **touch them
once, at the end**, not while iterating.

While working:
1. Make the change in main (or beta for beta-first work), with its tests.
2. **Mirror into beta:** beta files are copies of main, with these exceptions.
   - Beta pages that load `db.js` also load `<script src="lib/betaseed.js"></script>` right after it.
     To copy a page: `sed 's#<script src="db.js"></script>#&<script src="lib/betaseed.js"></script>#' x.html > beta/x.html`.
   - `index.html`, `project_manager.html`, `sw.js`, `manifest.json`, `README.md` have Beta-only lines. Patch them, don't copy.
   - `beta/lib/betaseed.js`, `beta/lib/sample_alignment.xml` exist only in beta.
3. **Don't bump cache versions.** GitHub does it after the merge (`tools/bump_cache.py`). New files the app needs
   offline still go in the `ASSETS` list of `sw.js` / `beta/sw.js`.
4. Keep the crew changelog lines in the PR description (plain language, written for crew members, not developers).
5. **Manual:** if the change affects anything a crew member sees or does (a button, a step, a default, a tolerance, a
   new or removed feature), update the How-To Manual in the same branch: see `manual/README.md`. Beta-only work
   goes into the manual when it is promoted to main.
6. Push and send the raw.githack preview links (see above) with the list of things to check on a phone. Run only the
   relevant tests while iterating (see *Testing*).

Finish (once, just before asking the owner to merge):
1. `git fetch origin main && git merge origin/main`. On conflicts in `demo/app/`, `desktop/app/` or a PDF, don't
   resolve by hand: take main's copy (`git checkout --theirs <path>`) and rebuild it.
2. Add the changelog `<li>` lines to the newest entry in `index.html` and `beta/index.html`. On a new day, start a
   new entry and update `Last updated …` in the footer.
3. `python3 tools/finish.py --test`: rebuilds `demo/app/` and `desktop/app/`, runs `check_release.py` (beta mirrors
   main, builds are current) and the full test suite. Commit and push.

`python3 tools/bump_cache.py` (or `check_release.py --cache`) is only for a direct push to `main` without the Action.

## Data and storage

- Main and the Office version use IndexedDB `FieldToolsDB` + `FieldToolsStationPhotos` (same origin, so they share data on a computer). Beta automatically uses `FieldToolsBetaDB` +
  `FieldToolsBetaStationPhotos` (`FT_IS_BETA` = path contains `/beta/`). Demo uses `FieldToolsDemo*`, set by the
  demo build. Moving data between them goes through Backup / Restore.
- Station / Offset settings live in `ftGetSetting('ftStationing')`:
  `{g: {projId, …}, p: {<projectId>: {zone, units, cf, stakeList, stakeLists, stakeListId, target, …}}}`.
- Alignment elements: `{t:'L', s:{x:E,y:N}, e}` or `{t:'C', s, e, c, rot:'cw'|'ccw'}`, plus `staStart`,
  `eqs: [{internal, back, ahead}]`, units `usft`.
- Bid contracts link to a project by `pmProjectId`, else by contract number, else by NDOT Project ID (EA).
  `bidContract.projectId` is the **NDOT EA**, not the app's project id.
- Control point status default is `uncategorized`.

## Conventions and gotchas

- **Phones first.** Desktop styling only applies under `html.ftd` (≥1024px, from `lib/desktop.js`). Pages choose
  a layout with `data-ftd` / `data-ftd-width` on `<html>`. `.ftd-only` / `.ftd-hide` toggle elements.
  Leveling has its own desktop table and doesn't use desktop.css.
- Saving files: on phones use the share sheet (`ftSaveTextFile`, `ftSaveBackupFile`, `lib/printpdf.js`).
  `<a download>` / `window.print` do nothing in an installed iPhone app.
- Escape user values before putting them in HTML (`escHtml` / `esc` in each page).
- Write non-ASCII characters in JS regexes/strings as `\uXXXX`, especially in `lib/plansheets.js`. Some pages are
  served without a charset.
- Watch apostrophes inside single-quoted JS strings and inside HTML attribute templates; they have broken pages before.
- Compass and GPS need user gestures on iOS. Computers with no touch screen don't get the automatic compass-help pop-up.
- Grid factor: Plan Set Import ticks "Use grid factor" by default (owner, 2026-12-21) only when the project has no
  factor yet, and sets the sheet's zone if none is set; it never changes a factor already set. Elsewhere (e.g. the
  Control Points import) the sheet's factor is only **offered**. Don't add any other automatic factor detection.
- Keep features working offline; CDN libraries need a bundled copy or a graceful fallback.

## Working efficiently (tokens)

- Pages are 90–180 KB (`leveling.html` is ~45k tokens). **Grep for the function or element id first, then read only
  that line range.** Don't read a whole page unless the change really spans it.
- Read and edit **main's copy** only. `beta/`, `demo/app/` and `desktop/app/` are copies that `check_release.py`
  verifies (beta-first pages in `BETA_FIRST` are the exception: work in `beta/` for those).
- Never open vendored libraries (`lib/*.min.js`, `jsQR.js`, `piexif.js`, `pdfjs/`, `leaflet/`, `ocr/`). They,
  `demo/app/`, `desktop/app/` and the PDFs are denied for Read in `.claude/settings.json`.
- Diffs: `git diff --stat` first. `.gitattributes` hides generated and vendored files from `git diff`; for a merge,
  `git diff origin/main -- . ':!demo/app' ':!desktop/app' ':!beta'` shows each change once.
- Keep output short: `pytest -q --tb=short`, `--lf` to rerun only failures, `| tail` long logs.
- Manual: read one page with `pdftotext -f N -l N`; the page map is in `manual/README.md`.
- Screenshots only Claude looks at: phone width, `device_scale_factor=1`, viewport not full page.

## Testing

```
pip install pytest playwright pypdf     # pypdf only for tools/manual_pages.py
python -m pytest tests -q               # ~4 min; set CHROME_PATH to use an installed Chrome
python -m pytest tests -q -n 4          # faster with pip install pytest-xdist (tools/finish.py --test does this)
```

- **While iterating, run only the tests for what you changed**: that area's test file plus the smoke test for the
  pages you touched (`pytest tests/test_smoke.py -q -k leveling`). Run the full suite once, in the finish step.

- In Claude Code cloud sessions Chromium is already installed. **Don't run `playwright install`.** Starting your own
  web server (`python -m http.server`) is blocked there. For a screenshot or a quick check in a real page, write a
  throwaway test that uses the `new_page` fixture (it serves the repo root; `pg.base` is the URL). Save screenshots
  to the scratchpad, then delete the test.

- `tests/test_smoke.py` loads every page (main, beta, demo, Office shell) at phone and desktop width and fails on any JS error.
- `tests/test_manual.py`: the home-page manual card finds the one PDF from main, beta, demo and the Office copy; Open / Save.
- `tests/test_desktop.py`: Office shell; Send to crew must equal main's backup for the same data and restore on a phone;
  Import from crew goes through Project Manager's Restore; every tool opens in the shell.
- The other tests cover the Beta sample project, the Control Points CSV export, Leveling rod men, Materials,
  the Project Manager AEB link, and the LOIS converter.
- In a test, the Beta sample project (`TEST – Beta Sample`, id `beta_test`) gives you a project with an
  alignment, stakeout lists, 5 control points, a closed level loop and an AEB contract. Use `open_beta_with_sample(pg)`.
- Plan-sheet OCR and AEB PDF parsing were checked against real plan sets that are **not** in the repo. Ask the
  owner for a file if you need to re-test those parsers.
- Headless tests can't cover the iPhone share sheets, compass/GPS permissions, camera, or an installed app
  picking up an update. List those for the owner to check on a real phone.
