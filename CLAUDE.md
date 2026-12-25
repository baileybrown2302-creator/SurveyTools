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
in `BETA_FIRST` in `tools/check_release.py`. When you promote one, copy it over main (without the `betaseed.js` tag) and
take it out of that set.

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

- Branch links can serve an old copy for a while. When he is **retesting a fix**, send the exact commit instead:
  `https://rawcdn.githack.com/baileybrown2302-creator/SurveyTools/<full commit sha>/…`.
- The preview has its **own storage** (a different site from GitHub Pages), so his real projects aren't there.
  He can test in beta, which seeds the sample project, or restore a backup.
- The sandbox usually can't reach githack (Cloudflare 403), so send the links without checking them.

## Layout

Each page is one self-contained HTML file with inline JS/CSS; our own `lib/*.js` files start with a comment that says
what they do. What the names don't tell you:

- `index.html` is the home page and holds the changelog. `bidestimate.html` is the AEB import, `soilcompaction.html` is
  T103G, `thinlift.html` is T335, `csvconverter.html` is LOIS, `alignment_photo.html` is Station Photos.
- `planset.html` (Plan Set Import) reads plan PDFs and fills Control Points, alignments, Schedules and Structure Lists.
  It takes several PDFs at once, the AEB included (`lib/aebread.js`, FTAeb, shared with `bidestimate.html`). It joins the plan sets into
  one page numbering while reading (`joinPlans`); use `pagesText` / `ownPages` for anything shown or saved. Leaving the page stops the
  reading, so while busy the other tools open in a frame over it (`openBg`); the Office shell keeps its frame loaded behind the others (`parkReading`).
  Parsers: `lib/plansheets.js` (FTPlans, with OCR), `lib/schedules.js` (FTSched), `lib/structlists.js` (FTStruct).
  `lib/ocrsnip.js` (FTSnip) shows the sheet picture for values the reader wasn't sure of.
- **Quantities area:** `quantities.html` leads to Roadway and Structures (`structures.html?area=…`), SLI (`schedules.html` +
  `structures.html?area=sli`), Bid Items (`bidestimate.html` + `breakouts.html`, `?view=check`) and `export.html` (every Excel file;
  `sli_export.html` only redirects there; the tracker's macro opens `desktop/index.html#sli_export.html`, which the Office shell sends to Quantity Tracker Exports, so keep that address). `lib/qtynav.js` (FTQty) draws the tab strips that join them, `lib/structexport.js`
  (FTStructX) builds the list files. `rebar.html` + `lib/rebar.js` (FTRebar) hold the bridges' rebar lists (`rec.rebar` in the structure list record). The tracker's file formats (`FT-BREAKOUTS 1`, `FT-SLI 2`) are read by macros: don't change them.
- `db.js` does all IndexedDB access and every page that stores data loads it. Look there before writing storage code.
- `lib/ft-ui.css` + `ft-ui.js` are the shared look (themes, tokens, `FTUI.icon()`). Emoji in pages are swapped for icons.
- `sw.js` / `beta/sw.js` are network-first (3 s, then cache). The manual PDFs (`ft-manual`) and OCR files (`ft-ocr`) have
  their own caches, which survive updates.
- `desktop/pages/` holds the pages only the Office version has (`quantity_tracker.html`, Quantity Tracker Exports: AEB and plan
  sheets in, SLI files out). `build_desktop.py` copies them into `desktop/app/`. The SLI checks, bid items and export buttons are `lib/slipanel.js`
  (FTSliPanel), shared with `export.html`.
- `demo/app/` and `desktop/app/` are generated by `tools/build_demo.py` / `tools/build_desktop.py`. **Never edit them by
  hand.** They copy only the root `*.html|js|png|json` files and `lib/`; pages reach other folders (such as `manual/`) by a
  path from the app root (see `MANUAL_URL` in `index.html`).
- Office shell: `desktop/index.html` + `desktop/desktop_frame.js` (loaded first in every `desktop/app/` page). The shell only
  calls main's own functions, so the project files it sends and reads are the phone app's format. Don't add an Office-only
  format for project data. `build_desktop.py` fails if `desktop/app/` differs from main beyond its listed patches.
- The Office version **never asks for location or compass** (owner, 2026-12-21); its maps open on the project. New code that
  uses either must check `window.FT_NO_GPS`.
- **Crew sync (beta):** `lib/sync.js` (FTSync) + `beta/sync.html` keep shared projects the same on every device through the crew's own
  Cloudflare Worker (`crew-mailbox/`). Who may change what is in `CLASS` / `FIELD` there. A new kind of project record has to be added to
  `gather` and `takeRecord` (and `KINDS` raised), or it won't sync. `tests/mailbox_fake.py` copies the Worker's rules.
- `manual/`: the crew's How-To Manual and Quick Start PDFs. Read `manual/README.md` before touching either.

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
     `check_release.py` doesn't notice a main page that is missing from beta, so add new pages to beta yourself.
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
- Field status of structure list notes (status, date, initials, note) is `ftStructField:<projectId>` in settings, apart from the
  lists (`ftStructLists:…`, replaced by each plan import). It is keyed by `FTStruct.noteBase`; `ftMergeStructField` (db.js) merges two
  devices' copies note by note. Bid items can be done one at a time: always read the status through `FTStruct.noteState`. Installed quantities stay out of the app: the office tracker has them (owner, 2026-12-22).
- An item on two SLI schedules (`lib/overlap.js`, FTOverlap) stays on both in the exports, with a Notes column; in the app it counts once, under the
  schedule it is paid under (`rec.paid` of `ftBreakouts:<projectId>`, else suggested from the plan notes that `lib/plannotes.js` reads at import).
- Alignment elements: `{t:'L', s:{x:E,y:N}, e}` or `{t:'C', s, e, c, rot:'cw'|'ccw'}`, plus `staStart`,
  `eqs: [{internal, back, ahead}]`, units `usft`.
- County lines: the user confirms their stations in a pop-up (`lib/ctyask.js`), saved as `rec.lines` in the breakouts. Suggested station: the sheet 2
  milepost tabulation ahead of the Location Control sheets (owner, 2026-12-24).
- Bid contracts link to a project by `pmProjectId`, else by contract number, else by NDOT Project ID (EA).
  `bidContract.projectId` is the **NDOT EA**, not the app's project id.
- Backups (beta first): a project's data goes in `pkg.projects`; `ftBackupOther` (db.js) picks up every other record and setting by itself, except
  settings named in `FT_NOT_BACKED_UP`. A new per-project setting (`name:<projectId>`) has to be added to `ftExportSelected` / `ftImportSelected`.
  `lib/fullbackup.js` (FTFull) writes the zip with the pictures. `tests/test_full_backup.py` compares both databases after a restore.
- Control point status default is `uncategorized`.

## Conventions and gotchas

- **Phones first.** Desktop styling only applies under `html.ftd` (≥1024px, from `lib/desktop.js`). Pages choose
  a layout with `data-ftd` / `data-ftd-width` on `<html>`. `.ftd-only` / `.ftd-hide` toggle elements.
  Leveling has its own desktop table and doesn't use desktop.css.
- Saving files: on phones use the share sheet (`ftSaveTextFile`, `ftSaveBackupFile`, `lib/printpdf.js`).
  `<a download>` / `window.print` do nothing in an installed iPhone app.
- Escape user values before putting them in HTML (`escHtml` / `esc` in each page).
- Write non-ASCII characters in JS regexes/strings as `\uXXXX`, especially in `lib/plansheets.js`.
- Watch apostrophes inside single-quoted JS strings and inside HTML attribute templates; they have broken pages before.
- Compass and GPS need user gestures on iOS. Computers with no touch screen don't get the automatic compass-help pop-up.
- Grid factor: Plan Set Import ticks "Use grid factor" by default (owner, 2026-12-21) only when the project has no
  factor yet, and sets the sheet's zone if none is set; it never changes a factor already set. Elsewhere (e.g. the
  Control Points import) the sheet's factor is only **offered**. Don't add any other automatic factor detection.
