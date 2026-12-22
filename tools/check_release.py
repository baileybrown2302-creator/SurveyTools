#!/usr/bin/env python3
"""Pre-commit checks for SurveyTools. Run from the repo root:  python3 tools/check_release.py

1. Beta mirrors main: every file in beta/ must equal the main copy once the beta-only
   `<script src="lib/betaseed.js"></script>` tag is removed, except the files listed in BETA_DIFFERS
   (they have Beta-only lines) and BETA_ONLY (they exist only in Beta).
2. Demo and Office versions are current: demo/app/ and desktop/app/ must match what tools/build_demo.py and
   tools/build_desktop.py produce from main (build_desktop.py also fails if desktop/app/ differs from main in
   anything but its few allowed patches, which keeps the Office version's exports identical to main's).
3. Only with --cache: cache versions were bumped compared with origin/main (or the ref given as an argument).
   Work branches leave this off: GitHub bumps the versions after each push to main (tools/bump_cache.py).
Exit code 1 if anything fails.
"""
import filecmp, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
TAG = '<script src="lib/betaseed.js"></script>'
BETA_DIFFERS = {'index.html', 'project_manager.html', 'sw.js', 'manifest.json', 'README.md'}
# Beta-first work that is not in main yet. Remove a page from this set when it is promoted (copy beta over main).
# One entry per line, so parallel branches don't conflict here.
BETA_FIRST = set((
    'breakouts.html',
    'manuals.html',
    'planset.html',
    'project_manager.html',
    'schedules.html',
    'structures.html',
    'lib/structlists.js',
    'bidestimate.html',
    'quantities.html',
    'export.html',
    'sli_export.html',
    'lib/structexport.js',
    'lib/aebread.js',
    'lib/ocrsnip.js',
    'lib/qtynav.js',
    'stationing.html',
))
BETA_DIFFERS = BETA_DIFFERS | BETA_FIRST
BETA_ONLY = {'lib/betaseed.js', 'lib/sample_alignment.xml'}
problems = []


def check_beta():
    for root, _, files in os.walk('beta'):
        for f in files:
            b = os.path.join(root, f)
            rel = os.path.relpath(b, 'beta')
            if rel in BETA_ONLY or rel in BETA_DIFFERS:
                continue
            if not os.path.exists(rel):
                problems.append(f'beta/{rel} has no main copy (add it to BETA_ONLY if that is intended)')
                continue
            try:
                same = open(b, encoding='utf-8').read().replace(TAG, '') == open(rel, encoding='utf-8').read()
            except UnicodeDecodeError:
                same = filecmp.cmp(b, rel, shallow=False)
            if not same:
                problems.append(f'beta/{rel} differs from {rel} (copy main over, keeping the betaseed tag after db.js)')
    # Every beta page that loads db.js must also load the sample-project seed
    for f in os.listdir('beta'):
        if f.endswith('.html'):
            t = open(os.path.join('beta', f), encoding='utf-8').read()
            if '<script src="db.js"></script>' in t and TAG not in t:
                problems.append(f'beta/{f} loads db.js but not lib/betaseed.js')


def check_generated(folder, script):
    tmp = tempfile.mkdtemp()
    try:
        shutil.copytree(folder, os.path.join(tmp, 'app'))
        r = subprocess.run([sys.executable, script], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        if r.returncode:
            problems.append(f'{script} failed: {r.stderr.strip()}'); return
        cmp = filecmp.dircmp(folder, os.path.join(tmp, 'app'))
        stale = cmp.diff_files + cmp.left_only + cmp.right_only
        def walk(c):
            for sub in c.subdirs.values():
                stale.extend(sub.diff_files + sub.left_only + sub.right_only); walk(sub)
        walk(cmp)
        if stale:
            problems.append(f'{folder} was out of date and has now been rebuilt (' + ', '.join(sorted(set(stale))[:6]) + '); commit the rebuilt files')
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def check_cache(ref):
    sys.path.insert(0, os.path.join(ROOT, 'tools'))
    import bump_cache
    problems.extend(bump_cache.run(ref, check_only=True))


if __name__ == '__main__':
    check_beta()
    check_generated('demo/app', 'tools/build_demo.py')
    check_generated('desktop/app', 'tools/build_desktop.py')
    if '--cache' in sys.argv:
        refs = [a for a in sys.argv[1:] if not a.startswith('--')]
        check_cache(refs[0] if refs else 'origin/main')
    if problems:
        print('RELEASE CHECK FAILED:'); [print(' -', p) for p in problems]; sys.exit(1)
    print('Release check OK: beta mirrors main, demo and desktop are current' + (', cache versions bumped.' if '--cache' in sys.argv else '.'))
