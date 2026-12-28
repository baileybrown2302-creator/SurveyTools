# Field Tools (SurveyTools) — notes for Claude Code

Offline-capable PWA used by an NDOT District I survey / inspection crew on **iPhone 13 work phones** and some Android
phones, often with no signal. **This is the crew's live app.**

These are the rules that always apply. The rest is in `docs/dev-notes.md`: grep its `##` headings and read only the section
you need (*Layout*, *Release checklist*, *Data and storage*, *Conventions and gotchas*, *Testing*).

## Always

- This repo is **public**. Never commit real plan sets, AEB/contract PDFs, LOIS exports or other project data; use made-up
  samples like `tests/data/`.
- GitHub Pages serves `main` directly, with no build step: **a push to `main` is live for the crew.** Work on a branch; the owner
  tests it on his phone before it is merged.
- Builds: main `/`, `beta/`, `demo/`, `desktop/` (Office). New features go in **beta first**; small fixes to existing features go
  to both. Main and Office share databases; beta has its own.
- Edit main's copy and mirror it into `beta/` (exceptions: *Release checklist*). Pages in `BETA_FIRST`
  (`tools/check_release.py`) are worked on in `beta/`.
- `demo/app/` and `desktop/app/` are generated. **Never edit them by hand.**
- **Don't bump cache versions**; GitHub does it after the merge. New files needed offline go in `ASSETS` of `sw.js` / `beta/sw.js`.
- Don't change the tracker file formats (`FT-BREAKOUTS 1`, `FT-SLI 2`) or the address `desktop/index.html#sli_export.html`: macros use them.
- Phones first, and everything must work offline. The Office version never asks for location or compass (`window.FT_NO_GPS`).
- All storage goes through `db.js`. Escape user values before putting them in HTML.
- Read *Release checklist* before finishing any change (changelog, manual, `python3 tools/finish.py --test`), and
  *Data and storage* before touching saved data. Read *Conventions and gotchas* before editing page code.

## Preview links

After every push, end your reply with links to the changed pages and the build to test in (usually beta). The sandbox can't open them.

- `https://raw.githack.com/baileybrown2302-creator/SurveyTools/<branch>/beta/index.html` (same pattern for any page)
- Retesting a fix: `https://rawcdn.githack.com/baileybrown2302-creator/SurveyTools/<full commit sha>/…`
- A preview has its own storage, so real projects aren't there.

## Working efficiently

- Pages are up to 180 KB. **Grep for the function or element id first, then read only that range.**
- Never open vendored libraries, generated builds or whole PDFs. Start with `git diff --stat`; keep output short.
- While iterating, run only the tests for what you changed, plus `pytest tests/test_smoke.py -q -k <page>`. Run the full suite once, at the end.
- Cloud sessions: `pip install pytest pytest-xdist playwright`, set `CHROME_PATH=/opt/pw-browsers/chromium`, and don't run
  `playwright install`. Your own web server is blocked; use the `new_page` fixture.