- Keep features working offline; CDN libraries need a bundled copy or a graceful fallback.

## Working efficiently (tokens)

- Pages are up to 180 KB (`leveling.html` is ~45k tokens). **Grep for the function or element id first, then read only
  that line range.** Don't read a whole page unless the change really spans it.
- Read and edit **main's copy** only; `beta/` is a copy that `check_release.py` verifies (pages in `BETA_FIRST` are the
  exception: work in `beta/` for those).
- Never open vendored libraries, generated builds or whole PDFs with any tool (the list is in `.claude/settings.json`).
  One manual page at a time is fine: see `manual/README.md`.
- Diffs: `git diff --stat` first. `.gitattributes` hides generated and vendored files from `git diff`; for a merge,
  `git diff origin/main -- . ':!demo/app' ':!desktop/app' ':!beta'` shows each change once.
- Keep output short: `pytest -q --tb=short`, `--lf` to rerun only failures, `| tail` long logs.
- Screenshots only Claude looks at: phone width, `device_scale_factor=1`, viewport not full page.

## Testing

```
pip install pytest pytest-xdist playwright pypdf     # pypdf only for tools/manual_pages.py
python -m pytest tests -q -n 4                       # what tools/finish.py --test runs
```

- **While iterating, run only the tests for what you changed**: that area's test file plus the smoke test for the
  pages you touched (`pytest tests/test_smoke.py -q -k leveling`). Run the full suite once, in the finish step.

- In Claude Code cloud sessions Chromium is already installed, but pip's playwright doesn't find it by itself: tests need
  `CHROME_PATH` (if it isn't set, use `/opt/pw-browsers/chromium`). **Don't run `playwright install`.** Starting your own
  web server (`python -m http.server`) is blocked there. For a screenshot or a quick check in a real page, write a
  throwaway test that uses the `new_page` fixture (it serves the repo root; `pg.base` is the URL). Save screenshots
  to the scratchpad, then delete the test.

- `tests/test_smoke.py` loads every page (main, beta, demo, Office shell) at phone and desktop width and fails on any JS
  error. Every other test file starts with a docstring that says what it covers.
- In a test, the Beta sample project (`TEST – Beta Sample`, id `beta_test`) gives you a project with an
  alignment, stakeout lists, 5 control points, a closed level loop and an AEB contract. Use `open_beta_with_sample(pg)`.
- Sample plan PDFs in `tests/data/` are made up by the `tools/make_*_sample*.py` scripts.
- Plan-sheet OCR and AEB PDF parsing were checked against real plan sets that are **not** in the repo. Ask the
  owner for a file if you need to re-test those parsers.
- Headless tests can't cover the iPhone share sheets, compass/GPS permissions, camera, or an installed app
  picking up an update. List those for the owner to check on a real phone.
