#!/usr/bin/env python3
"""Last step before asking to merge a branch (run from anywhere, after `git merge origin/main`):

    python3 tools/finish.py            # rebuild demo/app + desktop/app, run tools/check_release.py
    python3 tools/finish.py --test     # same, then the full test suite (pytest -n 4 if pytest-xdist is installed)

It does not bump cache versions (GitHub does that after the merge) or write the changelog (add the branch's
changelog <li> lines to index.html + beta/index.html by hand at this step). Prints one line per step unless
something fails.
"""
import importlib.util, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)


def step(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    out = (r.stdout + r.stderr).strip()
    if r.returncode:
        print(out); sys.exit(r.returncode)
    print(out.splitlines()[-1] if out else ' '.join(cmd) + ': OK')


step([sys.executable, 'tools/build_demo.py'])
step([sys.executable, 'tools/build_desktop.py'])
step([sys.executable, 'tools/check_release.py'])
if '--test' in sys.argv:
    cmd = [sys.executable, '-m', 'pytest', 'tests', '-q', '--tb=short']
    if importlib.util.find_spec('xdist'):
        cmd += ['-n', '4']
    step(cmd)
