# SurveyTools
Level Looping tool and other survey helping tools

Developer notes (layout, release checklist, tests): see [docs/dev-notes.md](docs/dev-notes.md). Tests: `python -m pytest tests -q`; before committing: `python3 tools/check_release.py`.

## Demo version (`/demo/`)

A desktop demonstration build: the app runs inside a phone frame on the left and a map with walk
controls on the right (arrow keys or on-screen buttons, click the map to jump). GPS, compass and
camera are simulated, and it keeps its own data (separate databases), preloaded with the Carson City
demo project. **Reset demo** puts it back to the starting state.

- `demo/index.html` – the desktop shell (map, controls, demo data seeding)
- `demo/demo_sim.js` – simulated GPS / compass / camera, loaded first on every demo app page
- `demo/app/` – generated copy of the main app. **Do not edit by hand**; after changing the main app run
  `python3 tools/build_demo.py`

## Office version (`/desktop/`)

For setting projects up on an office computer. A sidebar with every tool, and a **Projects** page that shows each
project's setup at a glance (coordinate zone / combined factor, alignments, control points, bid items, materials,
field data) with one-click links into the right tool. **Send to crew** saves one or more projects as the normal
Field Tools backup file, which the phone opens with Project Manager › Restore; **Import from crew** (or drag and drop)
takes a backup or project export made on a phone. It uses the same data as the main app on that computer.

- `desktop/index.html` – the office shell and Projects dashboard
- `desktop/desktop_frame.js` – loaded in each app page shown inside the shell
- `desktop/app/` – generated copy of the main app. **Do not edit by hand**; after changing the main app run
  `python3 tools/build_desktop.py`
