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
has tried it on a phone. Small fixes to existing features go to both.

## Layout

- Pages (each one self-contained HTML + inline JS/CSS):
  - `index.html` is the home page, with the changelog.
  - `project_manager.html` and `transfer.html` handle projects, export/import and backup.
  - `leveling_home.html` + `leveling.html` are Differential Leveling.
  - `stationing.html` is Station / Offset and `alignment_photo.html` is Station Photos.
  - `controlpoints.html`, `bidestimate.html` (AEB import) and `materials.html`.
  - `soilcompaction.html` (T103G), `thinlift.html` (T335), `hma.html`, `grade.html`, `area.html`, `csvconverter.html` (LOIS).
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
- `sw.js` / `beta/sw.js`: network-first service workers (3 s timeout, then cache).
- `tools/build_demo.py`: regenerates `demo/app/` from main. `tools/check_release.py`: pre-commit checks.
- `demo/index.html` + `demo/demo_sim.js`: demo shell and simulators. **Never edit `demo/app/` by hand.**
- Office version: `desktop/index.html` (shell: sidebar, Projects dashboard with a setup checklist per project, Send to crew,
  Import from crew) + `desktop/desktop_frame.js` (loaded first in every `desktop/app/` page; hides "‹ Menu", sends the app
  home back to the dashboard, reports the open page). `tools/build_desktop.py` regenerates `desktop/app/` from main and
  fails if it differs from main in anything but its listed patches (no service worker, desktop layout always on, two links).
  **Never edit `desktop/app/` by hand.** The shell only calls main's own functions (`ftExportSelected`, Project Manager's
  Restore/Import, …), so every file it writes or reads is the phone app's format. Don't add an Office-only export format.

## Release checklist (every change)

1. Make the change in main (or beta for beta-first work).
2. **Mirror into beta:** beta files are copies of main, with these exceptions.
   - Beta pages that load `db.js` also load `<script src="lib/betaseed.js"></script>` right after it.
     To copy a page: `sed 's#<script src="db.js"></script>#&<script src="lib/betaseed.js"></script>#' x.html > beta/x.html`.
   - `index.html`, `project_manager.html`, `sw.js`, `manifest.json`, `README.md` have Beta-only lines. Patch them, don't copy.
   - `beta/lib/betaseed.js`, `beta/lib/sample_alignment.xml` exist only in beta.
3. **Bump the cache version** in `sw.js` (`survey-tool-vN`) and/or `beta/sw.js` (`survey-tool-beta-vN`).
   Without this, installed phones keep the old files. New files the app needs offline go in the `ASSETS` list.
4. **Changelog:** add a plain-language `<li>` to the newest entry in `index.html` (and `beta/index.html`).
   Write it for crew members, not developers.
5. `python3 tools/build_demo.py` and `python3 tools/build_desktop.py` (regenerate `demo/app/` and `desktop/app/`).
6. `python3 tools/check_release.py` checks steps 2, 3 and 5 against `origin/main`. Then run the tests.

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
- Don't add automatic combined/grid-factor detection. The owner sets factors in the office; the Control
  Points import only **offers** the sheet's factor.
- Keep features working offline; CDN libraries need a bundled copy or a graceful fallback.

## Testing

```
pip install pytest playwright && python -m playwright install chromium
python -m pytest tests -q            # ~2 min; set CHROME_PATH to use an installed Chrome
```

- `tests/test_smoke.py` loads every page (main, beta, demo, Office shell) at phone and desktop width and fails on any JS error.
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
